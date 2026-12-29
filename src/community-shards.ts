/**
 * 宿主分片存储这条路：存储端口的协议与索引的形状、增量刷新（先写分片、后换索引、下次才清旧键）、按标签读、体检、
 * 分片版的合并，以及端口的内存参考实现。
 * 取文件与「合并」那一段用的是 community-refresh.ts 里的同一份；验形用 community-export.ts 的。本文件不认识任何具体的存储。
 */
import type {
  EvidenceCommunityExport, EvidenceCommunityExportIssue, EvidenceCommunityExportManifest, EvidenceCommunityWork, EvidenceConcept, EvidenceRecord,
  EvidenceTagBinding,
} from './types'
import { normalizeTag } from './tags'
import { normalizeWorkId } from './tagging'
import { readExtras, readManifest, readWorkShards } from './community-export'
import {
  EXTRA_FILES, SAFE_PATH, fetchExtras, makeLoader, manifestMeta, mergeExportRecords, mergePlan, parseJson, parseJsonLines,
  type CommunityMergeInput, type CommunityRefreshFailure, type CommunityRefreshOptions,
} from './community-refresh'
import { isRecord, text } from './community-shared'

// ── 宿主分片存储：作品多了以后按分片存、只下载变了的分片（0.6.3） ──────────────────────────────
// 整份快照把全部作品放进一个 JSON：每张图都要把它整份读出来，改一篇也要整份重写。这里换一种存法——
// 宿主实现一个五个动作的存储端口（读 / 写索引，读 / 写 / 删一个分片），引擎负责刷新与读取：
//   · 分片按内容寻址（键 = 清单里的路径 + `@` + sha256），哈希没变的分片不下载、不重写；
//   · 生效的分片清单在索引里，**最后才换**：读的人看到的总是完整的一版，任何一步不成索引都不动；
//   · 写到一半被杀：动手写分片之前先把要写的键记进索引的 `pending`；下一次成功的刷新把其中没生效的删掉（端口不需要「列出所有键」）；
//   · 有人正在读旧版：换索引时旧键不马上删，记进 `retired`，下一次刷新才删——正在读的请求有一个刷新周期的时间读完。
//   · 一次没成的刷新不动存储：清理也排在新的一版全部验过之后；动手之前重读一次索引，别的刷新已换成新版就停手（只缩小窗口，互斥仍要宿主做）；
//   · 存储自己丢了分片：刷新看不到（没变的分片它不读）；宿主定期调体检入口 `checkCommunityShards`，它按索引逐片读一遍、报缺哪片，只读不写。
// 整份快照的两个函数（`refreshCommunityExport` / `mergeCommunityRecords`）照旧保留，小站照旧能用。

/** 索引里的一片：存储键、哈希、作品数、这一片里出现过的标签键 */
export interface CommunityShardEntry {
  /** 存储键：`${清单里的路径}@${sha256}`（对端口来说是不透明字符串） */
  key: string
  sha256: string
  works: number
  /** 这一片里出现过的全部 `tag_key`（不分状态，排序去重）。读取时用它挑分片——是超集：列着的标签不一定「有」，没列的一定没有 */
  tags: string[]
}

/** 分片存储的索引（可直接存成 JSON）。读取与合并只认索引里「生效」的那份清单 */
export interface CommunityShardIndex {
  /** 导出根，末尾不带 `/` */
  base: string
  /** 内容最后一次真的变了、被取回的时刻（记录脚注的取数时间用它） */
  fetched_at: string
  /** 引擎读回的清单 */
  manifest: EvidenceCommunityExportManifest
  /** 生效的分片：清单里的路径 → 这一片 */
  shards: Record<string, CommunityShardEntry>
  /** 附带文件：哈希与读回后的值（没有该文件 ⇒ sha256 为 null、值为空数组） */
  extras: {
    bindings: { sha256: string | null; value: EvidenceTagBinding[] }
    concepts: { sha256: string | null; value: EvidenceConcept[] }
    frames: { sha256: string | null; value: EvidenceCommunityExport['frames'] }
  }
  /** 写到一半的键（动手写分片之前先记在这里；下一次成功的刷新删掉其中没生效的） */
  pending: string[]
  /** 上一版退下来的键（下一次刷新才删，给正在读的请求留一个刷新周期） */
  retired: string[]
}

/**
 * 宿主实现的分片存储端口：键是不透明字符串，值可直接存成 JSON。宿主用自己的表或键值存储实现。
 * 要求：`writeIndex` 与 `writeShard` 各自原子（要么整个写进去、要么没写；不需要跨调用的事务）；`readShard` 没有这个键回 null；
 * `deleteShard` 删不存在的键不算错（清理可能重复做）；存储不能自己淘汰分片（不要设过期时间）；失败就抛，引擎接住。
 */
export interface CommunityShardStore {
  readIndex(): Promise<CommunityShardIndex | null>
  writeIndex(index: CommunityShardIndex): Promise<void>
  readShard(key: string): Promise<readonly EvidenceCommunityWork[] | null>
  writeShard(key: string, works: readonly EvidenceCommunityWork[]): Promise<void>
  deleteShard(key: string): Promise<void>
}

export interface CommunityShardRefreshOptions {
  /** 导出根地址，例如 `https://<平台>/export/v1` */
  base: string
  /** 取一个文件；宿主传自己的服务端取数（只要有 `status` 与 `text()`） */
  get: CommunityRefreshOptions['get']
  /** 对 UTF-8 文本算 sha256（十六进制小写） */
  sha256: CommunityRefreshOptions['sha256']
  store: CommunityShardStore
  now?: () => Date
}

export interface CommunityShardRefreshResult {
  /** `updated` 内容变了，索引已换成新的一版；`unchanged` 没变，除了清掉上次留下的键，什么都没写；`failed` 这次没成，生效的那一版原样还在 */
  status: 'updated' | 'unchanged' | 'failed'
  /**
   * 失败原因：整份快照的那几种，再加 `store_error`（存储端口抛了）与 `superseded`（这次刷新期间，别的刷新已经把生效的一版换掉了：
   * 这一次停手、什么都没写，读到的是那一版新的；下次刷新照常）
   */
  reason: CommunityRefreshFailure | 'store_error' | 'superseded' | null
  /** 出问题的文件（相对导出根）；没有为 null */
  path: string | null
  /** 引擎读回时的逐条问题（只含这次下载的分片与附带文件；成功时也可能有不致命的） */
  issues: EvidenceCommunityExportIssue[]
  /** `downloaded` 这次下载并验过的分片数；`reused` 哈希没变、没下载的分片数；`removed` 上一版有、这一版清单里没有的路径数 */
  shards: { downloaded: number; reused: number; removed: number }
  /** 清理掉的键数（上次写到一半的、上一版退下来的） */
  cleaned: number
  /** 没清成的次数（端口抛了：没删掉的键留到下次；清理后的索引没写回也算一次）。不致命 */
  cleanup_failed: number
}

export type CommunityShardReadFailure = 'no_index' | 'missing_shard' | 'store_error'

export type CommunityShardReadResult =
  | { ok: true; index: CommunityShardIndex; works: EvidenceCommunityWork[]; shards_read: number; duplicates: number }
  /** `no_index` 还没刷新成功过（或索引读回形状不可用）；`missing_shard` 索引指着的分片读不到或与索引对不上；`store_error` 端口抛了 */
  | { ok: false; reason: CommunityShardReadFailure; path: string | null }

const shardKey = (path: string, sha256: string) => `${path}@${sha256}`
const own = <T>(o: Record<string, T>, k: string): T | undefined => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined)
const keyList = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((k): k is string => typeof k === 'string' && k.length > 0))] : [])
const workKey = (w: EvidenceCommunityWork) => normalizeWorkId(w.work_id) ?? w.work_id
const shardEntries = (index: CommunityShardIndex): CommunityShardEntry[] => Object.keys(index.shards).map((p) => index.shards[p]!)

/**
 * 索引的形状能不能当「生效的一版」用（存储读回的可能缺字段）。与 `reusableSnapshot` 同样宽松，另加一条：
 * 清单里的每一片都得在生效清单里——首次刷新写到一半留下的占位索引不满足这一条，所以读的人看到的是「还没有」，不是「空的」。
 */
function usableShardIndex(x: unknown): x is CommunityShardIndex {
  if (!isRecord(x) || typeof x.base !== 'string' || typeof x.fetched_at !== 'string') return false
  const m = x.manifest
  const shards = x.shards
  const extras = x.extras
  if (!isRecord(m) || !Array.isArray(m.shards) || typeof m.label !== 'string' || typeof m.license !== 'string') return false
  if (!isRecord(shards) || !isRecord(extras)) return false
  for (const k of Object.keys(shards)) {
    const e = shards[k]
    if (!isRecord(e) || !text(e.key) || !text(e.sha256) || typeof e.works !== 'number' || !Array.isArray(e.tags)) return false
  }
  for (const sh of m.shards) if (!isRecord(sh) || typeof sh.path !== 'string' || own(shards, sh.path) === undefined) return false
  return EXTRA_FILES.every((n) => { const e = extras[n]; return isRecord(e) && Array.isArray(e.value) })
}

/**
 * 增量刷新分片存储：读索引 → 拉清单与附带文件 → 哈希没变的分片不下载 → 变了的逐片下载、核 sha256、验形
 * → **全部验过之后**才动存储：重读一次索引（生效的一版变了就停手，报 `superseded`）→ 清掉上次留下的待清理键
 * → 把要写的键记进 `pending`，再逐片写到新键 → 最后换索引（旧键记进 `retired`）。
 * 任何一步不成：返回 `failed` 与原因，索引里生效的分片清单不动，读到的还是上一版完整数据——失败不等于没有数据。从不抛。
 * 同一时刻只应有一个刷新在跑（宿主的定时任务自己保证）：重读只缩小两次刷新撞上的窗口，代替不了互斥。清理绝不删生效清单里的键，也不删这一版要用的键。
 */
export async function refreshCommunityShards(opts: CommunityShardRefreshOptions): Promise<CommunityShardRefreshResult> {
  const progress: ShardProgress = { shards: { downloaded: 0, reused: 0, removed: 0 }, cleaned: 0, cleanup_failed: 0, issues: [] }
  try {
    return await refreshShardsOnce(opts, progress)
  } catch {
    // 存储端口的抛错都在里面接住了；到这里的只会是宿主传进来的函数（sha256 / now）抛了。它们都在动存储之前调用，所以存储一个字都没写
    return shardResult(progress, 'failed', 'host_error', null)
  }
}

interface ShardProgress {
  shards: { downloaded: number; reused: number; removed: number }; cleaned: number; cleanup_failed: number; issues: EvidenceCommunityExportIssue[]
}
const shardResult = (
  p: ShardProgress, status: CommunityShardRefreshResult['status'], reason: CommunityShardRefreshResult['reason'], path: string | null,
): CommunityShardRefreshResult =>
  ({ status, reason, path, issues: p.issues, shards: { ...p.shards }, cleaned: p.cleaned, cleanup_failed: p.cleanup_failed })
/** 调一次存储端口：抛了（同步或异步）都接住 */
async function port<T>(call: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false }> {
  try { return { ok: true, value: await call() } } catch { return { ok: false } }
}

// ── 增量刷新的四段：每段把自己算出来的东西交回来，下一段接着用；哪一段不成就回 Failed ──────────────

/** 这一段没成：原因与出问题的文件 */
interface Failed { failed: Exclude<CommunityShardRefreshResult['reason'], null>; path: string | null }
const failed = (reason: Failed['failed'], path: string | null = null): Failed => ({ failed: reason, path })

/** ① 的结果：上一版生效的索引（形状不可用就是 null）、它引用的键、还没清的待清理键 */
interface Leftovers { prev: CommunityShardIndex | null; active: Set<string>; pending: string[]; retired: string[] }
/** ② 的结果：清单里各片的路径、哈希、作品数（按清单的次序），与读回的清单 */
interface ShardPlan { plan: Array<{ path: string; sha256: string; works: number }>; paths: Set<string>; manifest: EvidenceCommunityExportManifest }
/** ③ 的结果：每个路径这一版用哪一片，以及这次新下载、等着写的片 */
interface Gathered { entries: Map<string, CommunityShardEntry>; fresh: Array<{ path: string; key: string; works: EvidenceCommunityWork[] }> }
/** ④ 要的全部东西 */
interface ShardCommit {
  base: string
  at: string
  left: Leftovers
  planned: ShardPlan
  gathered: Gathered
  extraHashes: Record<(typeof EXTRA_FILES)[number], string | null>
  extraValues: Pick<EvidenceCommunityExport, 'bindings' | 'concepts' | 'frames'>
}

async function refreshShardsOnce(opts: CommunityShardRefreshOptions, progress: ShardProgress): Promise<CommunityShardRefreshResult> {
  const base = opts.base.replace(/\/+$/, '')
  const store = opts.store
  const issues = progress.issues
  const fail = (reason: Failed['failed'], path: string | null = null) => shardResult(progress, 'failed', reason, path)
  const load = makeLoader(base, opts.get)

  const start = await readStored(store)
  if ('failed' in start) return fail(start.failed, start.path)
  const { prev } = start

  const planned = await readShardPlan(load, issues)
  if ('failed' in planned) return fail(planned.failed, planned.path)
  const { plan, paths, manifest } = planned

  // 附带文件：200 或 404（当没有）；别的状态 ⇒ 没问成
  const fetched = await fetchExtras(load, opts.sha256)
  if (!fetched.ok) return fail(fetched.reason, fetched.path)
  const { raw: extraRaw, hashes: extraHashes } = fetched
  const extraValues = readExtras(extraRaw, issues)

  const reusable = prev !== null && prev.base === base ? prev : null
  // 哈希按方法调（不拆成裸函数传）：宿主的选项可以是类实例，方法里用得到 this
  const gathered = await gatherShards(plan, reusable, load, (t) => opts.sha256(t), progress)
  if ('failed' in gathered) return fail(gathered.failed, gathered.path)
  const { fresh } = gathered
  progress.shards.removed = prev ? Object.keys(prev.shards).filter((p) => !paths.has(p)).length : 0

  // 都没变（分片集合与次序、每个哈希、附带文件哈希、清单元信息）⇒ unchanged；再没有要清的，就一个字都不写
  const unchanged = reusable !== null && fresh.length === 0 && progress.shards.removed === 0
    && reusable.manifest.shards.length === plan.length && reusable.manifest.shards.every((sh, i) => sh.path === plan[i]!.path)
    && manifestMeta(reusable.manifest) === manifestMeta(manifest)
    && EXTRA_FILES.every((n) => reusable.extras[n].sha256 === extraHashes[n])
  if (unchanged && start.pending.length + start.retired.length === 0) return shardResult(progress, 'unchanged', null, null)
  // 宿主的时钟在动存储之前问：它抛了也不会留下写到一半的东西
  const at = unchanged ? '' : (opts.now ?? (() => new Date()))().toISOString()

  // 从这里起才动存储。先重读一次索引：取文件这段时间里别的刷新可能已经换成了新版
  const again = await readStored(store)
  if ('failed' in again) return fail(again.failed, again.path)
  if (versionOf(again.prev) !== versionOf(prev)) return fail('superseded')
  const left = await cleanLeftovers(store, start, again, new Set([...gathered.entries.values()].map((e) => e.key)), progress)
  if (unchanged) {
    // 清单变了才写回一次；没写成不致命，下次再删一遍
    const same = left.pending.length === again.pending.length && left.retired.length === again.retired.length
    if (left.prev && !same) {
      const index = { ...left.prev, pending: left.pending, retired: left.retired }
      if (!(await port(() => store.writeIndex(index))).ok) progress.cleanup_failed++
    }
    return shardResult(progress, 'unchanged', null, null)
  }
  const wrote = await commitShards(store, { base, at, left, planned, gathered, extraHashes, extraValues })
  if (wrote) return fail(wrote.failed, wrote.path)
  return shardResult(progress, 'updated', null, null)
}

/** ① 读索引（形状不可用就当没有），只读不写：生效的一版、它引用的键、上次留下的待清理键（写到一半的、上一版退下来的） */
async function readStored(store: CommunityShardStore): Promise<Leftovers | Failed> {
  const got = await port<unknown>(() => store.readIndex())
  if (!got.ok) return failed('store_error')
  const raw = got.value
  const prev = usableShardIndex(raw) ? raw : null
  const active = new Set(prev ? shardEntries(prev).map((e) => e.key) : [])
  const pending = isRecord(raw) ? keyList(raw.pending) : []
  let retired = isRecord(raw) ? keyList(raw.retired) : []
  // 索引在但形状不可用（当没有来刷）：它里面还认得出的分片键也算退下来的，免得那些分片永远留在存储里
  if (!prev && isRecord(raw) && isRecord(raw.shards)) {
    const stale = Object.values(raw.shards).flatMap((e) => (isRecord(e) && text(e.key) ? [e.key] : []))
    retired = [...new Set([...retired, ...stale])]
  }
  return { prev, active, pending, retired }
}

/** 生效的是哪一版：导出根、取回的时刻、分片的次序、每个路径用哪一片、附带文件与清单元信息。没有可用的一版一律算同一种。 */
function versionOf(index: CommunityShardIndex | null): string {
  if (!index) return 'none'
  return JSON.stringify([
    index.base, index.fetched_at, index.manifest.shards.map((sh) => sh.path), Object.keys(index.shards).sort().map((p) => [p, index.shards[p]!.key]),
    EXTRA_FILES.map((n) => index.extras[n].sha256), manifestMeta(index.manifest),
  ])
}

/**
 * 清掉上次留下的键。只删**开头与重读时都列着**的：期间才记下的是别的刷新的，不碰，原样留在清单里——
 * 开头只在 `retired`、重读时进了 `pending` 的也一样：那是别的刷新正要重新用它。
 * 生效清单里的键不删；这一版要用的键（`using`）也不删——写到一半的、改回旧内容的，原地重写就是同样的内容。
 */
async function cleanLeftovers(
  store: CommunityShardStore, start: Leftovers, again: Leftovers, using: ReadonlySet<string>, progress: ShardProgress,
): Promise<Leftovers> {
  const known = new Set([...start.pending, ...start.retired])
  const gone = new Set<string>(again.active)
  for (const key of new Set([...again.pending, ...again.retired])) {
    const claimed = again.pending.includes(key) && !start.pending.includes(key)
    if (!known.has(key) || claimed || again.active.has(key) || using.has(key)) continue
    if ((await port(() => store.deleteShard(key))).ok) { progress.cleaned++; gone.add(key) } else progress.cleanup_failed++
  }
  const pending = again.pending.filter((k) => !gone.has(k))
  return { ...again, pending, retired: again.retired.filter((k) => !gone.has(k) && !pending.includes(k)) }
}

/** ② 清单：路径只接受相对路径；清单读不回、各片作品数之和对不上 counts.works ⇒ 不往下走 */
async function readShardPlan(load: ReturnType<typeof makeLoader>, issues: EvidenceCommunityExportIssue[]): Promise<ShardPlan | Failed> {
  const mres = await load('manifest.json')
  if (!mres || mres.status !== 200) return failed('unreachable', 'manifest.json')
  const mjson = parseJson(mres.text)
  if (!mjson.ok) return failed('bad_json', 'manifest.json')
  const rawShards = isRecord(mjson.value) && Array.isArray(mjson.value.shards) ? mjson.value.shards : null
  if (!rawShards) return failed('bad_export', 'manifest.json')
  const plan: Array<{ path: string; sha256: string; works: number }> = []
  const paths = new Set<string>()
  let expected = 0
  for (const sh of rawShards) {
    const path = isRecord(sh) && text(sh.path) ? sh.path : ''
    if (!SAFE_PATH.test(path) || path.split('/').includes('..')) return failed('bad_path', path || null)
    if (paths.has(path)) return failed('bad_export', path) // 同一个路径列了两次
    paths.add(path)
    const works = isRecord(sh) && typeof sh.works === 'number' ? sh.works : 0
    plan.push({ path, sha256: isRecord(sh) && text(sh.sha256) ? sh.sha256.toLowerCase() : '', works })
    expected += works
  }
  const manifest = readManifest(mjson.value, issues)
  if (!manifest) return failed('bad_export', 'manifest.json')
  if (expected !== manifest.counts.works) return failed('incomplete', 'manifest.json')
  return { plan, paths, manifest }
}

/** ③ 逐片：同路径、同哈希 ⇒ 复用（不下载）；否则下载、核哈希、逐行解析、验形、核作品数；这次下载的各片之间不许有同一篇 */
async function gatherShards(
  plan: ShardPlan['plan'], reusable: CommunityShardIndex | null, load: ReturnType<typeof makeLoader>, sha256: CommunityShardRefreshOptions['sha256'],
  progress: ShardProgress,
): Promise<Gathered | Failed> {
  const issues = progress.issues
  const entries = new Map<string, CommunityShardEntry>()
  const fresh: Array<{ path: string; key: string; works: EvidenceCommunityWork[] }> = []
  const seen = new Set<string>()
  for (const [si, sh] of plan.entries()) {
    const key = shardKey(sh.path, sh.sha256)
    const old = reusable ? own(reusable.shards, sh.path) : undefined
    if (old && old.key === key && old.sha256 === sh.sha256) {
      if (old.works !== sh.works) return failed('incomplete', sh.path)
      entries.set(sh.path, old)
      progress.shards.reused++
      continue
    }
    const res = await load(sh.path)
    if (!res || res.status !== 200) return failed('unreachable', sh.path)
    if (String(await sha256(res.text)).toLowerCase() !== sh.sha256) return failed('hash_mismatch', sh.path)
    const rows = parseJsonLines(res.text)
    if (!rows) return failed('bad_json', sh.path)
    const found: EvidenceCommunityExportIssue[] = []
    const works = readWorkShards([rows], found, si)
    for (const i of found) issues.push(i)
    if (found.some((i) => i.code === 'not_an_object' || i.code === 'too_many_works')) return failed('bad_export', sh.path)
    if (works.length !== sh.works) return failed('incomplete', sh.path)
    for (const w of works) {
      const k = workKey(w)
      if (seen.has(k)) { issues.push({ code: 'duplicate_work', path: `shards[${si}]` }); return failed('incomplete', sh.path) }
      seen.add(k)
    }
    progress.shards.downloaded++
    fresh.push({ path: sh.path, key, works })
    entries.set(sh.path, { key, sha256: sh.sha256, works: works.length, tags: [...new Set(works.flatMap((w) => w.tags.map((t) => t.tag_key)))].sort() })
  }
  return { entries, fresh }
}

/** ④ 动存储：先把要写的新键记进 pending（生效清单仍是旧的），再逐片写，最后换索引。都成了回 null。 */
async function commitShards(store: CommunityShardStore, run: ShardCommit): Promise<Failed | null> {
  const { base, at, extraHashes, extraValues } = run
  const { prev, active, retired } = run.left
  const { plan, manifest } = run.planned
  const { entries, fresh } = run.gathered
  let pending = run.left.pending
  // ④ 动存储：先把要写的新键记进 pending（生效清单仍是旧的），再逐片写
  if (fresh.length > 0) {
    pending = [...new Set([...pending, ...fresh.map((f) => f.key)])]
    const holding: CommunityShardIndex = prev
      ? { ...prev, pending, retired }
      // 还没有生效的一版：占位索引只为记住 pending（清单里的分片不在生效清单里 ⇒ 读的人看到「还没有」）
      : {
        base, fetched_at: '', manifest, shards: {},
        extras: { bindings: { sha256: null, value: [] }, concepts: { sha256: null, value: [] }, frames: { sha256: null, value: [] } },
        pending, retired,
      }
    if (!(await port(() => store.writeIndex(holding))).ok) return failed('store_error')
    for (const f of fresh) {
      if (!(await port(() => store.writeShard(f.key, f.works))).ok) return failed('store_error', f.path)
    }
  }

  // ⑥ 最后换索引：生效清单换成新的；旧清单里不再被引用的键退下来，下一次刷新才删
  const shards = Object.fromEntries(plan.map((sh) => [sh.path, entries.get(sh.path)!]))
  const nowActive = new Set(plan.map((sh) => entries.get(sh.path)!.key))
  const index: CommunityShardIndex = {
    base, fetched_at: at, manifest, shards,
    extras: {
      bindings: { sha256: extraHashes.bindings, value: extraValues.bindings },
      concepts: { sha256: extraHashes.concepts, value: extraValues.concepts },
      frames: { sha256: extraHashes.frames, value: extraValues.frames },
    },
    pending: pending.filter((k) => !nowActive.has(k)),
    retired: [...new Set([...retired, ...active])].filter((k) => !nowActive.has(k)),
  }
  if (!(await port(() => store.writeIndex(index))).ok) return failed('store_error')
  return null
}

/**
 * 按标签读分片存储：`tags` 过 `normalizeTag` 去重，只读索引里列着这些标签键的分片（按清单的次序）。
 * 多片之间同一篇作品只留先读到的一条并记数（`duplicates`）。返回的只是这些分片里的作品——不保证都带所要的标签（分片的标签清单是超集）。
 * 索引指着的分片读不到（或条数与索引对不上、不成形）⇒ `missing_shard`：如实报失败，不拿残缺的数据凑数。从不抛。
 */
export async function readCommunityShards(store: CommunityShardStore, opts: { tags: readonly string[] }): Promise<CommunityShardReadResult> {
  const tags = opts && Array.isArray(opts.tags) ? opts.tags : []
  return readShardsByKeys(store, tags.map((t) => normalizeTag(t)).filter((k): k is string => k !== null))
}

/** 按已经归一好的标签键读（合并函数用它：键只归一一次，与整份快照那条路用的是同一组键） */
async function readShardsByKeys(store: CommunityShardStore, keys: readonly string[]): Promise<CommunityShardReadResult> {
  const got = await port<unknown>(() => store.readIndex())
  if (!got.ok) return { ok: false, reason: 'store_error', path: null }
  const index = got.value
  if (!usableShardIndex(index)) return { ok: false, reason: 'no_index', path: null }
  const want = new Set(keys)
  const works: EvidenceCommunityWork[] = []
  const seen = new Set<string>()
  const done = new Set<string>()
  let shardsRead = 0
  let duplicates = 0
  for (const sh of index.manifest.shards) {
    const entry = own(index.shards, sh.path)
    if (!entry || done.has(sh.path)) continue
    done.add(sh.path)
    if (!entry.tags.some((t) => want.has(t))) continue
    const r = await port<unknown>(() => store.readShard(entry.key))
    if (!r.ok) return { ok: false, reason: 'store_error', path: sh.path }
    const list = r.value
    if (!Array.isArray(list) || list.length !== entry.works || !list.every((w) => isRecord(w) && typeof w.work_id === 'string' && Array.isArray(w.tags))) {
      return { ok: false, reason: 'missing_shard', path: sh.path }
    }
    shardsRead++
    for (const w of list as EvidenceCommunityWork[]) {
      const k = workKey(w)
      if (seen.has(k)) { duplicates++; continue }
      seen.add(k)
      works.push(w)
    }
  }
  return { ok: true, index, works, shards_read: shardsRead, duplicates }
}

/** 体检时一片对不上的地方：`works` 篇数、`tags` 这一片里出现过的标签键、`shape` 不是作品数组、`key` 索引里这一片的存储键与它记的校验码（或清单里的校验码）对不上 */
export type CommunityShardMismatch = 'works' | 'tags' | 'shape' | 'key'

export interface CommunityShardCheckResult {
  /** 索引里的每一片都读到了，而且与索引记的对得上 */
  ok: boolean
  /**
   * `damaged` 有缺的或对不上的片（见 `missing` / `mismatched`）；`store_error` 端口抛了（读索引时，或读某几片时——后者列在 `unreadable`），没读成不等于缺；
   * `no_index` 没有可用的索引（还没刷新成功过、索引被删了、或读回形状不可用）；完好为 null
   */
  reason: 'damaged' | 'store_error' | 'no_index' | null
  /** 索引里生效的片数 */
  shards: number
  /** 读到了而且对得上的片数 */
  checked: number
  /** 存储里没有的片（清单里的路径，按清单的次序） */
  missing: string[]
  /** 读到了但与索引记的对不上的片，各带一处对不上的地方 */
  mismatched: Array<{ path: string; why: CommunityShardMismatch }>
  /** 读的时候端口抛了的片：不知道在不在，不算缺 */
  unreadable: string[]
}

/**
 * 分片存储体检：读一次索引，再把索引里生效的每一片各读一次（不看标签、不碰待清理的键），报缺哪些片、哪些片与索引记的对不上。
 * **只读不写**——发现了问题也不修；恢复由宿主做（删掉自己存的索引再刷新一次，见接入指南）。刷新不替它发现丢片：没变的分片刷新不去读。
 * 核的是索引记着的东西：这一片在不在、篇数、出现过的标签键、作品的形状，以及索引里的键是不是「路径@校验码」且与清单里的校验码一致。
 * **核不了内容的校验码**：校验码是对导出原文算的，存储里放的是解析后的作品——篇数与标签都没变的改动（例如只改了题名）这里看不出来。
 * 读某一片时端口抛了 ⇒ 记进 `unreadable`（没读成不等于缺），其余照常查完。从不抛。
 */
export async function checkCommunityShards(store: CommunityShardStore): Promise<CommunityShardCheckResult> {
  const result: CommunityShardCheckResult = { ok: false, reason: null, shards: 0, checked: 0, missing: [], mismatched: [], unreadable: [] }
  const got = await port<unknown>(() => store.readIndex())
  if (!got.ok) return { ...result, reason: 'store_error' }
  const index = got.value
  if (!usableShardIndex(index)) return { ...result, reason: 'no_index' }
  const done = new Set<string>()
  for (const sh of index.manifest.shards) {
    const entry = own(index.shards, sh.path)
    if (!entry || done.has(sh.path)) continue
    done.add(sh.path)
    result.shards++
    if (entry.key !== shardKey(sh.path, entry.sha256) || String(sh.sha256).toLowerCase() !== entry.sha256) {
      result.mismatched.push({ path: sh.path, why: 'key' })
      continue
    }
    const r = await port<unknown>(() => store.readShard(entry.key))
    if (!r.ok) { result.unreadable.push(sh.path); continue }
    if (r.value === null || r.value === undefined) { result.missing.push(sh.path); continue }
    const why = shardMismatch(r.value, entry)
    if (why) result.mismatched.push({ path: sh.path, why })
    else result.checked++
  }
  result.reason = result.missing.length + result.mismatched.length > 0 ? 'damaged' : result.unreadable.length > 0 ? 'store_error' : null
  result.ok = result.reason === null
  return result
}

/** 存储读回的一片与索引记的哪里对不上；都对得上回 null */
function shardMismatch(list: unknown, entry: CommunityShardEntry): CommunityShardMismatch | null {
  if (!Array.isArray(list)) return 'shape'
  if (list.length !== entry.works) return 'works'
  const tags = new Set<string>()
  for (const w of list) {
    if (!isRecord(w) || typeof w.work_id !== 'string' || !Array.isArray(w.tags)) return 'shape'
    for (const t of w.tags) {
      if (!isRecord(t) || typeof t.tag_key !== 'string') return 'shape'
      tags.add(t.tag_key)
    }
  }
  const have = [...tags].sort()
  return have.length === entry.tags.length && have.every((k, i) => k === entry.tags[i]) ? null : 'tags'
}

/**
 * `mergeCommunityRecords` 的分片存储版：结果与对整份快照调 `mergeCommunityRecords` 相同，数据只从含这些标签的分片来。
 * `community.apply` 不是 `tags_and_records` 或没有标签 ⇒ 不读存储，社区为空、外部示例原样（`ok: true`）。
 * 读不成（还没有索引、分片读不到、端口抛了）⇒ 社区为空、外部示例原样、`ok: false` 并带原因——调用方据此区分「没有」与「没读成」。从不抛。
 */
export async function mergeCommunityRecordsFromShards(
  store: CommunityShardStore, input: CommunityMergeInput,
): Promise<{ community: EvidenceRecord[]; external: EvidenceRecord[]; ok: boolean; reason: CommunityShardReadFailure | null }> {
  const external = input && Array.isArray(input.external) ? [...input.external] : []
  try {
    const plan = mergePlan(input)
    if (!plan.on) return { community: [], external, ok: true, reason: null }
    const r = await readShardsByKeys(store, plan.keys)
    if (!r.ok) return { community: [], external, ok: false, reason: r.reason }
    const x = r.index.extras
    const exp: EvidenceCommunityExport = {
      manifest: r.index.manifest, works: r.works, bindings: x.bindings.value, concepts: x.concepts.value, frames: x.frames.value,
    }
    return { ...mergeExportRecords(exp, r.index.fetched_at, plan.keys, plan.minVerification, input.external), ok: true, reason: null }
  } catch {
    // 存储读回的作品缺字段（引擎写进去的不会这样；值被别的东西改过）或参数形状不对：当没读成，不让装配图的地方崩
    return { community: [], external, ok: false, reason: 'store_error' }
  }
}

/**
 * 分片存储端口的内存参考实现（测试与示例用）。值进出都过一遍 JSON：存进去的与调用方手里的对象互不牵连，也顺带证明值能存成 JSON。
 * `keys()` 列出现存的分片键（排序），只给测试观察用——端口本身不需要「列出所有键」。
 */
export function createMemoryShardStore(): CommunityShardStore & { keys(): string[] } {
  let index: string | null = null
  const shards = new Map<string, string>()
  return {
    async readIndex() { return index === null ? null : (JSON.parse(index) as CommunityShardIndex) },
    async writeIndex(value) { index = JSON.stringify(value) },
    async readShard(key) { const t = shards.get(key); return t === undefined ? null : (JSON.parse(t) as EvidenceCommunityWork[]) },
    async writeShard(key, works) { shards.set(key, JSON.stringify(works)) },
    async deleteShard(key) { shards.delete(key) },
    keys() { return [...shards.keys()].sort() },
  }
}
