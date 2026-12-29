/**
 * 服务里读者用的方法：标签级与节点级的研究图谱、外部节点的格子、标签的站内层、标签共现图、当前生效的设置。
 * 每个方法是一个单独的函数，只从上下文拿东西。不管编辑与作者用的方法（service-bindings.ts）。
 */
import type {
  EvidenceCitationPurpose, EvidenceCountScope, EvidenceCountsData, EvidenceMapData, EvidenceOnsiteCounts, EvidenceRecord, EvidenceSettings,
  EvidenceTagBinding, EvidenceTagGraph, EvidenceTopic,
} from './types'
import { EVIDENCE_COUNT_SCOPES } from './types'
import { pickEvidenceView, poolEvidence } from './ladder'
import { groupTags, normalizeTag, resolveTagBinding, splitTopicId } from './tags'
import type { MachineResolution } from './tags'
import { buildRecordEdges, buildTagGraph, countOnsiteLayer } from './onsite'
import type { TagGraphOptions } from './onsite'
import type { ExternalLevel } from './ports'
import { dropExternalDuplicates } from './community-records'
import { fail, isValidNodeId, NODE_ID, ok } from './service-api'
import type { ServiceResult, TagGraphQuery } from './service-api'
import { ck } from './service-cache'
import { guard } from './service-context'
import type { ServiceContext } from './service-context'
import { childrenOf, lookup, machineResolve, sample } from './service-external'
import {
  certaintyFor, communityRecords, curatedKeysForTopic, onsiteRecords, pendingField, safeBinding, tagNode, uniqueProvenance, withTagCaveats,
} from './service-records'

/** 标签级研究图谱：站内文章 + （绑定到的主题下的）外部示例，阶梯结论与汇总判定 */
export function getTagMap(ctx: ServiceContext, tag: string): Promise<ServiceResult<EvidenceMapData>> {
  const { opts, now, ext, cfg } = ctx
  return guard(ctx, async () => {
    const c = await cfg()
    const key = normalizeTag(tag)
    if (!key) return fail('invalid_input')
    const { records: onsite, references, purposes, pending } = await onsiteRecords(ctx, c, [key])
    const label = groupTags(onsite).find((g) => g.key === key)?.label ?? tag.trim()
    const { binding: curated, failed: bindingLost } = await safeBinding(ctx, key)
    const humanDecided = !!curated && curated.tag_key === key && (curated.kind === 'curated' || curated.kind === 'rejected')
    let machine: MachineResolution | undefined
    if (ext && c.policy !== 'off' && !humanDecided && (c.gate === 'any' || onsite.length > 0)) {
      machine = await machineResolve(ctx, c, ext, key, label)
    }
    const at = now().toISOString()
    let { binding, external_match } = resolveTagBinding({ tagKey: key, curated, machine, policy: c.policy, at })

    let parent: EvidenceTopic | null = null
    let external: EvidenceRecord[] = []
    let siblings: EvidenceTopic[] = []
    let siblingsPartial = bindingLost // 自己绑到哪都没读出来：下面照机器匹配拼的同级靠不住
    const t = binding?.topic_id ? splitTopicId(binding.topic_id) : null
    if (t && ext && t.source === ext.id && NODE_ID.topic.test(t.external_id)) {
      // 先问主题本身：外部源明说没有（绑定指着的主题已经不在了）是确定的结果——不为它取示例，也不说成「这次没连上」
      const b = await lookup(ctx, c, ext, 'topic', t.external_id)
      if (b === 'not_found') {
        external_match = 'no_match'
      } else {
        const s = await sample(ctx, c, ext, 'topic', t.external_id)
        parent = b?.node ?? null
        external = s ?? []
        if (!b || !s) external_match = 'unavailable'
      }
    } else if (t) {
      external_match = 'not_queried'
    }
    if (binding?.topic_id) {
      const bound = await curatedKeysForTopic(ctx, binding.topic_id)
      if (bound === null) siblingsPartial = true // 绑定表这次读失败：不是「没有同级」
      siblings = (bound ?? []).filter((k) => k !== key).map((k) => tagNode(k, k, binding!.topic_id, null))
    }
    const { records: community, aliases } = await communityRecords(ctx, c, [key])
    const records = [...onsite, ...community, ...dropExternalDuplicates(external, community, aliases)]
    const certainty = await certaintyFor(ctx, opts.certainty, { level: 'tag', id: key })
    return ok<EvidenceMapData>({
      level: 'tag',
      focus: tagNode(key, label, binding?.topic_id ?? null, onsite.length),
      parent,
      siblings,
      ...(siblingsPartial ? { siblings_partial: true } : {}),
      records,
      view: pickEvidenceView(records),
      pooling: poolEvidence(records),
      sources: uniqueProvenance(records),
      onsite_only: external.length === 0,
      external_match,
      binding,
      edges: buildRecordEdges(records, references, { focusKeys: [key], purposes }),
      ...(certainty !== undefined ? { certainty } : {}),
      ...pendingField('onsite_pending', pending),
    })
  })
}

/** 外部分类树上任意一级的研究图谱（缩小 / 放大） */
export function getNodeMap(ctx: ServiceContext, level: ExternalLevel, externalId: string): Promise<ServiceResult<EvidenceMapData>> {
  const { opts, ext, store, cfg } = ctx
  return guard(ctx, async () => {
    const c = await cfg()
    if (!isValidNodeId(level, externalId)) return fail('invalid_input')
    if (!ext) return fail('not_configured')
    if (opts.allowNode && !(await opts.allowNode(level, externalId))) return fail('not_found')
    // 先问节点本身：外部源明说没有这个节点，就不再为它取示例与往里一层
    const b = await lookup(ctx, c, ext, level, externalId)
    if (b === 'not_found') return fail('not_found')
    if (!b) return fail('unavailable') // 整张图注定不可用，不再为它多花两次请求
    const [s, kids] = await Promise.all([
      sample(ctx, c, ext, level, externalId), level === 'topic' ? undefined : childrenOf(ctx, c, ext, level, externalId),
    ])
    const topicId = `${ext.id}:${externalId}`
    let onsite: EvidenceRecord[] = []
    let references: ReadonlyMap<string, readonly string[]> = new Map()
    let purposes: ReadonlyMap<string, ReadonlyMap<string, EvidenceCitationPurpose>> = new Map()
    let keys: string[] = []
    let pending: number | undefined
    // 往里一层：上级三级问外部树；主题往里是编辑绑到它的站内标签（篇数＝带这个标签的站内文章，与图谱同一批）
    let children: EvidenceTopic[] | null | undefined = kids === undefined ? undefined : kids?.children ?? null
    const childrenPartial = !!kids?.partial
    if (level === 'topic') {
      const bound = await curatedKeysForTopic(ctx, topicId)
      keys = bound ?? []
      if (keys.length > 0) ({ records: onsite, references, purposes, pending } = await onsiteRecords(ctx, c, keys))
      else if (c.reviewGate === 'reviewed_only') pending = 0
      if (store) {
        const groups = new Map(groupTags(onsite).map((g) => [g.key, g]))
        children = bound === null ? null : keys
          .map((k) => tagNode(k, groups.get(k)?.label ?? k, topicId, groups.get(k)?.count ?? 0))
          .sort((x, y) => (y.works_count ?? 0) - (x.works_count ?? 0) || (x.external_id < y.external_id ? -1 : x.external_id > y.external_id ? 1 : 0))
      }
    }
    const { records: community, aliases } = await communityRecords(ctx, c, keys)
    const records = [...onsite, ...community, ...dropExternalDuplicates(s ?? [], community, aliases)]
    const certainty = await certaintyFor(ctx, opts.certainty, { level, id: topicId })
    return ok<EvidenceMapData>({
      level,
      focus: b.node,
      parent: b.ancestors[0] ?? null,
      siblings: b.siblings,
      ...(b.partial ? { siblings_partial: true } : {}),
      records,
      view: pickEvidenceView(records),
      pooling: poolEvidence(records),
      sources: uniqueProvenance(records),
      onsite_only: !s,
      external_match: s ? 'matched' : 'unavailable',
      binding: null,
      edges: buildRecordEdges(records, references, { focusKeys: keys, purposes }),
      ...(certainty !== undefined ? { certainty } : {}),
      ...(children !== undefined ? { children } : {}),
      ...(childrenPartial ? { children_partial: true } : {}),
      ...pendingField('onsite_pending', pending),
    })
  })
}

/** 外部节点的全量格子（主题级附带编辑绑定标签下的站内层） */
export function getCounts(
  ctx: ServiceContext, level: ExternalLevel, externalId: string, scope: EvidenceCountScope = 'primary_topic',
): Promise<ServiceResult<EvidenceCountsData>> {
  const { opts, now, ext, cfg, cached } = ctx
  return guard(ctx, async () => {
    const c = await cfg()
    if (!isValidNodeId(level, externalId) || !(EVIDENCE_COUNT_SCOPES as readonly string[]).includes(scope)) return fail('invalid_input')
    if (!ext?.counts) return fail('not_configured')
    if (opts.allowNode && !(await opts.allowNode(level, externalId))) return fail('not_found')
    const b = await lookup(ctx, c, ext, level, externalId)
    if (b === 'not_found') return fail('not_found')
    if (!b) return fail('unavailable')
    const counts = await cached<EvidenceCountsData>(ck('counts', ext.id, level, externalId, scope), c.ttl.counts,
      () => ext.counts!(level, externalId, scope, b.node.display_name))
    if (!counts) return fail('unavailable')
    if (level !== 'topic') return ok(counts)
    const topicId = `${ext.id}:${externalId}`
    const keys = (await curatedKeysForTopic(ctx, topicId)) ?? []
    if (keys.length === 0) return ok({ ...counts, onsite: null })
    const { records, tagCaveats, pending } = await onsiteRecords(ctx, c, keys)
    return ok({
      ...counts,
      onsite: {
        ...withTagCaveats(countOnsiteLayer(records, {
          scope: { level: 'topic', id: topicId, display_name: b.node.display_name, tag_keys: keys },
          ...c.onsiteMeta, retrieved_at: now().toISOString(), excludeKeys: [],
        }), tagCaveats),
        ...pendingField('pending', pending),
      },
    })
  })
}

/** 一个标签的站内层：各站内维度的格子、图种可用性、以它为中心的共现图 */
export function getTagCounts(ctx: ServiceContext, tag: string): Promise<ServiceResult<EvidenceOnsiteCounts>> {
  const { now, cfg } = ctx
  return guard(ctx, async () => {
    const c = await cfg()
    const key = normalizeTag(tag)
    if (!key) return fail('invalid_input')
    const { records, tagCaveats, pending } = await onsiteRecords(ctx, c, [key])
    const label = groupTags(records).find((g) => g.key === key)?.label ?? tag.trim()
    return ok({
      ...withTagCaveats(countOnsiteLayer(records, {
        scope: { level: 'tag', id: `onsite:${key}`, display_name: label, tag_keys: [key] },
        ...c.onsiteMeta, retrieved_at: now().toISOString(),
      }), tagCaveats),
      ...pendingField('pending', pending),
    })
  })
}

/** 全站（或以某标签为中心的）标签共现图 */
export function getTagGraph(ctx: ServiceContext, query: TagGraphQuery = {}): Promise<ServiceResult<EvidenceTagGraph>> {
  const { now, log, store, cfg, cached, onsiteCache } = ctx
  return guard(ctx, async () => {
    const c = await cfg()
    const focus = query.focus == null || query.focus === '' ? null : normalizeTag(query.focus)
    if (query.focus && !focus) return fail('invalid_input')
    const graphOpts: TagGraphOptions = {
      focus, minSupport: query.minSupport ?? c.graph.minSupport, maxNodes: query.maxNodes ?? c.graph.maxNodes, ...c.onsiteMeta,
    }
    // 键带上所有会改变结果的设置（审阅门槛、账本怎么套、来源名与许可）：后台一改，下一次就不读旧口径下算的图。
    // 来源名与许可是宿主写的自由文字，整段转成 JSON 再拼，里面带竖线也不会撞键
    const meta = JSON.stringify([c.ledgerApply, c.onsiteMeta.source_label, c.onsiteMeta.license])
    const graphKey = ck('graph', c.reviewGate, focus ?? '*', graphOpts.minSupport ?? '-', graphOpts.maxNodes ?? '-', meta)
    const graph = await cached<EvidenceTagGraph>(graphKey, c.ttl.onsite, async () => {
      const { records, tagCaveats, pending } = await onsiteRecords(ctx, c, focus ? [focus] : undefined)
      const built = buildTagGraph(records, { ...graphOpts, retrieved_at: now().toISOString() })
      const g = {
        ...(tagCaveats.length > 0 ? { ...built, caveats: [...new Set([...built.caveats, ...tagCaveats])] } : built),
        ...pendingField('pending', pending),
      }
      if (store && g.nodes.length > 0) {
        const keys = g.nodes.map((n) => n.key)
        let found = new Map<string, EvidenceTagBinding>()
        try {
          found = store.getMany ? await store.getMany(keys) : new Map((await Promise.all(keys.map(async (k) => [k, await store.get(k)] as const)))
            .filter((x): x is readonly [string, EvidenceTagBinding] => !!x[1]))
        } catch (e) {
          log('[evidence.service] binding store failed', { error: e instanceof Error ? e.message : String(e) })
        }
        for (const n of g.nodes) {
          const b = found.get(n.key)
          n.topic_id = b && b.kind === 'curated' ? b.topic_id : null // 只认人工绑定
        }
      }
      return g
    }, () => true, onsiteCache)
    return graph ? ok(graph) : fail('unavailable')
  })
}

/** 当前生效的设置（后台 > 代码选项 > 缺省）；读口据此开关路由、定缓存时长 */
export async function settings(ctx: ServiceContext): Promise<EvidenceSettings> {
  const { cfg } = ctx
  return (await cfg()).settings
}
