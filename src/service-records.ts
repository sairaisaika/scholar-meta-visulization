/**
 * 服务里站内这一侧的装配：站内文章变成记录（验形、套账本、按标签圈、过审阅门槛）、社区记录、
 * 读编辑绑定表、读证据确定性评级，外加拼图谱时共用的几个小件。
 * 不管外部源（service-external.ts），也不管哪个方法怎么把它们拼成结果。
 */
import type {
  EvidenceCaveat, EvidenceCertainty, EvidenceOnsiteCounts, EvidenceProvenance, EvidenceRecord, EvidenceScaleLevel, EvidenceTagBinding,
  EvidenceTopic, EvidenceWorkTag,
} from './types'
import { recordTagKeys } from './tags'
import { applyReviewGate, intakeArticles } from './onsite'
import { applyWorkTags } from './ledger'
import type { CertaintySource } from './ports'
import { checkCertainty } from './appraisal'
import { communityRecordsFromRows } from './community-records'
import type { ServiceConfig } from './service-config'
import type { ServiceContext } from './service-context'

/** 一批记录的出处，同一个来源、许可与取数时刻的只留一条 */
export const uniqueProvenance = (records: readonly EvidenceRecord[]): EvidenceProvenance[] => {
  const seen = new Map<string, EvidenceProvenance>()
  for (const r of records) {
    const k = `${r.provenance.source_label}\u0000${r.provenance.license}\u0000${r.provenance.retrieved_at}`
    if (!seen.has(k)) seen.set(k, r.provenance)
  }
  return [...seen.values()]
}

export async function onsiteRecords(ctx: ServiceContext, c: ServiceConfig, tagKeys?: readonly string[]) {
  const { opts, now, log } = ctx
  const rows = await opts.onsite.listArticles(tagKeys ? { tagKeys } : {})
  const out = intakeArticles(Array.isArray(rows) ? rows : [], { ...c.onsiteMeta, retrieved_at: now().toISOString() })
  if (out.issues.length > 0) log('[evidence.onsite] intake issues', { articles: out.issues.length })
  let all = out.records
  let ledger: { decisions: ReadonlyMap<string, readonly EvidenceWorkTag[]>; mode: 'merge' | 'ledger_only'; disputed: boolean } | null = null
  if (opts.workTags && c.ledgerApply !== 'off' && all.length > 0) {
    const decisions = await opts.workTags.forWorks(all.flatMap((r) => (r.doi ? [r.id, `doi:${r.doi}`] : [r.id])))
    const applied = applyWorkTags(all, decisions, { mode: c.ledgerApply })
    all = applied.records
    ledger = { decisions, mode: c.ledgerApply, disputed: applied.stats.disputed_excluded > 0 }
  }
  const want = tagKeys ? new Set(tagKeys) : null
  const scoped = want ? all.filter((r) => recordTagKeys(r).some((k) => want.has(k))) : all
  // 审阅门槛：没审阅的照常发表，只是不进标签与图谱；数一下有几篇在等（只数圈进来的这些）
  const gated = c.reviewGate === 'reviewed_only' ? applyReviewGate(scoped) : null
  const records = gated ? gated.records : scoped
  const pending = gated ? gated.pending : undefined
  const tagCaveats: EvidenceCaveat[] = []
  if (ledger) {
    // 「有模型决定的标签」只看最终圈进来的记录（再套一遍是幂等的，只为数它）；「有争议没计入」看候选全体：争议可能正是它没被圈进来的原因
    if (applyWorkTags(records, ledger.decisions, { mode: ledger.mode }).stats.model_decided > 0) tagCaveats.push('model_decided_tags')
    if (ledger.disputed) tagCaveats.push('disputed_tags_excluded')
  }
  return { records, references: out.references, purposes: out.purposes, tagCaveats, pending }
}

/**
 * 社区记录（0.6.0）：接了社区端口且设置为 `tags_and_records` 才取；同一套验形，`source: 'community'`。
 * 端口抛错 ⇒ 抛给 guard（这次 unavailable，不拿一半数据凑图）。
 */
export async function communityRecords(
  ctx: ServiceContext, c: ServiceConfig, tagKeys: readonly string[],
): Promise<{ records: EvidenceRecord[]; aliases: string[] }> {
  const { opts, now, log } = ctx
  const src = opts.community
  if (!src || c.communityApply !== 'tags_and_records' || tagKeys.length === 0) return { records: [], aliases: [] }
  const rows = await src.listArticles({ tagKeys })
  const out = communityRecordsFromRows(Array.isArray(rows) ? rows : [], {
    label: src.label ?? 'Community annotations', license: src.license ?? 'CC0-1.0', retrieved_at: now().toISOString(),
  }, tagKeys)
  if (out.issues > 0) log('[evidence.community] intake issues', { articles: out.issues })
  return { records: out.records, aliases: out.aliases }
}

/** 开了审阅门槛才下发「还有几篇在等」 */
export const pendingField = <K extends string>(key: K, pending: number | undefined) =>
  (pending === undefined ? {} : { [key]: pending }) as Partial<Record<K, number>>

/** 账本的图注加到「标签」那一维的格子与共现图上 */
export const withTagCaveats = <T extends EvidenceOnsiteCounts>(data: T, extra: readonly EvidenceCaveat[]): T => extra.length === 0 ? data : {
  ...data,
  series: data.series.map((s) => (s.dimension === 'tag' ? { ...s, caveats: [...new Set([...(s.caveats ?? []), ...extra])] } : s)),
  tag_graph: data.tag_graph ? { ...data.tag_graph, caveats: [...new Set([...data.tag_graph.caveats, ...extra])] } : null,
}

/** 标签自己的绑定。`failed`：绑定表这次没读出来（日志已记），不等于没有绑定 */
export async function safeBinding(ctx: ServiceContext, key: string): Promise<{ binding: EvidenceTagBinding | null; failed: boolean }> {
  const { store, log } = ctx
  if (!store) return { binding: null, failed: false }
  try { return { binding: await store.get(key), failed: false } } catch (e) {
    log('[evidence.service] binding store failed', { error: e instanceof Error ? e.message : String(e) })
    return { binding: null, failed: true }
  }
}

/** 编辑绑到这个主题的标签键。null ＝ 绑定表这次没取到（日志已记）；没配绑定表 ⇒ []。 */
export async function curatedKeysForTopic(ctx: ServiceContext, topicId: string): Promise<string[] | null> {
  const { store, log } = ctx
  if (!store) return []
  try {
    return (await store.listByTopic(topicId)).filter((b) => b.kind === 'curated' && b.topic_id === topicId).map((b) => b.tag_key)
  } catch (e) {
    log('[evidence.service] binding store failed', { error: e instanceof Error ? e.message : String(e) })
    return null
  }
}

/**
 * 一个范围的证据确定性评级：没接端口 ⇒ undefined（不下发）；取不到 / 抛错 ⇒ null（UI 说「这次没取到」）；
 * 逐条验形，不合格的丢掉并记日志（只记条数，不记内容）。
 */
export async function certaintyFor(
  ctx: ServiceContext, source: CertaintySource | null | undefined, scope: { level: EvidenceScaleLevel; id: string },
): Promise<EvidenceCertainty[] | null | undefined> {
  const { log } = ctx
  if (!source) return undefined
  let raw: readonly unknown[] | null
  try { raw = await source.forScope(scope) } catch (e) {
    log('[evidence.service] certainty source failed', { error: e instanceof Error ? e.message : String(e) })
    return null
  }
  if (!Array.isArray(raw)) return null
  const ok = raw.map(checkCertainty).filter((x): x is EvidenceCertainty => x !== null)
  if (ok.length < raw.length) log('[evidence.service] certainty entries dropped', { dropped: raw.length - ok.length })
  return ok
}

/** 把一个站内标签写成图谱里的一个节点 */
export const tagNode = (key: string, label: string, parentId: string | null, count: number | null): EvidenceTopic => ({
  id: `onsite:${key}`, source: 'onsite', external_id: key, level: 'tag', display_name: label, description: null, parent_id: parentId, works_count: count,
})
