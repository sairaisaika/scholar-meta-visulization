/**
 * 宿主插件层的整份快照这条路：把社区导出整份拉回来（`refreshCommunityExport`）、把快照并进一张图（`mergeCommunityRecords`）。
 * 取文件、解析 JSON、取附带文件与「合并」那一段是与分片存储（community-shards.ts）共用的，所以也放在这里。
 * 引擎不出网：取文件的函数与哈希函数都由宿主传进来。不管验形的细节（community-export.ts）、不管按分片怎么存。
 */
import type {
  EvidenceCommunityExport, EvidenceCommunityExportIssue, EvidenceCommunityExportManifest, EvidenceRecord, EvidenceVerification,
} from './types'
import { normalizeTag } from './tags'
import { validateSettings } from './settings'
import { communityRecordsFromRows, dropExternalDuplicates } from './community-records'
import { readCommunityExport } from './community-export'
import { communityArticles } from './community-ports'
import { isRecord, text } from './community-shared'

// ── 宿主插件层：拉取与合并（0.6.1） ─────────────────────────────────────────────────
// 宿主不走服务层、自己装配图谱时，只需定时调 `refreshCommunityExport`、在装配处调 `mergeCommunityRecords`。
// 引擎不出网：取文件的函数（`get`）与哈希函数（`sha256`）都由宿主传进来，宿主照旧用自己的服务端包装与白名单。

/** 一份可直接存成 JSON 的社区导出快照（宿主存它；下次刷新与合并都只认它） */
export interface CommunityExportSnapshot {
  /** 导出根，末尾不带 `/` */
  base: string
  /** 内容最后一次真的变了、被取回的时刻（记录脚注的取数时间用它） */
  fetched_at: string
  /** 清单里的分片：路径 → sha256（判「没变」用） */
  shards: Record<string, string>
  /** 附带文件的 sha256；没有该文件为 null */
  extras: { bindings: string | null; concepts: string | null; frames: string | null }
  /** 引擎读回的导出（`readCommunityExport` 的结果） */
  export: EvidenceCommunityExport
}

/** 刷新失败的原因：`unreachable` 取不到文件（含非 200）；`bad_path` 清单里的路径不是相对路径；`hash_mismatch` 分片哈希对不上；
 *  `bad_json` 文件不是合法 JSON / JSON Lines；`bad_export` 引擎读回不过（契约版本不符、清单形状不对、整片坏、附带文件不是数组）；
 *  `incomplete` 读到的作品数不等于清单的分片之和或 `counts.works`；`host_error` 宿主传进来的 `sha256` / `now` 抛了 */
export type CommunityRefreshFailure = 'unreachable' | 'bad_path' | 'hash_mismatch' | 'bad_json' | 'bad_export' | 'incomplete' | 'host_error'

export interface CommunityRefreshResult {
  /** `updated` 内容变了，存新快照；`unchanged` 没变；`failed` 这次没成，`snapshot` 原样是上一份（可能为 null） */
  status: 'updated' | 'unchanged' | 'failed'
  snapshot: CommunityExportSnapshot | null
  reason: CommunityRefreshFailure | null
  /** 出问题的文件（相对导出根）；没有为 null */
  path: string | null
  /** 引擎读回时的逐条问题（成功时也可能有不致命的，如摘要被置空） */
  issues: EvidenceCommunityExportIssue[]
}

export interface CommunityRefreshOptions {
  /** 导出根地址，例如 `https://<平台>/export/v1` */
  base: string
  /** 取一个文件；宿主传自己的服务端取数（只要有 `status` 与 `text()`） */
  get: (url: string) => Promise<{ status: number; text(): Promise<string> }>
  /** 对 UTF-8 文本算 sha256（十六进制小写） */
  sha256: (text: string) => string | Promise<string>
  /** 上一份快照；没有就 null */
  previous?: CommunityExportSnapshot | null
  now?: () => Date
}

export const EXTRA_FILES = ['bindings', 'concepts', 'frames'] as const
export const SAFE_PATH = /^[A-Za-z0-9_\-.]+(\/[A-Za-z0-9_\-.]+)*$/
/** 清单里「变了就算内容变了」的元信息：生成时间、来源提交、计数不算（它们每次导出都可能变，而作品与裁决没变） */
export const manifestMeta = (m: EvidenceCommunityExportManifest) =>
  JSON.stringify([m.contract, m.label, m.license, m.repository, m.policy, m.facet_vocab, m.concepts_version, m.maintainers])

/**
 * 拉一次社区导出：清单 → 附带文件 → 分片（分片集合与哈希都没变就复用上一份的作品，不下载）→ 逐个核 sha256 → 逐行解析 → `readCommunityExport`。
 * 作品数必须等于清单各分片之和、不能有整片坏掉。任何一步不成都返回 `failed` 并原样交回上一份——失败不等于没有数据。从不抛。
 */
export async function refreshCommunityExport(opts: CommunityRefreshOptions): Promise<CommunityRefreshResult> {
  const previous = opts.previous ?? null
  try {
    return await refreshOnce(opts, previous)
  } catch {
    // 只会是宿主传进来的函数（sha256 / now）抛了：照样交回上一份，不让定时任务崩
    return { status: 'failed', snapshot: previous, reason: 'host_error', path: null, issues: [] }
  }
}

/** 快照的形状能不能拿来复用（存储读回的可能缺字段）；不能就当没有上一份来拉，失败时仍原样交回 */
function reusableSnapshot(x: CommunityExportSnapshot | null): x is CommunityExportSnapshot {
  return x !== null && isRecord(x) && typeof x.base === 'string' && isRecord(x.shards) && isRecord(x.extras)
    && isRecord(x.export) && Array.isArray(x.export.works) && isRecord(x.export.manifest)
}

type Loader = (path: string) => Promise<{ status: number; text: string } | null>
type ExtraName = (typeof EXTRA_FILES)[number]

/** 取 `base` 下的一个文件：只有 200 才读正文；取数抛了 ⇒ `null`（没问成） */
export function makeLoader(base: string, get: CommunityRefreshOptions['get']): Loader {
  return async (path) => {
    try {
      const res = await get(`${base}/${path}`)
      return { status: res.status, text: res.status === 200 ? await res.text() : '' }
    } catch {
      return null
    }
  }
}

export function parseJson(t: string): { ok: true; value: unknown } | { ok: false } {
  try { return { ok: true, value: JSON.parse(t) } } catch { return { ok: false } }
}

/** JSON Lines：空行跳过；有一行解析不了 ⇒ `null` */
export function parseJsonLines(t: string): unknown[] | null {
  const rows: unknown[] = []
  for (const line of t.split('\n')) {
    if (!line.trim()) continue
    const j = parseJson(line)
    if (!j.ok) return null
    rows.push(j.value)
  }
  return rows
}

/** 附带文件：200 或 404（当没有）；别的状态 ⇒ 没问成。每个文件先判状态、再解析、再算哈希 */
export async function fetchExtras(load: Loader, sha256: CommunityRefreshOptions['sha256']): Promise<
  { ok: true; raw: Record<ExtraName, unknown>; hashes: Record<ExtraName, string | null> }
  | { ok: false; reason: 'unreachable' | 'bad_json' | 'bad_export'; path: string }
> {
  const raw: Record<ExtraName, unknown> = { bindings: undefined, concepts: undefined, frames: undefined }
  const hashes: Record<ExtraName, string | null> = { bindings: null, concepts: null, frames: null }
  for (const name of EXTRA_FILES) {
    const path = `${name}.json`
    const res = await load(path)
    if (!res || (res.status !== 200 && res.status !== 404)) return { ok: false, reason: 'unreachable', path }
    if (res.status === 404) continue
    const j = parseJson(res.text)
    if (!j.ok) return { ok: false, reason: 'bad_json', path }
    if (!Array.isArray(j.value)) return { ok: false, reason: 'bad_export', path }
    raw[name] = j.value
    hashes[name] = String(await sha256(res.text)).toLowerCase()
  }
  return { ok: true, raw, hashes }
}

async function refreshOnce(opts: CommunityRefreshOptions, previous: CommunityExportSnapshot | null): Promise<CommunityRefreshResult> {
  const base = opts.base.replace(/\/+$/, '')
  const fail = (reason: CommunityRefreshFailure, path: string | null, issues: EvidenceCommunityExportIssue[] = []): CommunityRefreshResult =>
    ({ status: 'failed', snapshot: previous, reason, path, issues })
  const load = makeLoader(base, opts.get)

  const mres = await load('manifest.json')
  if (!mres || mres.status !== 200) return fail('unreachable', 'manifest.json')
  const mjson = parseJson(mres.text)
  if (!mjson.ok) return fail('bad_json', 'manifest.json')
  const rawShards = isRecord(mjson.value) && Array.isArray(mjson.value.shards) ? mjson.value.shards : null
  if (!rawShards) return fail('bad_export', 'manifest.json')
  const shards: Record<string, string> = {}
  let expected = 0
  for (const sh of rawShards) {
    const path = isRecord(sh) && text(sh.path) ? sh.path : ''
    if (!SAFE_PATH.test(path) || path.split('/').includes('..')) return fail('bad_path', path || null)
    shards[path] = isRecord(sh) && text(sh.sha256) ? sh.sha256.toLowerCase() : ''
    expected += isRecord(sh) && typeof sh.works === 'number' ? sh.works : 0
  }

  const fetched = await fetchExtras(load, opts.sha256)
  if (!fetched.ok) return fail(fetched.reason, fetched.path)
  const { raw: extras, hashes: extraHashes } = fetched

  const samePaths = (a: Record<string, string>, b: Record<string, string>) => {
    const ka = Object.keys(a).sort()
    const kb = Object.keys(b).sort()
    return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a[k] === b[k])
  }
  const reuse = reusableSnapshot(previous) && previous.base === base && samePaths(previous.shards, shards)
  const shardArrays: unknown[][] = []
  if (reuse && previous) {
    shardArrays.push(previous.export.works as unknown[])
  } else {
    for (const path of Object.keys(shards)) {
      const res = await load(path)
      if (!res || res.status !== 200) return fail('unreachable', path)
      if (String(await opts.sha256(res.text)).toLowerCase() !== shards[path]) return fail('hash_mismatch', path)
      const rows = parseJsonLines(res.text)
      if (!rows) return fail('bad_json', path)
      shardArrays.push(rows)
    }
  }

  const r = readCommunityExport(mjson.value, shardArrays, extras)
  if (!r.ok) return fail('bad_export', 'manifest.json', r.issues)
  if (r.issues.some((i) => i.code === 'not_an_object' || i.code === 'too_many_works')) return fail('bad_export', null, r.issues)
  if (r.value.works.length !== expected || r.value.works.length !== r.value.manifest.counts.works) return fail('incomplete', null, r.issues)

  if (reuse && previous && manifestMeta(previous.export.manifest) === manifestMeta(r.value.manifest)
    && EXTRA_FILES.every((n) => previous.extras[n] === extraHashes[n])) {
    return { status: 'unchanged', snapshot: previous, reason: null, path: null, issues: r.issues }
  }
  const at = (opts.now ?? (() => new Date()))().toISOString()
  return { status: 'updated', snapshot: { base, fetched_at: at, shards, extras: extraHashes, export: r.value }, reason: null, path: null, issues: r.issues }
}

export interface CommunityMergeInput {
  /** 这张图的站内标签（任何写法；函数里换成引擎 `normalizeTag` 键）。标签级是当前标签，主题级是对应到该主题的站内标签 */
  tags: readonly string[]
  /** 这张图的外部示例记录 */
  external: readonly EvidenceRecord[]
  /** 引擎设置（只看 `community.apply` 与 `community.minVerification`；缺的取缺省，不合法的退回缺省） */
  settings?: Readonly<Record<string, unknown>> | null
}

/** 合并前的两样准备：设置（缺的取缺省，不合法的退回缺省）与这张图的标签键（引擎 `normalizeTag` 形，去重）。 */
export function mergePlan(input: CommunityMergeInput) {
  const values = validateSettings(input.settings ?? {}).values
  const keys = [...new Set(input.tags.map((t) => normalizeTag(t)).filter((k): k is string => k !== null))]
  return { on: values['community.apply'] === 'tags_and_records' && keys.length > 0, keys, minVerification: values['community.minVerification'] }
}

/** 合并的那一段（整份快照与分片存储两条路共用，只有这一份）：导出里带这些标签键的作品 → 记录，再从外部示例里去掉同一篇。 */
export function mergeExportRecords(
  exp: EvidenceCommunityExport, fetchedAt: string, keys: readonly string[], minVerification: EvidenceVerification, external: readonly EvidenceRecord[],
): { community: EvidenceRecord[]; external: EvidenceRecord[] } {
  const rows = communityArticles(exp, keys, minVerification)
  // 行已经按导出里的 tag_key 挑过；不再按标签显示名二次过滤（显示名与键可以不同）
  const { records, aliases } = communityRecordsFromRows(rows, { label: exp.manifest.label, license: exp.manifest.license, retrieved_at: fetchedAt }, null)
  return { community: records, external: dropExternalDuplicates(external, records, aliases) }
}

/**
 * 把社区导出并进一张图：`community.apply` 是 `tags_and_records` 且有快照时，取带这些标签的社区作品（一篇一条记录，来源 community，
 * 出处是导出的来源名与 CC0），并从外部示例里去掉同一篇（同 DOI 或同 OpenAlex 编号）；否则社区为空、外部示例原样。纯函数，零 IO。
 */
export function mergeCommunityRecords(
  snapshot: Pick<CommunityExportSnapshot, 'export' | 'fetched_at'> | null | undefined,
  input: CommunityMergeInput,
): { community: EvidenceRecord[]; external: EvidenceRecord[] } {
  const plan = mergePlan(input)
  if (!snapshot || !plan.on) return { community: [], external: [...input.external] }
  return mergeExportRecords(snapshot.export, snapshot.fetched_at, plan.keys, plan.minVerification, input.external)
}
