/**
 * 服务向外部源取数的几条路：节点的缩放包、示例作品、往里一层、标签的机器匹配。全都走缓存，
 * 「没问成不写回」「没取全不进长缓存」就写在这里每一处的 `storable` 上。
 * 不管外部源怎么出网（那是外部源适配器的事），也不管取回来怎么拼成图谱。
 */
import type { EvidenceRecord, EvidenceTopic } from './types'
import { MACHINE_CANDIDATE_LIMIT, pickMachineCandidate } from './tags'
import type { MachineResolution } from './tags'
import type { ExternalEvidenceSource, ExternalLevel, ExternalNodeBundle } from './ports'
import { ck } from './service-cache'
import type { ServiceConfig } from './service-config'
import type { ServiceContext } from './service-context'

/** 「外部源明说没有这个节点」记多久（秒）。只记十分钟：对方、代理或地址配置回的 404 分不清，记短一点，弄错了也会自己好。 */
const GONE_SECONDS = 600

/** 约定：兄弟按篇数从多到少，没有篇数的排最后，同数按 id。在这里排，不指望外部源（接入方可以自己实现一个）。 */
const bySize = (a: EvidenceTopic, b: EvidenceTopic) =>
  (b.works_count ?? -1) - (a.works_count ?? -1) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/**
 * 一个节点的缩放包：整包 / `'not_found'`（外部源明说没有）/ null（这次没问成）。
 * 「没有」由取数的那一次直接带出来，不靠回读小缓存；小缓存只管「其间不再出网」与并发合并进来的那一路。
 */
export async function lookup(
  ctx: ServiceContext, c: ServiceConfig, source: ExternalEvidenceSource, level: ExternalLevel, id: string,
): Promise<ExternalNodeBundle | 'not_found' | null> {
  const { cached, goneCache, hostCache } = ctx
  const goneKey = ck('gone', source.id, level, id)
  const gone = async () => !!source.nodeLookup && (await goneCache.get(goneKey)) === true
  if (await gone()) return 'not_found'
  let notFound = false
  // 缓存键带版本：0.6.18 起一页放满而没有总数的算没取全，旧键下可能存着当成完整名单的（往里一层同）
  const b = await cached<ExternalNodeBundle>(ck('bundle2', source.id, level, id), c.ttl.bundle, async () => {
    if (!source.nodeLookup) return source.nodeBundle(level, id)
    const r = await source.nodeLookup(level, id)
    if (!r) return null
    if (r.kind === 'found') return r.bundle
    notFound = true
    await goneCache.set(goneKey, true, GONE_SECONDS)
    return null
  }, (v) => !v.partial, hostCache, () => !notFound)
  if (!b) return notFound || (await gone()) ? 'not_found' : null
  return { ...b, siblings: [...b.siblings].sort(bySize) }
}

// 缓存键带版本：0.4.0 起示例作品带发表来源、开放获取地址、自己挂的主题与同一批里的引用，旧键下存的没有这些
export function sample(ctx: ServiceContext, c: ServiceConfig, source: ExternalEvidenceSource, level: ExternalLevel, id: string) {
  const { cached } = ctx
  return cached<EvidenceRecord[]>(ck('sample2', source.id, level, id, c.sampleSize), c.ttl.sample, () => source.sampleWorks(level, id, c.sampleSize))
}

/** 往里一层（外部树）：分类树很少变，与缩放包同样缓存；没取全的不进长缓存 */
export function childrenOf(ctx: ServiceContext, c: ServiceConfig, source: ExternalEvidenceSource, level: ExternalLevel, id: string) {
  const { cached } = ctx
  return source.children
    ? cached(ck('children2', source.id, level, id), c.ttl.bundle, () => source.children!(level, id), (v) => !v.partial)
    : Promise.resolve(undefined)
}

/** 一个标签的机器匹配：从候选主题里挑一条。没问成 ⇒ `error`，不写回；查无 ⇒ `no_match`，照实写回 */
export async function machineResolve(
  ctx: ServiceContext, c: ServiceConfig, source: ExternalEvidenceSource, key: string, label: string,
): Promise<MachineResolution> {
  const { cached } = ctx
  // 缓存键带挑法的版本：0.3.0 起从最多 10 条候选里优先挑同名的，旧键下存的是「只看第一条」的结果
  const r = await cached<MachineResolution>(ck('resolve2', source.id, key), c.ttl.resolve, async () => {
    const cands = await source.suggestTopics(label, MACHINE_CANDIDATE_LIMIT)
    if (cands === null) return null
    const pick = pickMachineCandidate(key, cands)
    return pick ? { kind: 'matched', topic_id: pick.candidate.topic_id, display_name: pick.candidate.display_name } : { kind: 'no_match' }
  }, (v) => v.kind !== 'error')
  return r ?? { kind: 'error' }
}
