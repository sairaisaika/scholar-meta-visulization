/**
 * 宿主分片存储（0.6.3）：
 *   refreshCommunityShards —— ① 首次全量，索引可原样存成 JSON；② 没变 ⇒ unchanged、零下载、零写入；③ 改一篇 ⇒ 只下载那一片，
 *     旧键进 retired、再下一次刷新才删（清理在新的一版全部验过之后）；④ 删一片 / 加一片；⑤ 只换附带文件或清单元信息 ⇒ updated、不下载分片；
 *     ⑥ 任何一步不成（哈希不符 / 坏 JSON / 作品数不符 / counts 不符 / 路径不安全 / 附带文件 500 …）⇒ failed，读到的仍是上一版完整数据；
 *     ⑦ 写分片中途端口抛错 ⇒ store_error，读到的仍是上一版，下次刷新重写并成功；⑧ 内容改回旧哈希（A→B→A）不丢数据；
 *     ⑨ 清理不删生效键，删不掉不致命；⑩ 同次下载的跨片重复 ⇒ incomplete；⑪ 宿主函数抛错 ⇒ host_error；⑫ 残缺索引当没有。
 *   readCommunityShards —— ⑬ 按标签只读相关分片；读不到如实报；与没变的分片重复时去重并记数。
 *   checkCommunityShards —— ⑲ 缺一片 ⇒ 写明是哪一片（刷新照旧报没变 / 已更新，不替它发现）；⑳ 与索引对不上（篇数 / 标签 / 形状 / 键）⇒ 写明哪一片、哪里对不上；
 *     ㉑ 只读不写，每片恰好读一次；㉒ 一片没读成不算缺；没有索引、读索引抛错如实报；从不抛。
 *   mergeCommunityRecordsFromShards —— ⑭ 与整份快照路径逐字段相同；⑮ community.apply 关着或没有标签 ⇒ 不读存储；读不成 ⇒ ok: false。
 */
import { createHash } from 'node:crypto'
import {
  DEFAULT_COMMUNITY_POLICY, checkCommunityShards, createMemoryShardStore, mergeCommunityRecords, mergeCommunityRecordsFromShards, readCommunityShards,
  refreshCommunityExport, refreshCommunityShards,
} from '../src/community'
import type { CommunityShardIndex, CommunityShardStore } from '../src/community'
import { normalizeTag } from '../src/tags'
import type { EvidenceCommunityWork, EvidenceRecord } from '../src/types'
import { EVIDENCE_CONTRACT_VERSION } from '../src/types'
import { record } from './fixtures'

const AT = '2026-11-23T00:00:00Z'
const LATER = '2026-11-24T00:00:00Z'
const BASE = 'https://example.org/export/v1'
const sha = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex')

const decision = (workId: string, subject: string, kind: 'tag' | 'facet' | 'row', value: string | null, verification: 'single' | 'double' | null) => ({
  work_id: workId, subject, kind, state: 'accepted' as const, decided_by: 'contributor' as const, support: { contributor: { add: 2, remove: 0 } },
  quorum: { n: 2, add: 2, remove: 0, unsure: 0, challengers: 0, challenged: false, share: 1, ci_low: 0.549, ci_high: 1, z: 1.2816, threshold: 0.5, confidence: 0.8, min_independent: 2 },
  verification, re_extractions: verification === 'double' ? 1 : 0, effective_id: null, value, issues: [], last_changed: AT, reasons: [],
})
const tag = (label: string, state: 'present' | 'absent' = 'present') =>
  ({ tag_key: normalizeTag(label)!, label, state, decided_by: 'contributor' as const, support: { contributor: { add: 2, remove: 0 } }, last_changed: AT, request_id: null })
/** 一篇只有标签的作品 */
const mk = (n: number, tags: string[], title = `Work ${n}`): EvidenceCommunityWork => ({
  work_id: `doi:10.1000/w${n}`, aliases: [`openalex:W${n}`],
  card: {
    id: `openalex:W${n}`, doi: `10.1000/w${n}`, pmid: null, title, year: 2020, authors: ['A'], venue: null, publication_type: 'article', topics: [], keywords: [], mesh: [],
    abstract: null, language: 'en', cited_by_count: 5, is_open_access: false, oa_url: null, is_retracted: false,
  },
  tags: tags.map((t) => tag(t)), pending: [], facets: {}, rows: [], unsure: 0, updated_at: AT,
})
/** 一篇带研究设计与一行结果的作品 */
const withRow = (n: number, tags: string[], verification: 'single' | 'double'): EvidenceCommunityWork => {
  const w = mk(n, tags)
  return {
    ...w,
    facets: { design: { value: 'rct', decision: decision(w.work_id, 'facet:design', 'facet', 'rct', null), locators: ['Methods'] } },
    rows: [{
      row_id: 'o1',
      input: { kind: 'row', context: { row_id: 'o1', outcome: 'ADHD-RS', comparison: 'mph vs placebo', population: 'adults', timepoint: '8 weeks', unit: 'pts', analysis: 'unadjusted', kind: 'continuous', locator: 'Table 2' },
        effect: { metric: 'smd', value: -0.42, ci_low: -0.71, ci_high: -0.13, n: 212, p_value: 0.004, higher_is_better: false }, direction: null },
      decision: decision(w.work_id, 'row:o1', 'row', null, verification),
    }],
  }
}

type Shards = Record<string, EvidenceCommunityWork[]>
interface PublishOptions { contract?: string; extras?: Record<string, string>; manifestPatch?: (m: Record<string, unknown>) => void; generated_at?: string; label?: string }
/** 一份导出站点：路径 → 文本；`publish` 整份换成新的一版；记下每次被取的路径 */
function site(initial: Shards, opts: PublishOptions = {}) {
  const files = new Map<string, string>()
  const hits: string[] = []
  const publish = (shards: Shards, o: PublishOptions = {}) => {
    files.clear()
    const listed = Object.entries(shards).map(([path, list]) => {
      const body = list.map((w) => JSON.stringify(w)).join('\n') + '\n'
      files.set(path, body)
      return { path, bytes: body.length, sha256: sha(body), works: list.length }
    })
    const manifest: Record<string, unknown> = {
      contract: o.contract ?? EVIDENCE_CONTRACT_VERSION, export_version: 1, generated_at: o.generated_at ?? AT, source_commit: null, label: o.label ?? 'Community annotations',
      license: 'CC0-1.0', repository: 'https://example.org/r', policy: DEFAULT_COMMUNITY_POLICY, facet_vocab: {}, concepts_version: '1', maintainers: [], shards: listed,
      counts: { works: Object.values(shards).flat().length, assertions: 0, contributors: 0, accepted: 0, pending: 0, disputed: 0, frames: 0 },
    }
    o.manifestPatch?.(manifest)
    files.set('manifest.json', JSON.stringify(manifest))
    for (const [k, v] of Object.entries(o.extras ?? { 'bindings.json': '[]', 'concepts.json': '[]', 'frames.json': '[]' })) files.set(k, v)
  }
  publish(initial, opts)
  const s = {
    files, hits, publish,
    get: async (url: string) => {
      const path = url.slice(BASE.length + 1)
      hits.push(path)
      const body = files.get(path)
      return { status: body === undefined ? 404 : 200, async text() { return body ?? '' } }
    },
    key: (path: string) => `${path}@${sha(files.get(path)!)}`,
    shardHits: () => hits.filter((p) => p.endsWith('.jsonl')),
  }
  return s
}

/** 包一层内存存储：记下每次端口调用，可以让某一次调用抛错 */
function watched() {
  const inner = createMemoryShardStore()
  const calls: string[] = []
  const w = {
    inner, calls,
    failWhen: null as ((op: string, key: string | null) => boolean) | null,
    writes: () => calls.filter((c) => !c.startsWith('read')),
    store: null as unknown as CommunityShardStore,
  }
  const run = <T>(op: string, key: string | null, f: () => Promise<T>) => {
    calls.push(key === null ? op : `${op} ${key}`)
    if (w.failWhen?.(op, key)) throw new Error(`${op} failed`)
    return f()
  }
  w.store = {
    readIndex: async () => run('readIndex', null, () => inner.readIndex()),
    writeIndex: async (index) => run('writeIndex', null, () => inner.writeIndex(index)),
    readShard: async (key) => run('readShard', key, () => inner.readShard(key)),
    writeShard: async (key, works) => run('writeShard', key, () => inner.writeShard(key, works)),
    deleteShard: async (key) => run('deleteShard', key, () => inner.deleteShard(key)),
  }
  return w
}

const refresh = (s: ReturnType<typeof site>, store: CommunityShardStore, at = AT) =>
  refreshCommunityShards({ base: `${BASE}/`, get: s.get, sha256: sha, store, now: () => new Date(at) })
const ALL = ['ADHD', 'Insomnia', 'Sleep hygiene', 'Anxiety', 'Diet']
/** 存储里现在读得到的全部作品键（按标签全读一遍） */
const ids = async (store: CommunityShardStore) => {
  const r = await readCommunityShards(store, { tags: ALL })
  return r.ok ? r.works.map((w) => w.work_id) : r.reason
}
const id = (n: number) => `doi:10.1000/w${n}`

const A = 'works/00.jsonl'
const B = 'works/01.jsonl'
const C = 'works/02.jsonl'
/** 三片：00 是 ADHD 与睡眠卫生，01 是失眠，02 是焦虑 */
const v1 = (): Shards => ({ [A]: [withRow(1, ['ADHD', 'Sleep hygiene'], 'double'), mk(2, ['ADHD'])], [B]: [mk(3, ['Insomnia'])], [C]: [mk(4, ['Anxiety']), mk(5, ['Anxiety', 'ADHD'])] })

describe('refreshCommunityShards', () => {
  it('① 首次全量：updated，每片一个按内容寻址的键，索引存成 JSON 再读回不变', async () => {
    const s = site(v1())
    const w = watched()
    const r = await refresh(s, w.store)
    expect(r).toEqual({ status: 'updated', reason: null, path: null, issues: [], shards: { downloaded: 3, reused: 0, removed: 0 }, cleaned: 0, cleanup_failed: 0 })
    expect(w.inner.keys()).toEqual([s.key(A), s.key(B), s.key(C)])
    const index = (await w.inner.readIndex())!
    expect(index).toMatchObject({ base: BASE, fetched_at: new Date(AT).toISOString(), pending: [], retired: [] })
    expect(index.shards).toEqual({
      [A]: { key: s.key(A), sha256: sha(s.files.get(A)!), works: 2, tags: ['adhd', 'sleep hygiene'] },
      [B]: { key: s.key(B), sha256: sha(s.files.get(B)!), works: 1, tags: ['insomnia'] },
      [C]: { key: s.key(C), sha256: sha(s.files.get(C)!), works: 2, tags: ['adhd', 'anxiety'] },
    })
    expect(index.manifest.counts.works).toBe(5)
    expect(index.extras).toEqual({ bindings: { sha256: sha('[]'), value: [] }, concepts: { sha256: sha('[]'), value: [] }, frames: { sha256: sha('[]'), value: [] } })
    expect(JSON.parse(JSON.stringify(index))).toEqual(index)
    expect(await ids(w.store)).toEqual([1, 2, 3, 4, 5].map(id))
    // 顺序是语义的一部分：先记 pending，再写分片，最后才换索引
    expect(w.writes()).toEqual(['writeIndex', `writeShard ${s.key(A)}`, `writeShard ${s.key(B)}`, `writeShard ${s.key(C)}`, 'writeIndex'])
  })

  // @spec SMV-HOST-004
  it('② 再拉没变：unchanged，一片都不下载，存储一个字都不写', async () => {
    const s = site(v1())
    const w = watched()
    await refresh(s, w.store)
    const before = await w.inner.readIndex()
    s.hits.length = 0
    w.calls.length = 0
    const r = await refresh(s, w.store, LATER)
    expect(r).toMatchObject({ status: 'unchanged', reason: null, shards: { downloaded: 0, reused: 3, removed: 0 }, cleaned: 0 })
    expect(s.hits).toEqual(['manifest.json', 'bindings.json', 'concepts.json', 'frames.json'])
    expect(w.calls).toEqual(['readIndex'])
    expect(await w.inner.readIndex()).toEqual(before)
    // 只有生成时间、来源提交、计数变了：内容没变，还是 unchanged
    s.publish(v1(), { generated_at: LATER, manifestPatch: (m) => { m.source_commit = 'abc'; (m.counts as { assertions: number }).assertions = 9 } })
    expect((await refresh(s, w.store, LATER)).status).toBe('unchanged')
    expect((await w.inner.readIndex())!.fetched_at).toBe(new Date(AT).toISOString())
  })

  // @spec SMV-HOST-005
  it('③ 改一篇：只下载那一片；旧键进 retired、还读得到，再下一次刷新才删', async () => {
    const s = site(v1())
    const w = watched()
    await refresh(s, w.store)
    const oldKey = s.key(B)
    const v2 = { ...v1(), [B]: [mk(3, ['Insomnia', 'Diet'])] }
    s.publish(v2)
    s.hits.length = 0
    const r = await refresh(s, w.store, LATER)
    expect(r).toMatchObject({ status: 'updated', shards: { downloaded: 1, reused: 2, removed: 0 }, cleaned: 0 })
    expect(s.shardHits()).toEqual([B])
    const index = (await w.inner.readIndex())!
    expect(index.fetched_at).toBe(new Date(LATER).toISOString())
    expect(index.shards[B]).toEqual({ key: s.key(B), sha256: sha(s.files.get(B)!), works: 1, tags: ['diet', 'insomnia'] })
    expect(index.retired).toEqual([oldKey])
    expect(index.pending).toEqual([])
    expect(await w.inner.readShard(oldKey)).not.toBeNull() // 正在读旧版的请求还读得到
    expect(w.inner.keys()).toHaveLength(4)
    // 下一次刷新（内容没再变）：开头把退下来的键删掉，索引里的清单清空
    const next = await refresh(s, w.store, LATER)
    expect(next).toMatchObject({ status: 'unchanged', cleaned: 1, cleanup_failed: 0 })
    expect(await w.inner.readShard(oldKey)).toBeNull()
    expect(w.inner.keys()).toEqual([s.key(A), s.key(B), s.key(C)].sort())
    expect((await w.inner.readIndex())!.retired).toEqual([])
    expect(await ids(w.store)).toEqual([1, 2, 3, 4, 5].map(id))
  })

  it('④ 删一片、加一片：只下载新加的，被删的那片的键退下来', async () => {
    const s = site(v1())
    const w = watched()
    await refresh(s, w.store)
    const gone = s.key(C)
    const D = 'works/03.jsonl'
    const base = v1()
    s.publish({ [A]: base[A]!, [B]: base[B]!, [D]: [mk(6, ['Diet'])] })
    s.hits.length = 0
    const r = await refresh(s, w.store, LATER)
    expect(r).toMatchObject({ status: 'updated', shards: { downloaded: 1, reused: 2, removed: 1 } })
    expect(s.shardHits()).toEqual([D])
    const index = (await w.inner.readIndex())!
    expect(Object.keys(index.shards)).toEqual([A, B, D])
    expect(index.retired).toEqual([gone])
    expect(await ids(w.store)).toEqual([1, 2, 3, 6].map(id))
    // 只删不加：一片都不下载
    s.publish({ [A]: base[A]! })
    s.hits.length = 0
    const only = await refresh(s, w.store, LATER)
    expect(only).toMatchObject({ status: 'updated', shards: { downloaded: 0, reused: 1, removed: 2 }, cleaned: 1 })
    expect(s.shardHits()).toEqual([])
    expect(await ids(w.store)).toEqual([1, 2].map(id))
    // 全删光：空导出是一份真的空导出（不是「还没有」）
    s.publish({})
    expect(await refresh(s, w.store, LATER)).toMatchObject({ status: 'updated', shards: { downloaded: 0, reused: 0, removed: 1 } })
    expect(await readCommunityShards(w.store, { tags: ALL })).toMatchObject({ ok: true, works: [], shards_read: 0 })
  })

  it('⑤ 只换了附带文件或清单元信息：updated，分片不重下', async () => {
    const s = site(v1())
    const w = watched()
    await refresh(s, w.store)
    s.files.set('frames.json', JSON.stringify([{ key: 'k', record_ids: [] }, { broken: true }]))
    s.hits.length = 0
    const r = await refresh(s, w.store, LATER)
    expect(r).toMatchObject({ status: 'updated', shards: { downloaded: 0, reused: 3, removed: 0 } })
    expect(s.shardHits()).toEqual([])
    const index = (await w.inner.readIndex())!
    expect(index.extras.frames).toEqual({ sha256: sha(s.files.get('frames.json')!), value: [{ key: 'k', record_ids: [] }] })
    expect(index.fetched_at).toBe(new Date(LATER).toISOString())
    expect(index.retired).toEqual([])
    // 附带文件 404 当没有
    s.files.delete('frames.json')
    expect((await refresh(s, w.store, LATER)).status).toBe('updated')
    expect((await w.inner.readIndex())!.extras.frames).toEqual({ sha256: null, value: [] })
    // 来源名变了：也是内容变了
    s.publish(v1(), { label: 'Renamed', extras: { 'bindings.json': '[]', 'concepts.json': '[]' } })
    s.hits.length = 0
    expect(await refresh(s, w.store, LATER)).toMatchObject({ status: 'updated', shards: { downloaded: 0, reused: 3 } })
    expect((await w.inner.readIndex())!.manifest.label).toBe('Renamed')
  })

  // @spec SMV-HOST-003
  it('⑥ 任何一步不成 ⇒ failed，存储一个字都没写，读到的仍是上一版完整数据', async () => {
    const good = site(v1())
    const w = watched()
    await refresh(good, w.store)
    const before = await w.inner.readIndex()
    const keys = w.inner.keys()
    const changed = (): Shards => ({ ...v1(), [B]: [mk(3, ['Insomnia', 'Diet'])], [C]: [mk(4, ['Diet'])] })
    const patchShard = (i: number, f: (sh: { path: string; works: number; sha256: string }) => void) => (m: Record<string, unknown>) => f((m.shards as Array<{ path: string; works: number; sha256: string }>)[i]!)
    const cases: Array<[string, ReturnType<typeof site>, string, string | null]> = []
    const noManifest = site(changed()); noManifest.files.delete('manifest.json')
    cases.push(['清单取不到', noManifest, 'unreachable', 'manifest.json'])
    const badManifest = site(changed()); badManifest.files.set('manifest.json', '{oops')
    cases.push(['清单坏 JSON', badManifest, 'bad_json', 'manifest.json'])
    const noShard = site(changed()); noShard.files.delete(C)
    cases.push(['分片取不到', noShard, 'unreachable', C])
    const badHash = site(changed()); badHash.files.set(B, badHash.files.get(B)! + ' ')
    cases.push(['分片哈希不符', badHash, 'hash_mismatch', B])
    const badLine = site(changed(), { manifestPatch: patchShard(1, (sh) => { sh.sha256 = sha('{not json\n') }) }); badLine.files.set(B, '{not json\n')
    cases.push(['分片坏 JSON', badLine, 'bad_json', B])
    cases.push(['这一片的作品数不符', site(changed(), { manifestPatch: (m) => { patchShard(1, (sh) => { sh.works = 2 })(m); (m.counts as { works: number }).works = 5 } }), 'incomplete', B])
    cases.push(['counts.works 不符', site(changed(), { manifestPatch: (m) => { (m.counts as { works: number }).works = 7 } }), 'incomplete', 'manifest.json'])
    cases.push(['路径往上跳', site(changed(), { manifestPatch: patchShard(1, (sh) => { sh.path = '../secret.jsonl' }) }), 'bad_path', '../secret.jsonl'])
    cases.push(['绝对路径', site(changed(), { manifestPatch: patchShard(1, (sh) => { sh.path = '/etc/x' }) }), 'bad_path', '/etc/x'])
    cases.push(['带协议', site(changed(), { manifestPatch: patchShard(1, (sh) => { sh.path = 'https://evil.example/x' }) }), 'bad_path', 'https://evil.example/x'])
    cases.push(['同一个路径列了两次', site(changed(), { manifestPatch: (m) => { const l = m.shards as unknown[]; l.push(l[0]) } }), 'bad_export', A])
    cases.push(['契约主次版本不符', site(changed(), { contract: '9.9.0' }), 'bad_export', 'manifest.json'])
    cases.push(['附带文件不是数组', site(changed(), { extras: { 'bindings.json': JSON.stringify({ bindings: [] }) } }), 'bad_export', 'bindings.json'])
    cases.push(['附带文件坏 JSON', site(changed(), { extras: { 'concepts.json': '[' } }), 'bad_json', 'concepts.json'])
    const extra500 = site(changed()); const get500 = extra500.get
    extra500.get = async (u: string) => (u.endsWith('/concepts.json') ? { status: 500, async text() { return '' } } : get500(u))
    cases.push(['附带文件 500', extra500, 'unreachable', 'concepts.json'])
    const offline = site(changed()); offline.get = async () => { throw new Error('offline') }
    cases.push(['取数函数抛错', offline, 'unreachable', 'manifest.json'])
    // 哈希没变而清单说的作品数变了：这一片对不上
    cases.push(['没变的分片作品数对不上', site(v1(), { manifestPatch: (m) => { patchShard(0, (sh) => { sh.works = 3 })(m); (m.counts as { works: number }).works = 6 } }), 'incomplete', A])
    for (const [name, s, reason, path] of cases) {
      w.calls.length = 0
      const r = await refresh(s, w.store, LATER)
      expect({ name, status: r.status, reason: r.reason, path: r.path }).toEqual({ name, status: 'failed', reason, path })
      expect([name, w.writes()]).toEqual([name, []])
      expect(await w.inner.readIndex()).toEqual(before)
      expect(w.inner.keys()).toEqual(keys)
      expect(await ids(w.store)).toEqual([1, 2, 3, 4, 5].map(id))
    }
  })

  // @spec SMV-HOST-006
  it('⑦ 写分片中途端口抛错 ⇒ store_error；读到的仍是上一版；下次刷新重写并成功，不留残留', async () => {
    const s = site(v1())
    const w = watched()
    await refresh(s, w.store)
    const v2: Shards = { ...v1(), [B]: [mk(3, ['Insomnia', 'Diet'])], [C]: [mk(4, ['Diet']), mk(7, ['Diet'])] }
    const oldB = s.key(B)
    const oldC = s.key(C)
    s.publish(v2)
    let shardWrites = 0
    w.failWhen = (op) => op === 'writeShard' && ++shardWrites === 2 // 第一片写进去了，第二片抛
    const r = await refresh(s, w.store, LATER)
    expect(r).toMatchObject({ status: 'failed', reason: 'store_error', path: C, shards: { downloaded: 2, reused: 1 } })
    const stuck = (await w.inner.readIndex())!
    expect(stuck.pending).toEqual([s.key(B), s.key(C)])
    expect(stuck.shards[B]!.key).toBe(oldB) // 生效清单没动
    expect(stuck.fetched_at).toBe(new Date(AT).toISOString())
    expect(await ids(w.store)).toEqual([1, 2, 3, 4, 5].map(id))
    expect(w.inner.keys()).toContain(s.key(B)) // 写到一半留下的
    // 存储好了：写到一半的两个键正是这一版要用的，不删，原地重写
    w.failWhen = null
    w.calls.length = 0
    const again = await refresh(s, w.store, LATER)
    expect(again).toMatchObject({ status: 'updated', reason: null, cleaned: 0, cleanup_failed: 0, shards: { downloaded: 2, reused: 1, removed: 0 } })
    expect(w.calls).toEqual(['readIndex', 'readIndex', 'writeIndex', `writeShard ${s.key(B)}`, `writeShard ${s.key(C)}`, 'writeIndex'])
    const done = (await w.inner.readIndex())!
    expect(done.pending).toEqual([])
    expect(done.retired.sort()).toEqual([oldB, oldC].sort())
    expect(await ids(w.store)).toEqual([1, 2, 3, 4, 7].map(id))
    await refresh(s, w.store, LATER)
    expect(w.inner.keys()).toEqual([s.key(A), s.key(B), s.key(C)].sort())
  })

  it('⑦b 首次刷新写到一半：读的人看到「还没有」而不是「空的」；最后换索引时抛错、读索引抛错也一样不动上一版', async () => {
    const s = site(v1())
    const w = watched()
    w.failWhen = (op, key) => op === 'writeShard' && key === s.key(B)
    expect(await refresh(s, w.store)).toMatchObject({ status: 'failed', reason: 'store_error', path: B })
    expect(await readCommunityShards(w.store, { tags: ALL })).toEqual({ ok: false, reason: 'no_index', path: null })
    expect(w.inner.keys()).toEqual([s.key(A)])
    w.failWhen = null
    expect(await refresh(s, w.store)).toMatchObject({ status: 'updated', cleaned: 0, shards: { downloaded: 3 } })
    expect(await ids(w.store)).toEqual([1, 2, 3, 4, 5].map(id))
    expect((await w.inner.readIndex())!.pending).toEqual([])

    // 最后换索引那一下抛错：上一版原样；新写的键记在 pending 里，下次原地重写
    s.publish({ ...v1(), [B]: [mk(3, ['Diet'])] })
    let indexWrites = 0
    w.failWhen = (op) => op === 'writeIndex' && ++indexWrites === 2
    expect(await refresh(s, w.store, LATER)).toMatchObject({ status: 'failed', reason: 'store_error', path: null })
    expect(await ids(w.store)).toEqual([1, 2, 3, 4, 5].map(id))
    expect((await w.inner.readIndex())!.pending).toEqual([s.key(B)])
    // 读索引抛错：什么都不做
    w.failWhen = (op) => op === 'readIndex'
    w.calls.length = 0
    const hitsBeforeReadFailure = [...s.hits]
    expect(await refresh(s, w.store, LATER)).toMatchObject({ status: 'failed', reason: 'store_error' })
    expect(w.calls).toEqual(['readIndex'])
    expect(s.hits).toEqual(hitsBeforeReadFailure) // 没去拉任何文件
    w.failWhen = null
    expect(await refresh(s, w.store, LATER)).toMatchObject({ status: 'updated', cleaned: 0 })
    expect(await ids(w.store)).toEqual([1, 2, 3, 4, 5].map(id))
  })

  // @spec SMV-HOST-025
  it('⑧ 内容改回旧哈希（A→B→A）不丢数据', async () => {
    const s = site(v1())
    const w = watched()
    await refresh(s, w.store)
    const keyA = s.key(B)
    s.publish({ ...v1(), [B]: [mk(3, ['Diet'])] })
    await refresh(s, w.store, LATER)
    const keyB = s.key(B)
    expect((await w.inner.readIndex())!.retired).toEqual([keyA])
    s.publish(v1())
    expect(s.key(B)).toBe(keyA)
    s.hits.length = 0
    w.calls.length = 0
    const r = await refresh(s, w.store, LATER)
    // 旧键还在 retired 里，而这一版正要用它：不删，重新下载、原地重写一遍
    expect(r).toMatchObject({ status: 'updated', cleaned: 0, shards: { downloaded: 1, reused: 2 } })
    expect(w.calls.filter((c) => c.startsWith('deleteShard'))).toEqual([])
    expect(w.calls).toContain(`writeShard ${keyA}`)
    expect(s.shardHits()).toEqual([B])
    const index = (await w.inner.readIndex())!
    expect(index.shards[B]!.key).toBe(keyA)
    expect(index.retired).toEqual([keyB])
    expect(await ids(w.store)).toEqual([1, 2, 3, 4, 5].map(id))
    expect((await readCommunityShards(w.store, { tags: ['Insomnia'] }))).toMatchObject({ ok: true, shards_read: 1 })
    await refresh(s, w.store, LATER)
    expect(w.inner.keys()).toEqual([s.key(A), s.key(B), s.key(C)].sort())
    expect(await ids(w.store)).toEqual([1, 2, 3, 4, 5].map(id))
  })

  it('⑨ 清理不删生效键；删不掉不致命，留到下次', async () => {
    const s = site(v1())
    const w = watched()
    await refresh(s, w.store)
    // 待清理清单里混进了生效的键（比如上次删不掉又被重新启用）：不删
    const index = (await w.inner.readIndex())!
    await w.inner.writeShard('works/09.jsonl@dead', [])
    await w.inner.writeIndex({ ...index, pending: [s.key(A), 'works/09.jsonl@dead'], retired: [s.key(C), 'works/08.jsonl@gone'] })
    w.calls.length = 0
    const r = await refresh(s, w.store, LATER)
    expect(r).toMatchObject({ status: 'unchanged', cleaned: 2, cleanup_failed: 0 })
    expect(w.calls.filter((c) => c.startsWith('deleteShard'))).toEqual(['deleteShard works/09.jsonl@dead', 'deleteShard works/08.jsonl@gone'])
    expect(w.inner.keys()).toEqual([s.key(A), s.key(B), s.key(C)].sort())
    expect(await w.inner.readIndex()).toEqual(index)
    expect(await ids(w.store)).toEqual([1, 2, 3, 4, 5].map(id))

    // 删不掉：记数、键留在清单里；这次刷新照常做完
    const oldB = s.key(B)
    s.publish({ ...v1(), [B]: [mk(3, ['Diet'])] })
    await refresh(s, w.store, LATER)
    s.publish({ ...v1(), [B]: [mk(3, ['Diet', 'Anxiety'])] })
    const midB = (await w.inner.readIndex())!.shards[B]!.key
    w.failWhen = (op) => op === 'deleteShard'
    const stubborn = await refresh(s, w.store, LATER)
    expect(stubborn).toMatchObject({ status: 'updated', cleaned: 0, cleanup_failed: 1 })
    expect((await w.inner.readIndex())!.retired.sort()).toEqual([oldB, midB].sort())
    w.failWhen = null
    expect(await refresh(s, w.store, LATER)).toMatchObject({ status: 'unchanged', cleaned: 2, cleanup_failed: 0 })
    expect(w.inner.keys()).toEqual([s.key(A), s.key(B), s.key(C)].sort())
    expect((await w.inner.readIndex())!).toMatchObject({ pending: [], retired: [] })
  })

  it('⑩ 同一次下载的分片之间有同一篇 ⇒ incomplete；片内重复、整片读不出作品也是', async () => {
    const w = watched()
    const cross = site({ [A]: [mk(1, ['ADHD'])], [B]: [mk(2, ['Insomnia']), { ...mk(1, ['Insomnia']), work_id: 'doi:10.1000/W1' }] })
    const r = await refresh(cross, w.store)
    expect(r).toMatchObject({ status: 'failed', reason: 'incomplete', path: B })
    expect(r.issues).toEqual([{ code: 'duplicate_work', path: 'shards[1]' }])
    expect(w.writes()).toEqual([])
    const within = await refresh(site({ [A]: [mk(1, ['ADHD']), mk(1, ['ADHD'])] }), w.store)
    expect(within).toMatchObject({ status: 'failed', reason: 'incomplete', path: A, issues: [{ code: 'duplicate_work', path: 'shards[0][1]' }] })
    const junk = await refresh(site({ [A]: [mk(1, ['ADHD'])], [B]: [{ nope: true } as unknown as EvidenceCommunityWork] }), w.store)
    expect(junk).toMatchObject({ status: 'failed', reason: 'incomplete', path: B, issues: [{ code: 'bad_work', path: 'shards[1][0]' }] })
    expect(await readCommunityShards(w.store, { tags: ALL })).toMatchObject({ ok: false, reason: 'no_index' })
  })

  it('⑪ 宿主传进来的函数抛错 ⇒ host_error，不留写到一半的东西', async () => {
    const s = site(v1())
    const w = watched()
    await refresh(s, w.store)
    const before = await w.inner.readIndex()
    s.publish({ ...v1(), [B]: [mk(3, ['Diet'])] })
    w.calls.length = 0
    const throwsHash = await refreshCommunityShards({ base: BASE, get: s.get, sha256: () => { throw new Error('no crypto') }, store: w.store })
    expect(throwsHash).toMatchObject({ status: 'failed', reason: 'host_error', path: null })
    const throwsNow = await refreshCommunityShards({ base: BASE, get: s.get, sha256: sha, store: w.store, now: () => { throw new Error('clock') } })
    expect(throwsNow).toMatchObject({ status: 'failed', reason: 'host_error', shards: { downloaded: 1, reused: 2 } })
    expect(w.writes()).toEqual([])
    expect(await w.inner.readIndex()).toEqual(before)
    expect(await ids(w.store)).toEqual([1, 2, 3, 4, 5].map(id))
    // 哈希函数是异步的也行
    expect(await refreshCommunityShards({ base: BASE, get: s.get, sha256: async (t) => sha(t).toUpperCase(), store: w.store, now: () => new Date(LATER) })).toMatchObject({ status: 'updated' })
  })

  it('特征：宿主用类实例当选项、哈希方法里用到 this，导出没有附带文件 ⇒ 分片的哈希照样按方法调，刷新成功', async () => {
    const s = site(v1(), { extras: {} })
    class Host {
      base = BASE
      get = s.get
      store = createMemoryShardStore()
      algorithm = 'sha256'
      async sha256(t: string) { return createHash(this.algorithm).update(t, 'utf8').digest('hex') }
    }
    const host = new Host()
    expect(await refreshCommunityShards(host)).toMatchObject({ status: 'updated', shards: { downloaded: 3, reused: 0 } })
    expect(await ids(host.store)).toEqual([1, 2, 3, 4, 5].map(id))
  })

  it('⑫ 索引读回形状残缺：当没有，整份重拉；换了导出根也整份重拉', async () => {
    const s = site(v1())
    const w = watched()
    await refresh(s, w.store)
    const good = (await w.inner.readIndex())!
    for (const broken of [{ ...good, shards: undefined }, { ...good, manifest: null }, { ...good, extras: { bindings: good.extras.bindings } }, { ...good, shards: { [A]: good.shards[A] } }, 'nonsense', []]) {
      await w.inner.writeIndex(broken as unknown as CommunityShardIndex)
      expect(await readCommunityShards(w.store, { tags: ALL })).toEqual({ ok: false, reason: 'no_index', path: null })
      s.hits.length = 0
      expect(await refresh(s, w.store, LATER)).toMatchObject({ status: 'updated', shards: { downloaded: 3, reused: 0 } })
      expect(await ids(w.store)).toEqual([1, 2, 3, 4, 5].map(id))
    }
    // pending / retired 缺了不妨碍用（只是没有东西可清）
    await w.inner.writeIndex({ ...good, pending: undefined, retired: 'x' } as unknown as CommunityShardIndex)
    expect(await refresh(s, w.store, LATER)).toMatchObject({ status: 'unchanged', cleaned: 0 })
    expect(await ids(w.store)).toEqual([1, 2, 3, 4, 5].map(id))
    // 换了导出根：不复用，整份重下；同路径同哈希的键内容相同，原地重写，不进 retired
    const moved = await refreshCommunityShards({ base: `${BASE}/`, get: s.get, sha256: sha, store: w.store, now: () => new Date(LATER) })
    expect(moved.status).toBe('unchanged')
    const other = 'https://mirror.example.org/export/v1'
    const elsewhere = await refreshCommunityShards({ base: other, get: (u) => s.get(u.replace(other, BASE)), sha256: sha, store: w.store, now: () => new Date(LATER) })
    expect(elsewhere).toMatchObject({ status: 'updated', shards: { downloaded: 3, reused: 0, removed: 0 } })
    expect(await w.inner.readIndex()).toMatchObject({ base: other, pending: [], retired: [] })
    expect(await ids(w.store)).toEqual([1, 2, 3, 4, 5].map(id))
  })
})

describe('readCommunityShards', () => {
  it('⑬ 按标签只读相关分片（写法先归一）；返回的是这些分片里的全部作品', async () => {
    const s = site(v1())
    const w = watched()
    await refresh(s, w.store)
    w.calls.length = 0
    const r = await readCommunityShards(w.store, { tags: ['#Sleep-Hygiene', 'sleep_hygiene'] })
    expect(r).toMatchObject({ ok: true, shards_read: 1, duplicates: 0 })
    expect(w.calls).toEqual(['readIndex', `readShard ${s.key(A)}`])
    expect(r.ok && r.works.map((x) => x.work_id)).toEqual([1, 2].map(id)) // 第 2 篇没有这个标签：真正的过滤在合并函数里
    w.calls.length = 0
    const adhd = await readCommunityShards(w.store, { tags: ['ＡＤＨＤ'] })
    expect(w.calls).toEqual(['readIndex', `readShard ${s.key(A)}`, `readShard ${s.key(C)}`])
    expect(adhd.ok && adhd.works.map((x) => x.work_id)).toEqual([1, 2, 4, 5].map(id))
    w.calls.length = 0
    expect(await readCommunityShards(w.store, { tags: ['Unknown', '  '] })).toMatchObject({ ok: true, works: [], shards_read: 0 })
    expect(await readCommunityShards(w.store, { tags: [] })).toMatchObject({ ok: true, works: [], shards_read: 0 })
    expect(w.calls).toEqual(['readIndex', 'readIndex'])
  })

  it('⑬b 标签清单不分状态（是超集）：「没有」的标签也算出现过', async () => {
    const w = watched()
    const odd = mk(1, ['ADHD'])
    await refresh(site({ [A]: [{ ...odd, tags: [...odd.tags, tag('Diet', 'absent')] }] }), w.store)
    expect((await w.inner.readIndex())!.shards[A]!.tags).toEqual(['adhd', 'diet'])
    expect(await readCommunityShards(w.store, { tags: ['diet'] })).toMatchObject({ ok: true, shards_read: 1 })
  })

  it('⑬c 读不到如实报：没有索引、分片不见了、条数对不上、端口抛错', async () => {
    const s = site(v1())
    const w = watched()
    expect(await readCommunityShards(w.store, { tags: ALL })).toEqual({ ok: false, reason: 'no_index', path: null })
    await refresh(s, w.store)
    await w.inner.deleteShard(s.key(B))
    expect(await readCommunityShards(w.store, { tags: ['Insomnia'] })).toEqual({ ok: false, reason: 'missing_shard', path: B })
    expect(await readCommunityShards(w.store, { tags: ['Anxiety'] })).toMatchObject({ ok: true, shards_read: 1 }) // 别的分片照常读
    await w.inner.writeShard(s.key(B), [])
    expect(await readCommunityShards(w.store, { tags: ['Insomnia'] })).toEqual({ ok: false, reason: 'missing_shard', path: B })
    await w.inner.writeShard(s.key(B), [null as unknown as EvidenceCommunityWork])
    expect(await readCommunityShards(w.store, { tags: ['Insomnia'] })).toEqual({ ok: false, reason: 'missing_shard', path: B })
    w.failWhen = (op) => op === 'readShard'
    expect(await readCommunityShards(w.store, { tags: ['Anxiety'] })).toEqual({ ok: false, reason: 'store_error', path: C })
    w.failWhen = (op) => op === 'readIndex'
    expect(await readCommunityShards(w.store, { tags: ['Anxiety'] })).toEqual({ ok: false, reason: 'store_error', path: null })
  })

  it('⑬d 新下载的分片与没变的分片有同一篇：刷新看不到，读取时只留先读到的一条并记数', async () => {
    const s = site(v1())
    const w = watched()
    await refresh(s, w.store)
    s.publish({ ...v1(), [B]: [mk(3, ['Insomnia']), mk(2, ['Insomnia'])] }) // 第 2 篇在没变的 00 片里已经有了
    expect(await refresh(s, w.store, LATER)).toMatchObject({ status: 'updated', shards: { downloaded: 1, reused: 2 } })
    const r = await readCommunityShards(w.store, { tags: ['ADHD', 'Insomnia'] })
    expect(r).toMatchObject({ ok: true, shards_read: 3, duplicates: 1 })
    expect(r.ok && r.works.map((x) => [x.work_id, x.tags.map((t) => t.tag_key)])).toEqual([
      [id(1), ['adhd', 'sleep hygiene']], [id(2), ['adhd']], [id(3), ['insomnia']], [id(4), ['anxiety']], [id(5), ['anxiety', 'adhd']],
    ])
  })
})

describe('mergeCommunityRecordsFromShards', () => {
  const ext = (rid: string, doi: string | null): EvidenceRecord => record({
    id: rid, external_id: rid.split(':')[1]!, title: rid, doi, publication_type: 'article', cited_by_count: 5,
    provenance: { source_label: 'OpenAlex', license: 'CC0', retrieved_at: AT },
  })
  const external = [ext('openalex:W1', 'https://doi.org/10.1000/W1'), ext('openalex:W5', null), ext('openalex:W99', '10.1/other')]
  const retracted = (): EvidenceCommunityWork => { const x = mk(8, ['ADHD']); return { ...x, card: { ...x.card!, is_retracted: true } } }
  const corpus = (): Shards => ({
    [A]: [withRow(1, ['ADHD', 'Sleep hygiene'], 'double'), mk(2, ['ADHD'])],
    [B]: [mk(3, ['Insomnia']), withRow(6, ['Insomnia', 'ADHD'], 'single')],
    [C]: [mk(4, ['Anxiety']), mk(5, ['Anxiety', 'ADHD']), retracted()],
  })
  const on = { 'community.apply': 'tags_and_records' }

  // @spec SMV-HOST-007
  it('⑭ 与整份快照路径逐字段相同', async () => {
    const s = site(corpus(), { extras: { 'bindings.json': JSON.stringify([{ tag_key: 'adhd', topic_id: 'T1', topic_name: 'ADHD', kind: 'curated', bound_at: AT, bound_by: 'ed' }]), 'concepts.json': '[]' } })
    const w = watched()
    expect((await refresh(s, w.store)).status).toBe('updated')
    const snapshot = (await refreshCommunityExport({ base: BASE, get: s.get, sha256: sha, previous: null, now: () => new Date(AT) })).snapshot!
    const inputs = [
      { tags: ['ADHD'], external, settings: on },
      { tags: ['#Sleep-Hygiene'], external, settings: on },
      { tags: ['Insomnia', 'anxiety', 'ADHD'], external, settings: { ...on, 'community.minVerification': 'single' } },
      { tags: ['Insomnia'], external: [], settings: { ...on, 'unknown.key': 1 } },
      { tags: ['Nothing here'], external, settings: on },
    ]
    for (const input of inputs) {
      w.calls.length = 0
      const fromShards = await mergeCommunityRecordsFromShards(w.store, input)
      expect(fromShards).toMatchObject({ ok: true, reason: null })
      expect({ community: fromShards.community, external: fromShards.external }).toEqual(mergeCommunityRecords(snapshot, input))
    }
    // 不是空对空：真的出了记录，同一篇的外部示例去掉了，出处是来源名与索引的取数时间
    const adhd = await mergeCommunityRecordsFromShards(w.store, inputs[0]!)
    expect(adhd.community.map((x) => x.id)).toEqual([1, 2, 6, 5].map((n) => `community:${id(n)}`))
    // 同 DOI 的那条（W1）去掉了；W5 没有 DOI，但第 5 篇社区作品的别名与名片记着这个编号，也是同一篇（SMV-HOST-016）
    expect(adhd.external.map((x) => x.id)).toEqual(['openalex:W99'])
    expect(adhd.community[0]).toMatchObject({ source: 'community', study_type: 'rct', effect: { metric: 'smd', value: -0.42 }, provenance: { source_label: 'Community annotations', license: 'CC0-1.0', retrieved_at: new Date(AT).toISOString() } })
    // 只读了含这个标签的分片
    w.calls.length = 0
    await mergeCommunityRecordsFromShards(w.store, inputs[1]!)
    expect(w.calls).toEqual(['readIndex', `readShard ${s.key(A)}`])
  })

  // @spec SMV-HOST-007
  it('⑭b 增量刷新之后仍与整份快照路径相同', async () => {
    const s = site(corpus())
    const w = watched()
    await refresh(s, w.store)
    let snapshot = (await refreshCommunityExport({ base: BASE, get: s.get, sha256: sha, previous: null, now: () => new Date(AT) })).snapshot!
    s.publish({ ...corpus(), [B]: [mk(3, ['Insomnia', 'ADHD']), withRow(6, ['Insomnia'], 'double')], 'works/03.jsonl': [mk(9, ['ADHD'])] })
    expect(await refresh(s, w.store, LATER)).toMatchObject({ status: 'updated', shards: { downloaded: 2, reused: 2 } })
    snapshot = (await refreshCommunityExport({ base: BASE, get: s.get, sha256: sha, previous: snapshot, now: () => new Date(LATER) })).snapshot!
    for (const tags of [['ADHD'], ['Insomnia'], ['Anxiety', 'Sleep hygiene']]) {
      const input = { tags, external, settings: on }
      const r = await mergeCommunityRecordsFromShards(w.store, input)
      expect({ community: r.community, external: r.external }).toEqual(mergeCommunityRecords(snapshot, input))
      expect(r.community.length).toBeGreaterThan(0)
    }
  })

  // @spec SMV-HOST-008
  it('⑮ community.apply 关着或没有标签 ⇒ 不读存储；读不成 ⇒ 社区为空、外部示例原样、ok: false', async () => {
    const s = site(corpus())
    const w = watched()
    await refresh(s, w.store)
    w.calls.length = 0
    expect(await mergeCommunityRecordsFromShards(w.store, { tags: ['ADHD'], external })).toEqual({ community: [], external, ok: true, reason: null })
    expect(await mergeCommunityRecordsFromShards(w.store, { tags: ['ADHD'], external, settings: { 'community.apply': 'tags_only' } })).toEqual({ community: [], external, ok: true, reason: null })
    expect(await mergeCommunityRecordsFromShards(w.store, { tags: ['  '], external, settings: on })).toEqual({ community: [], external, ok: true, reason: null })
    expect(w.calls).toEqual([])
    await w.inner.deleteShard(s.key(B))
    expect(await mergeCommunityRecordsFromShards(w.store, { tags: ['Insomnia'], external, settings: on })).toEqual({ community: [], external, ok: false, reason: 'missing_shard' })
    w.failWhen = (op) => op === 'readShard'
    expect(await mergeCommunityRecordsFromShards(w.store, { tags: ['ADHD'], external, settings: on })).toEqual({ community: [], external, ok: false, reason: 'store_error' })
    const empty = createMemoryShardStore()
    const never = await mergeCommunityRecordsFromShards(empty, { tags: ['ADHD'], external, settings: on })
    expect(never).toEqual({ community: [], external, ok: false, reason: 'no_index' })
    expect(never.external).not.toBe(external)
  })

  it('⑯ 标签键只归一一次：两条路对同一个站内标签写法给出同一个结果（`#` 开头的写法归一不幂等）', async () => {
    // 导出里的标签键是 `#a`（把站内写法 `# #a` 归一一次得到的）；再归一一次会变成 `a`，就对不上了
    const odd = (): EvidenceCommunityWork => { const x = withRow(7, ['ADHD'], 'double'); return { ...x, tags: x.tags.map((t) => ({ ...t, tag_key: '#a' })) } }
    const s = site({ [A]: [odd()] })
    const w = watched()
    expect((await refresh(s, w.store)).status).toBe('updated')
    const whole = await refreshCommunityExport({ base: BASE, get: s.get, sha256: sha, now: () => new Date(AT) })
    const input = { tags: ['# #a'], external: [], settings: on }
    const a = mergeCommunityRecords(whole.snapshot, input)
    const b = await mergeCommunityRecordsFromShards(w.store, input)
    expect(a.community).toHaveLength(1)
    expect(b).toEqual({ ...a, ok: true, reason: null })
  })

  // @spec SMV-HOST-008
  it('⑰ 从不抛：存储读回的作品缺字段、参数形状不对 ⇒ 当没读成（ok: false），不让装配图的地方崩', async () => {
    const s = site(corpus())
    const w = watched()
    await refresh(s, w.store)
    // 有人绕过引擎改了存储里的值：作品缺 rows / facets
    await w.inner.writeShard(s.key(A), [{ work_id: id(1), tags: [{ tag_key: 'adhd', state: 'present' }] }, { work_id: id(2), tags: [null] }] as never)
    await expect(mergeCommunityRecordsFromShards(w.store, { tags: ['ADHD'], external, settings: on })).resolves.toEqual({ community: [], external, ok: false, reason: 'store_error' })
    await expect(mergeCommunityRecordsFromShards(w.store, { tags: 'ADHD', external, settings: on } as never)).resolves.toMatchObject({ community: [], ok: false })
    await expect(mergeCommunityRecordsFromShards(w.store, null as never)).resolves.toEqual({ community: [], external: [], ok: false, reason: 'store_error' })
    await expect(readCommunityShards(w.store, undefined as never)).resolves.toMatchObject({ ok: true, works: [], shards_read: 0 })
    await expect(readCommunityShards(w.store, { tags: 'x' } as never)).resolves.toMatchObject({ ok: true, works: [] })
  })
})

describe('refreshCommunityShards：索引坏了', () => {
  it('⑱ 索引在但形状不可用：当没有来刷，它里面还认得出的分片键下一次刷新被清掉，不永远留着', async () => {
    const s = site(v1())
    const w = watched()
    await refresh(s, w.store)
    const good = (await w.inner.readIndex())!
    // 清单被弄丢了（形状不可用），分片键还认得出；再放一个不在新清单里的旧键
    await w.inner.writeShard('works/zz.jsonl@old', [])
    await w.inner.writeIndex({ ...good, manifest: null as never, shards: { ...good.shards, 'works/zz.jsonl': { key: 'works/zz.jsonl@old', sha256: 'old', works: 0, tags: [] } } })
    expect((await readCommunityShards(w.store, { tags: ALL })).ok).toBe(false)
    const r = await refresh(s, w.store, LATER)
    expect(r).toMatchObject({ status: 'updated', shards: { downloaded: 3, reused: 0 } })
    expect(await ids(w.store)).toEqual([1, 2, 3, 4, 5].map(id))
    expect(w.inner.keys()).toEqual([s.key(A), s.key(B), s.key(C)]) // 旧键 works/zz.jsonl@old 已清掉；同名的三片重新写过
  })
})

describe('checkCommunityShards', () => {
  const HEALTHY = { ok: true, reason: null, shards: 3, checked: 3, missing: [], mismatched: [], unreadable: [] }

  // @spec SMV-HOST-012
  it('⑲ 缺一片：体检写明缺的是哪一片，其余照常查完；刷新照旧报没变 / 已更新，不替它发现', async () => {
    const s = site(v1())
    const w = watched()
    await refresh(s, w.store)
    expect(await checkCommunityShards(w.store)).toEqual(HEALTHY)
    await w.inner.deleteShard(s.key(B))
    expect(await checkCommunityShards(w.store)).toEqual({ ok: false, reason: 'damaged', shards: 3, checked: 2, missing: [B], mismatched: [], unreadable: [] })
    // 刷新的行为没变：没变的分片它不读，所以看不到缺片，照旧一个字不写
    w.calls.length = 0
    expect(await refresh(s, w.store, LATER)).toMatchObject({ status: 'unchanged', shards: { downloaded: 0, reused: 3, removed: 0 } })
    expect(w.calls).toEqual(['readIndex'])
    // 远端改了别的片：刷新报已更新，缺的那片照旧缺，体检照旧报得出来
    s.publish({ ...v1(), [C]: [mk(4, ['Anxiety'], 'Renamed'), mk(5, ['Anxiety', 'ADHD'])] })
    expect(await refresh(s, w.store, LATER)).toMatchObject({ status: 'updated', shards: { downloaded: 1, reused: 2, removed: 0 } })
    expect(await checkCommunityShards(w.store)).toMatchObject({ ok: false, reason: 'damaged', checked: 2, missing: [B] })
    // 缺两片：按清单的次序都报出来
    await w.inner.deleteShard(s.key(A))
    expect(await checkCommunityShards(w.store)).toMatchObject({ ok: false, reason: 'damaged', checked: 1, missing: [A, B] })
  })

  // @spec SMV-HOST-012
  it('⑲b 按文档的办法恢复：删掉索引再刷新一次 ⇒ 全量重建，体检完好；重建之前读到的是「还没有」', async () => {
    const s = site(v1())
    const inner = createMemoryShardStore()
    let dropped = false
    // 宿主「删掉自己存的索引」：端口没有这个动作，是宿主在自己的存储上做的——这里用一个开关模拟
    const store: CommunityShardStore = { ...inner, readIndex: async () => (dropped ? null : inner.readIndex()), writeIndex: async (i) => { dropped = false; await inner.writeIndex(i) } }
    await refresh(s, store)
    await inner.deleteShard(s.key(B))
    expect(await checkCommunityShards(store)).toMatchObject({ ok: false, missing: [B] })
    dropped = true
    expect(await checkCommunityShards(store)).toEqual({ ok: false, reason: 'no_index', shards: 0, checked: 0, missing: [], mismatched: [], unreadable: [] })
    expect(await readCommunityShards(store, { tags: ALL })).toEqual({ ok: false, reason: 'no_index', path: null })
    expect(await refresh(s, store, LATER)).toMatchObject({ status: 'updated', shards: { downloaded: 3, reused: 0, removed: 0 } })
    expect(await checkCommunityShards(store)).toEqual(HEALTHY)
    expect(await ids(store)).toEqual([1, 2, 3, 4, 5].map(id))
  })

  // @spec SMV-HOST-013
  it('⑳ 与索引对不上：少了一篇、标签变了、不成形、索引里的键与它记的校验码对不上 ⇒ 写明哪一片、哪里对不上', async () => {
    const s = site(v1())
    const w = watched()
    await refresh(s, w.store)
    const damaged = (mismatched: unknown[], checked = 3 - mismatched.length) => ({ ok: false, reason: 'damaged', shards: 3, checked, missing: [], mismatched, unreadable: [] })
    // 少了一篇
    await w.inner.writeShard(s.key(C), [mk(4, ['Anxiety'])])
    expect(await checkCommunityShards(w.store)).toEqual(damaged([{ path: C, why: 'works' }]))
    // 篇数对，标签不是索引记的那些（读取靠索引里的标签清单挑分片，所以这也算对不上）
    await w.inner.writeShard(s.key(C), [mk(4, ['Anxiety']), mk(5, ['Diet'])])
    expect(await checkCommunityShards(w.store)).toEqual(damaged([{ path: C, why: 'tags' }]))
    // 不是数组、里面的东西不成作品的形状
    await w.inner.writeShard(s.key(C), { works: [] } as unknown as EvidenceCommunityWork[])
    expect(await checkCommunityShards(w.store)).toEqual(damaged([{ path: C, why: 'shape' }]))
    await w.inner.writeShard(s.key(C), [mk(4, ['Anxiety']), null as unknown as EvidenceCommunityWork])
    expect(await checkCommunityShards(w.store)).toEqual(damaged([{ path: C, why: 'shape' }]))
    await w.inner.writeShard(s.key(C), [mk(4, ['Anxiety']), { ...mk(5, ['Anxiety']), tags: [{ label: 'x' }] } as unknown as EvidenceCommunityWork])
    expect(await checkCommunityShards(w.store)).toEqual(damaged([{ path: C, why: 'shape' }]))
    // 放回原样 ⇒ 完好
    await w.inner.writeShard(s.key(C), v1()[C]!)
    expect(await checkCommunityShards(w.store)).toEqual(HEALTHY)
    // 标签一样、只改了题名：体检看不出来（存的是解析后的作品，不是原文，校验码算不回去）——这是如实记下的边界
    await w.inner.writeShard(s.key(C), [mk(4, ['Anxiety'], 'Tampered'), mk(5, ['Anxiety', 'ADHD'])])
    expect(await checkCommunityShards(w.store)).toEqual(HEALTHY)
    // 索引被改过：这一片的校验码与清单里记的不同，或键不是「路径@校验码」⇒ key；两处同时坏按清单次序都报
    const index = (await w.inner.readIndex())!
    await w.inner.writeIndex({ ...index, shards: { ...index.shards, [A]: { ...index.shards[A]!, sha256: 'f'.repeat(64) }, [B]: { ...index.shards[B]!, key: `${B}@${'0'.repeat(64)}` } } })
    await w.inner.writeShard(`${B}@${'0'.repeat(64)}`, v1()[B]!)
    expect(await checkCommunityShards(w.store)).toEqual(damaged([{ path: A, why: 'key' }, { path: B, why: 'key' }]))
  })

  // @spec SMV-HOST-014
  it('㉑ 只读不写：读一次索引，索引里的每一片恰好读一次（不看标签、不读待清理的键），完好与缺片时都一样', async () => {
    const s = site(v1())
    const w = watched()
    await refresh(s, w.store)
    s.publish({ ...v1(), [C]: [mk(4, ['Anxiety'], 'Renamed'), mk(5, ['Anxiety', 'ADHD'])] })
    const old = s.key(C)
    const before = { index: JSON.stringify(await w.inner.readIndex()), keys: w.inner.keys() }
    await refresh(s, w.store, LATER) // 旧的 C 退下来，还在存储里
    const after = { index: JSON.stringify(await w.inner.readIndex()), keys: w.inner.keys() }
    expect(after.keys).toContain(old)
    expect(before.index).not.toBe(after.index)
    for (const drop of [false, true]) {
      if (drop) await w.inner.deleteShard(s.key(B))
      const keys = w.inner.keys()
      w.calls.length = 0
      const r = await checkCommunityShards(w.store)
      expect(r.ok).toBe(!drop)
      expect(w.calls).toEqual(['readIndex', `readShard ${s.key(A)}`, `readShard ${s.key(B)}`, `readShard ${s.key(C)}`])
      expect(w.writes()).toEqual([])
      expect(JSON.stringify(await w.inner.readIndex())).toBe(after.index)
      expect(w.inner.keys()).toEqual(keys)
    }
  })

  // @spec SMV-HOST-015
  it('㉒ 一片没读成不算缺：记进 unreadable，其余照常查完；没有索引、读索引抛错如实报；从不抛', async () => {
    const s = site(v1())
    const w = watched()
    expect(await checkCommunityShards(w.store)).toEqual({ ok: false, reason: 'no_index', shards: 0, checked: 0, missing: [], mismatched: [], unreadable: [] })
    await refresh(s, w.store)
    w.failWhen = (op, key) => op === 'readShard' && key === s.key(B)
    expect(await checkCommunityShards(w.store)).toEqual({ ok: false, reason: 'store_error', shards: 3, checked: 2, missing: [], mismatched: [], unreadable: [B] })
    // 既有缺的又有没读成的：算有损坏，两样分开列
    await w.inner.deleteShard(s.key(C))
    expect(await checkCommunityShards(w.store)).toEqual({ ok: false, reason: 'damaged', shards: 3, checked: 1, missing: [C], mismatched: [], unreadable: [B] })
    w.failWhen = (op) => op === 'readIndex'
    expect(await checkCommunityShards(w.store)).toEqual({ ok: false, reason: 'store_error', shards: 0, checked: 0, missing: [], mismatched: [], unreadable: [] })
    // 索引读回形状不可用（例如首次刷新写到一半留下的占位）⇒ 没有可用的索引
    w.failWhen = null
    await w.inner.writeIndex({ base: BASE } as unknown as CommunityShardIndex)
    expect(await checkCommunityShards(w.store)).toMatchObject({ ok: false, reason: 'no_index' })
    // 端口同步抛、参数不是存储：也不抛
    expect(await checkCommunityShards({ readIndex: () => { throw new Error('x') } } as unknown as CommunityShardStore)).toMatchObject({ ok: false, reason: 'store_error' })
    expect(await checkCommunityShards(null as unknown as CommunityShardStore)).toMatchObject({ ok: false, reason: 'store_error' })
  })
})

// ── 特征测试（只钉现状，不带场景标记）────────────────────────────────────────────────
// 增量刷新那个长函数里，上面的用例没走到的分支，以及各段之间谁先谁后。要把它拆成「清理 → 读清单 → 逐片 → 写存储」几段，先有这一份。
describe('特征：refreshCommunityShards 各段的先后与没走到的分支', () => {
  const patchShard = (i: number, f: (sh: Record<string, unknown>) => void) => (m: Record<string, unknown>) => f((m.shards as Array<Record<string, unknown>>)[i]!)

  it('取文件的先后：清单 → 三个附带文件 → 各分片（照清单的次序）；存储调用的先后：读索引 → 动手前重读 → 记 pending → 写分片 → 换索引', async () => {
    const s = site(v1())
    const w = watched()
    await refresh(s, w.store)
    expect(s.hits).toEqual(['manifest.json', 'bindings.json', 'concepts.json', 'frames.json', A, B, C])
    expect(w.calls).toEqual(['readIndex', 'readIndex', 'writeIndex', `writeShard ${s.key(A)}`, `writeShard ${s.key(B)}`, `writeShard ${s.key(C)}`, 'writeIndex'])
  })

  it('清单读得出 JSON 但没有分片清单 ⇒ bad_export，不取别的文件', async () => {
    for (const body of ['{}', '[]', 'null', '7', JSON.stringify({ shards: 'x' }), JSON.stringify({ shards: { 0: {} } })]) {
      const s = site(v1())
      s.files.set('manifest.json', body)
      const w = watched()
      expect([body, await refresh(s, w.store)]).toEqual([body, { status: 'failed', reason: 'bad_export', path: 'manifest.json', issues: [], shards: { downloaded: 0, reused: 0, removed: 0 }, cleaned: 0, cleanup_failed: 0 }])
      expect(s.hits).toEqual(['manifest.json'])
      expect(w.calls).toEqual(['readIndex'])
    }
  })

  it('分片条目不成形或没有路径 ⇒ bad_path（路径为 null）；路径中间往上跳也不收；都发生在取附带文件之前', async () => {
    const cases: Array<[string, (m: Record<string, unknown>) => void, string | null]> = [
      ['条目是字符串', (m) => { (m.shards as unknown[])[1] = 'works/01.jsonl' }, null],
      ['条目是 null', (m) => { (m.shards as unknown[])[1] = null }, null],
      ['没有 path', patchShard(1, (sh) => { delete sh.path }), null],
      ['path 不是字符串', patchShard(1, (sh) => { sh.path = 7 }), null],
      ['path 是空白', patchShard(1, (sh) => { sh.path = '  ' }), null],
      ['中间往上跳', patchShard(1, (sh) => { sh.path = 'works/../x.jsonl' }), 'works/../x.jsonl'],
      ['带空格', patchShard(1, (sh) => { sh.path = 'works/0 1.jsonl' }), 'works/0 1.jsonl'],
      ['带查询串', patchShard(1, (sh) => { sh.path = 'works/01.jsonl?x=1' }), 'works/01.jsonl?x=1'],
    ]
    for (const [name, patch, path] of cases) {
      const s = site(v1(), { manifestPatch: patch })
      const w = watched()
      expect({ name, r: await refresh(s, w.store) }).toMatchObject({ name, r: { status: 'failed', reason: 'bad_path', path } })
      expect([name, s.hits]).toEqual([name, ['manifest.json']])
      expect([name, w.writes()]).toEqual([name, []])
    }
  })

  it('清单里的作品数不是数 ⇒ 当 0（于是与 counts 对不上）；没写哈希 ⇒ 当空串（于是下载后哈希不符）；哈希大写 ⇒ 按小写比、键也是小写', async () => {
    const noCount = site(v1(), { manifestPatch: patchShard(1, (sh) => { sh.works = '1' }) })
    expect(await refresh(noCount, watched().store)).toMatchObject({ status: 'failed', reason: 'incomplete', path: 'manifest.json' })
    expect(noCount.hits).toEqual(['manifest.json'])
    const noHash = site(v1(), { manifestPatch: patchShard(1, (sh) => { delete sh.sha256 }) })
    const w = watched()
    expect(await refresh(noHash, w.store)).toMatchObject({ status: 'failed', reason: 'hash_mismatch', path: B, shards: { downloaded: 1 } })
    expect(noHash.shardHits()).toEqual([A, B]) // 第一片已经下载并验过，第二片不符就停，第三片不取
    expect(w.writes()).toEqual([])
    const upper = site(v1(), { manifestPatch: patchShard(1, (sh) => { sh.sha256 = String(sh.sha256).toUpperCase() }) })
    const w2 = watched()
    expect(await refresh(upper, w2.store)).toMatchObject({ status: 'updated', shards: { downloaded: 3 } })
    const index = (await w2.inner.readIndex())!
    expect(index.shards[B]).toMatchObject({ key: upper.key(B), sha256: sha(upper.files.get(B)!) })
    expect(index.manifest.shards[1]!.sha256).toBe(sha(upper.files.get(B)!).toUpperCase()) // 读回的清单里还是原样的大写
    // 再拉一次：键对得上，算没变
    expect(await refresh(upper, w2.store, LATER)).toMatchObject({ status: 'unchanged', shards: { reused: 3 } })
  })

  it('几样同时不对时报哪一样：清单里的（路径、重复、契约、counts）先于附带文件，附带文件先于分片', async () => {
    const badExtras = { 'bindings.json': '{', 'concepts.json': '[]', 'frames.json': '[]' }
    const reason = async (o: Parameters<typeof site>[1], after?: (s: ReturnType<typeof site>) => void) => {
      const s = site(v1(), o)
      after?.(s)
      const r = await refresh(s, watched().store)
      return { reason: r.reason, path: r.path, hits: s.hits }
    }
    expect(await reason({ extras: badExtras, manifestPatch: patchShard(2, (sh) => { sh.path = '/abs' }) })).toEqual({ reason: 'bad_path', path: '/abs', hits: ['manifest.json'] })
    // 路径按清单的次序查：前一条不安全就报它，后面重复的那条看不到
    expect(await reason({ manifestPatch: (m) => { const l = m.shards as Array<Record<string, unknown>>; l.push({ ...l[0]! }); l[1]!.path = '/abs' } })).toMatchObject({ reason: 'bad_path', path: '/abs' })
    expect(await reason({ contract: '9.9.0', extras: badExtras, manifestPatch: (m) => { (m.counts as { works: number }).works = 99 } })).toEqual({ reason: 'bad_export', path: 'manifest.json', hits: ['manifest.json'] })
    expect(await reason({ extras: badExtras, manifestPatch: (m) => { (m.counts as { works: number }).works = 99 } })).toEqual({ reason: 'incomplete', path: 'manifest.json', hits: ['manifest.json'] })
    expect(await reason({ extras: badExtras }, (s) => { s.files.delete(A) })).toEqual({ reason: 'bad_json', path: 'bindings.json', hits: ['manifest.json', 'bindings.json'] })
    // 附带文件按 绑定 → 概念 → frame 的次序取，第一样不成就停
    expect(await reason({ extras: { 'bindings.json': '[]', 'concepts.json': '{}', 'frames.json': '{' } })).toEqual({ reason: 'bad_export', path: 'concepts.json', hits: ['manifest.json', 'bindings.json', 'concepts.json'] })
    // 附带文件没有（404）不算错
    expect(await reason({ extras: {} })).toMatchObject({ reason: null, hits: ['manifest.json', 'bindings.json', 'concepts.json', 'frames.json', A, B, C] })
  })

  it('问题清单里的路径：分片下标是它在清单里的位置；清单 → 附带文件 → 分片的问题依次排', async () => {
    const withAbstract = { ...mk(3, ['Insomnia']), card: { ...mk(3, ['Insomnia']).card!, abstract: 'text' } }
    const s = site({ ...v1(), [B]: [withAbstract] }, { extras: { 'bindings.json': '[7]', 'concepts.json': '[7]', 'frames.json': '[]' } })
    const w = watched()
    const r = await refresh(s, w.store)
    expect(r.status).toBe('updated')
    expect(r.issues).toEqual([{ code: 'bad_binding', path: 'bindings[0]' }, { code: 'bad_concept', path: 'concepts[0]' }, { code: 'abstract_not_allowed', path: 'shards[1][0].card.abstract' }])
    // 没变的分片不重读，所以它里面的问题下一次不再报；附带文件的每次都报
    s.publish({ ...v1(), [B]: [withAbstract], [C]: [mk(4, ['Diet'])] }, { extras: { 'bindings.json': '[7]', 'concepts.json': '[]', 'frames.json': '[]' } })
    expect((await refresh(s, w.store, LATER)).issues).toEqual([{ code: 'bad_binding', path: 'bindings[0]' }])
    // 一片里有不成形的作品：报出来，而且这一片的作品数对不上 ⇒ incomplete
    const broken = site(v1())
    const body = `${JSON.stringify({ work_id: 'isbn:1' })}\n`
    broken.files.set(B, body)
    const m = JSON.parse(broken.files.get('manifest.json')!) as { shards: Array<{ sha256: string }> }
    m.shards[1]!.sha256 = sha(body)
    broken.files.set('manifest.json', JSON.stringify(m))
    expect(await refresh(broken, watched().store)).toMatchObject({ status: 'failed', reason: 'incomplete', path: B, issues: [{ code: 'bad_work', path: 'shards[1][0].work_id' }], shards: { downloaded: 1 } })
  })

  it('记 pending 的那一下抛错 ⇒ store_error，一片都没写', async () => {
    const s = site(v1())
    const w = watched()
    w.failWhen = (op) => op === 'writeIndex'
    expect(await refresh(s, w.store)).toEqual({ status: 'failed', reason: 'store_error', path: null, issues: [], shards: { downloaded: 3, reused: 0, removed: 0 }, cleaned: 0, cleanup_failed: 0 })
    expect(w.calls).toEqual(['readIndex', 'readIndex', 'writeIndex'])
    expect(w.inner.keys()).toEqual([])
    expect(await w.inner.readIndex()).toBeNull()
  })

  it('内容没变、只清理：清完把索引写回去时抛错：不致命，记一次 cleanup_failed；索引里还列着已经删掉的键，下次再删一遍', async () => {
    const s = site(v1())
    const w = watched()
    await refresh(s, w.store)
    const oldKey = s.key(B)
    s.publish({ ...v1(), [B]: [mk(3, ['Insomnia', 'Diet'])] })
    await refresh(s, w.store, LATER)
    expect((await w.inner.readIndex())!.retired).toEqual([oldKey])
    w.failWhen = (op) => op === 'writeIndex'
    w.calls.length = 0
    expect(await refresh(s, w.store, LATER)).toMatchObject({ status: 'unchanged', reason: null, cleaned: 1, cleanup_failed: 1 })
    expect(w.calls).toEqual(['readIndex', 'readIndex', `deleteShard ${oldKey}`, 'writeIndex'])
    expect(await w.inner.readShard(oldKey)).toBeNull()
    expect((await w.inner.readIndex())!.retired).toEqual([oldKey])
    w.failWhen = null
    expect(await refresh(s, w.store, LATER)).toMatchObject({ status: 'unchanged', cleaned: 1, cleanup_failed: 0 }) // 删不存在的键也数作清掉一个
    expect((await w.inner.readIndex())!.retired).toEqual([])
    expect(await ids(w.store)).toEqual([1, 2, 3, 4, 5].map(id))
  })

  it('上次写到一半的键这次没删掉，又有新的一片要写：那个键一直留在 pending 里，先后两次写索引都带着它', async () => {
    const s = site(v1())
    const w = watched()
    await refresh(s, w.store)
    const ghost = 'works/09.jsonl@dead'
    await w.inner.writeIndex({ ...(await w.inner.readIndex())!, pending: [ghost] })
    s.publish({ ...v1(), [B]: [mk(3, ['Insomnia', 'Diet'])] })
    const seen: string[][] = []
    const writeIndex = w.store.writeIndex.bind(w.store)
    w.store.writeIndex = async (index) => { seen.push([...index.pending]); return writeIndex(index) }
    w.failWhen = (op) => op === 'deleteShard'
    w.calls.length = 0
    expect(await refresh(s, w.store, LATER)).toMatchObject({ status: 'updated', cleaned: 0, cleanup_failed: 1, shards: { downloaded: 1, reused: 2, removed: 0 } })
    // 两次写索引：动手写分片之前（没删掉的，加上要写的新键）、最后换索引（新键生效了，从 pending 里出去）
    expect(seen).toEqual([[ghost, s.key(B)], [ghost]])
    expect(w.writes()).toEqual([`deleteShard ${ghost}`, 'writeIndex', `writeShard ${s.key(B)}`, 'writeIndex'])
    expect((await w.inner.readIndex())!.pending).toEqual([ghost])
  })

  it('不传时钟：用当前时间', async () => {
    const s = site(v1())
    const w = watched()
    const before = Date.now()
    expect((await refreshCommunityShards({ base: BASE, get: s.get, sha256: sha, store: w.store })).status).toBe('updated')
    const at = Date.parse((await w.inner.readIndex())!.fetched_at)
    expect(at).toBeGreaterThanOrEqual(before)
    expect(at).toBeLessThanOrEqual(Date.now())
  })
})
