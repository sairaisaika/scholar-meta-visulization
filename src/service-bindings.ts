/**
 * 服务里编辑与作者用的方法：一个标签的候选主题、确认或否决一条绑定、还没有编辑结论的标签队列、一篇文章入库会被怎么处理。
 * 每个方法是一个单独的函数，只从上下文拿东西。不管读者用的方法（service-read.ts）。
 */
import type { EvidenceBindingQueueItem, EvidenceBindingSuggestion, EvidenceTagBinding } from './types'
import { createCuratedBinding, groupTags, normalizeTag, resolveTagBinding, splitTopicId, tagNameMatch } from './tags'
import { intakeArticle } from './onsite'
import type { IntakeResult } from './onsite'
import { wilsonInterval } from './stats'
import { fnv1a, sampleDois } from './doi'
import { fail, NODE_ID, ok } from './service-api'
import type { CurateInput, ServiceResult } from './service-api'
import { ck } from './service-cache'
import { guard } from './service-context'
import type { ServiceContext } from './service-context'
import { lookup, machineResolve } from './service-external'
import { onsiteRecords } from './service-records'

/** 编辑用：一个标签的候选主题（按名字 + 按引用两路证据） */
export function suggestBindings(ctx: ServiceContext, tag: string, o: { limit?: number } = {}): Promise<ServiceResult<EvidenceBindingSuggestion[]>> {
  const { ext, cfg, cached } = ctx
  return guard(ctx, async () => {
    const c = await cfg()
    const key = normalizeTag(tag)
    if (!key) return fail('invalid_input')
    if (!ext) return fail('not_configured')
    const limit = Math.max(1, Math.min(o.limit ?? 5, 10))
    const { records, references } = await onsiteRecords(ctx, c, [key])
    const label = groupTags(records).find((g) => g.key === key)?.label ?? tag.trim()
    const cands = await cached(ck('suggest', ext.id, key, limit), c.ttl.suggest, () => ext.suggestTopics(label, limit))
    if (cands === null) return fail('unavailable')

    // 引用这一路：带这个标签的文章引用的文献，主主题落在哪
    let cited: { works: number; byTopic: Map<string, { name: string; n: number }> } | null = null
    // 引用太多时取确定性的伪随机样本（按字典序截断会只留下几家出版社）；缓存键是整批 DOI 的哈希
    const dois = sampleDois(records.flatMap((r) => references.get(r.id) ?? []), c.maxDois)
    if (ext.topicsForDois && dois.length > 0) {
      const res = await cached(ck('dois', ext.id, dois.length, fnv1a(dois.join('\n')).toString(16)), c.ttl.dois, () => ext.topicsForDois!(dois))
      if (res) {
        const byTopic = new Map<string, { name: string; n: number }>()
        let works = 0
        for (const x of res) {
          if (!x.topic) continue
          works++
          const cur = byTopic.get(x.topic.topic_id) ?? { name: x.topic.display_name, n: 0 }
          cur.n++
          byTopic.set(x.topic.topic_id, cur)
        }
        cited = { works, byTopic }
      }
    }
    const citedFor = (topicId: string): EvidenceBindingSuggestion['cited'] => {
      if (!cited || cited.works === 0) return null
      const k = cited.byTopic.get(topicId)?.n ?? 0
      const ci = wilsonInterval(k, cited.works)!
      return { works: cited.works, in_topic: k, share: k / cited.works, ci_low: ci.low, ci_high: ci.high }
    }
    const out: EvidenceBindingSuggestion[] = cands.map((c, i) => ({
      topic_id: c.topic_id, display_name: c.display_name, works_count: c.works_count, rank: i,
      name_match: tagNameMatch(key, c.display_name), cited: citedFor(c.topic_id),
    }))
    if (cited) {
      const extra = [...cited.byTopic.entries()]
        .filter(([id]) => !out.some((s) => s.topic_id === id))
        .sort((a, b) => b[1].n - a[1].n)
        .slice(0, 3)
      for (const [id, v] of extra) {
        out.push({ topic_id: id, display_name: v.name, works_count: null, rank: null, name_match: tagNameMatch(key, v.name), cited: citedFor(id) })
      }
    }
    const nameRank = { exact: 0, contains: 1, none: 2 } as const
    out.sort((a, b) => (b.cited?.in_topic ?? 0) - (a.cited?.in_topic ?? 0)
      || nameRank[a.name_match] - nameRank[b.name_match]
      || (a.rank ?? Infinity) - (b.rank ?? Infinity))
    return ok(out)
  })
}

/** 编辑用：确认 / 否决一条绑定（会先向外部源核实主题存在） */
export function curate(ctx: ServiceContext, input: CurateInput): Promise<ServiceResult<EvidenceTagBinding>> {
  const { now, ext, store, cfg, onsiteCache } = ctx
  return guard(ctx, async () => {
    const c = await cfg()
    if (!store) return fail('not_configured')
    let topic: { id: string; display_name: string } | null = null
    if (input.topic_id !== null) {
      const t = splitTopicId(input.topic_id)
      if (!t || !NODE_ID.topic.test(t.external_id)) return fail('invalid_input')
      if (ext && t.source === ext.id) {
        const b = await lookup(ctx, c, ext, 'topic', t.external_id)
        // 分得出「没有」的外部源：没问成就是 unavailable，不说成「没有这个主题」；分不出的照旧
        if (b === null && ext.nodeLookup) return fail('unavailable')
        if (!b || b === 'not_found') return fail('not_found')
        topic = { id: input.topic_id, display_name: b.node.display_name }
      } else {
        topic = { id: input.topic_id, display_name: input.topic_id }
      }
    }
    const binding = createCuratedBinding({ tag: input.tag, topic, by: input.by, note: input.note ?? null, at: now().toISOString() })
    if (!binding) return fail('invalid_input')
    await store.put(binding)
    onsiteCache.clear() // 共现图的节点标着绑定的主题：任何一张都可能含这个标签，整个清掉
    return ok(binding)
  })
}

/** 编辑用：还没有编辑结论的标签，按文章数从多到少（自动补全 0 credit，结果缓存） */
export function bindingQueue(ctx: ServiceContext, o: { limit?: number; minArticles?: number } = {}): Promise<ServiceResult<EvidenceBindingQueueItem[]>> {
  const { now, log, ext, store, cfg } = ctx
  return guard(ctx, async () => {
    const c = await cfg()
    if (!store) return fail('not_configured')
    const limit = Math.max(1, Math.min(o.limit ?? 50, 200))
    const minArticles = Math.max(1, o.minArticles ?? 1)
    const { records } = await onsiteRecords(ctx, c)
    const groups = groupTags(records).filter((g) => g.count >= minArticles)
    const out: EvidenceBindingQueueItem[] = []
    for (const g of groups) {
      if (out.length >= limit) break
      let decided: EvidenceTagBinding | null = null
      try { decided = await store.get(g.key) } catch (e) {
        log('[evidence.service] binding store failed', { error: e instanceof Error ? e.message : String(e) })
      }
      if (decided && decided.tag_key === g.key && (decided.kind === 'curated' || decided.kind === 'rejected')) continue
      const machine = ext && c.policy !== 'off' ? await machineResolve(ctx, c, ext, g.key, g.label) : undefined
      const { binding, external_match } = resolveTagBinding({ tagKey: g.key, curated: decided, machine, policy: c.policy, at: now().toISOString() })
      out.push({
        tag_key: g.key, label: g.label, articles: g.count, external_match, binding,
        candidate: machine && machine.kind === 'matched' ? { topic_id: machine.topic_id, display_name: machine.display_name } : null,
      })
    }
    return ok(out)
  })
}

/** 作者用：一篇文章入库会被怎么处理（问题清单可以原样回给作者）。同步、不兜底：它不出网，也不碰宿主的端口 */
export function intake(ctx: ServiceContext, article: unknown): IntakeResult {
  const { now, cfgNow } = ctx
  const c = cfgNow()
  return intakeArticle(article, { ...c.onsiteMeta, retrieved_at: now().toISOString(), requireReview: c.reviewGate === 'reviewed_only' })
}
