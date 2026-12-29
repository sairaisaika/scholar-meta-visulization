/**
 * 假宿主：两个刷新撞在一起、刷新中途失败时，分片存储会不会坏。全用内存端口，不起本地服务器。
 * 引擎不替宿主做互斥；这里钉的是它自己守得住的三条：没成的刷新不动存储，别人已换成新版就停手，不删有人要用的键。
 * 最后一组把「互斥仍然要有」钉成事实：重读之后才撞上的，引擎挡不住。
 */
import { createHash } from 'node:crypto'
import { DEFAULT_COMMUNITY_POLICY, checkCommunityShards, createMemoryShardStore, readCommunityShards, refreshCommunityShards } from '../src/community'
import type { CommunityShardIndex, CommunityShardStore } from '../src/community'
import type { EvidenceCommunityWork } from '../src/types'
import { EVIDENCE_CONTRACT_VERSION } from '../src/types'

const BASE = 'https://example.org/export/v1'
const sha = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex')
const work = (n: number, title: string): EvidenceCommunityWork => ({
  work_id: `doi:10.1000/w${n}`, aliases: [], card: null, pending: [], facets: {}, rows: [], unsure: 0, updated_at: title,
  tags: [{ tag_key: 'adhd', label: 'ADHD', state: 'present', decided_by: 'editor', support: {}, last_changed: title, request_id: null }],
})

/** 一版导出：每片一篇，内容由版本名定；`broken` 里的文件回 503 */
function release(versions: Record<string, string>, broken: readonly string[] = []) {
  const files = new Map<string, string>()
  const shards = Object.entries(versions).map(([path, v], i) => {
    const body = `${JSON.stringify(work(i + 1, v))}\n`
    files.set(path, body)
    return { path, bytes: body.length, sha256: sha(body), works: 1 }
  })
  files.set('manifest.json', JSON.stringify({
    contract: EVIDENCE_CONTRACT_VERSION, export_version: 1, license: 'CC0-1.0', policy: DEFAULT_COMMUNITY_POLICY, shards, counts: { works: shards.length },
  }))
  const get = async (url: string) => {
    const path = url.slice(BASE.length + 1)
    const body = files.get(path)
    return { status: broken.includes(path) ? 503 : body === undefined ? 404 : 200, async text() { return body ?? '' } }
  }
  return { get, key: (path: string) => `${path}@${sha(files.get(path)!)}` }
}
type Release = ReturnType<typeof release>

/** 一个宿主：内存存储，记下每次写与删；`before` 可以在某次端口调用之前插进别的动作 */
function host() {
  const inner = createMemoryShardStore()
  const changes: string[] = []
  const reads = { index: 0 }
  const hooks: { before?: (op: string, key: string | null) => Promise<void> | void } = {}
  const at = async (op: string, key: string | null) => { await hooks.before?.(op, key); if (!op.startsWith('read')) changes.push(key ? `${op} ${key}` : op) }
  const store: CommunityShardStore = {
    async readIndex() { reads.index++; await at('readIndex', null); return inner.readIndex() },
    async writeIndex(x) { await at('writeIndex', null); await inner.writeIndex(x) },
    async readShard(k) { await at('readShard', k); return inner.readShard(k) },
    async writeShard(k, w) { await at('writeShard', k); await inner.writeShard(k, w) },
    async deleteShard(k) { await at('deleteShard', k); await inner.deleteShard(k) },
  }
  let clock = Date.parse('2026-12-01T00:00:00Z')
  const refresh = (r: Release, port: CommunityShardStore = store) =>
    refreshCommunityShards({ base: BASE, get: r.get, sha256: sha, store: port, now: () => new Date((clock += 1000)) })
  /** 读得到的内容：每篇的版本名；读不成回原因 */
  const seen = async () => {
    const r = await readCommunityShards(inner, { tags: ['adhd'] })
    return r.ok ? r.works.map((w) => w.updated_at) : r.reason
  }
  return { inner, store, changes, reads, hooks, refresh, seen, index: async () => (await inner.readIndex()) as CommunityShardIndex }
}

const V1 = release({ 'a.jsonl': 'a1', 'b.jsonl': 'b1' })
const V2 = release({ 'a.jsonl': 'a2', 'b.jsonl': 'b1' })
const V3 = release({ 'a.jsonl': 'a3', 'b.jsonl': 'b1' })

describe('没成的刷新不动存储', () => {
  // @spec SMV-HOST-023
  it.each<[string, Release]>([
    ['清单取不到', release({ 'a.jsonl': 'a3' }, ['manifest.json'])],
    ['附带文件没问成', release({ 'a.jsonl': 'a3' }, ['frames.json'])],
    ['后一片取不到', release({ 'a.jsonl': 'a3', 'b.jsonl': 'b3' }, ['b.jsonl'])],
  ])('%s：还留着待清理的旧键，也一个不删、索引不写；下一次成了才清', async (_name, bad) => {
    const h = host()
    await h.refresh(V1)
    await h.refresh(V2)
    const before = await h.index()
    expect(before.retired).toEqual([V1.key('a.jsonl')])
    h.changes.length = 0
    expect(await h.refresh(bad)).toMatchObject({ status: 'failed', cleaned: 0, cleanup_failed: 0 })
    expect(h.changes).toEqual([])
    expect(await h.index()).toEqual(before)
    expect(await h.refresh(V2)).toMatchObject({ status: 'unchanged', cleaned: 1 })
    expect(h.inner.keys()).toEqual([V2.key('a.jsonl'), V2.key('b.jsonl')].sort())
  })

  // @spec SMV-HOST-023
  it('宿主的时钟抛错：同样一个键都不删', async () => {
    const h = host()
    await h.refresh(V1)
    await h.refresh(V2)
    h.changes.length = 0
    const r = await refreshCommunityShards({ base: BASE, get: V3.get, sha256: sha, store: h.store, now: () => { throw new Error('clock') } })
    expect(r).toMatchObject({ status: 'failed', reason: 'host_error' })
    expect(h.changes).toEqual([])
  })

  it('没变、也没有要清的：只读一次索引，什么都不写', async () => {
    const h = host()
    await h.refresh(V1)
    h.changes.length = 0
    h.reads.index = 0
    expect((await h.refresh(V1)).status).toBe('unchanged')
    expect([h.reads.index, h.changes]).toEqual([1, []])
  })
})

describe('别的刷新已经换成新版', () => {
  /** 慢的那一次读过索引、正在取清单时，别的刷新整个做完 */
  const overtaken = (h: ReturnType<typeof host>, slow: Release, others: Release[]): Release => ({
    ...slow,
    get: async (url) => { while (others.length > 0) await h.refresh(others.shift()!, h.inner); return slow.get(url) },
  })

  // @spec SMV-HOST-024
  it.each<[string, Release]>([['慢的拿的是更旧的一版', V1], ['慢的拿的是另一版', V3], ['慢的拿的就是同一版新的', V2]])('%s：停手报 superseded，读到的是新版', async (_name, slow) => {
    const h = host()
    await h.refresh(V1)
    const run = overtaken(h, slow, [V2])
    // V1 对它读到的索引来说是「没变」：没有要动的，直接回 unchanged，同样不碰新版
    const r = await h.refresh(run)
    expect([r.status, r.reason]).toEqual(slow === V1 ? ['unchanged', null] : ['failed', 'superseded'])
    expect(await h.seen()).toEqual(['a2', 'b1'])
    expect((await checkCommunityShards(h.inner)).ok).toBe(true)
  })

  // @spec SMV-HOST-024
  it('慢的那一次手里还有旧键要清：也停手，新版在用的键一个不删', async () => {
    const h = host()
    await h.refresh(V1)
    await h.refresh(V2) // 待清理：a1
    h.changes.length = 0
    // 期间别人又换回 V1：a1 重新生效
    const r = await h.refresh(overtaken(h, V2, [V1]))
    expect(r).toMatchObject({ status: 'failed', reason: 'superseded', cleaned: 0 })
    expect(h.changes).toEqual([])
    expect(await h.seen()).toEqual(['a1', 'b1'])
    expect((await checkCommunityShards(h.inner)).ok).toBe(true)
  })

  // @spec SMV-HOST-024
  it('换过去又换回同样的内容：也算换过（取回的时刻不同），停手', async () => {
    const h = host()
    await h.refresh(V1)
    expect(await h.refresh(overtaken(h, V3, [V2, V1]))).toMatchObject({ status: 'failed', reason: 'superseded' })
    expect(await h.seen()).toEqual(['a1', 'b1'])
  })

  // @spec SMV-HOST-024
  it('宿主的时钟不走、别人只改了分片的先后：也算换过，停手', async () => {
    const h = host()
    const fixed = (r: Release, store: CommunityShardStore) => refreshCommunityShards({ base: BASE, get: r.get, sha256: sha, store, now: () => new Date('2026-12-01T00:00:00Z') })
    await fixed(V1, h.store)
    const files = { a: await (await V1.get(`${BASE}/a.jsonl`)).text(), b: await (await V1.get(`${BASE}/b.jsonl`)).text() }
    const manifest = JSON.parse(await (await V1.get(`${BASE}/manifest.json`)).text()) as { shards: unknown[] }
    const swapped: Release = {
      ...V1,
      get: async (url) => (url.endsWith('/manifest.json')
        ? { status: 200, async text() { return JSON.stringify({ ...manifest, shards: [...manifest.shards].reverse() }) } }
        : url.endsWith('.jsonl') ? { status: 200, async text() { return url.endsWith('a.jsonl') ? files.a : files.b } } : { status: 404, async text() { return '' } }),
    }
    let done = false
    const slow: Release = { ...V3, get: async (url) => { if (!done) { done = true; await fixed(swapped, h.inner) } return V3.get(url) } }
    expect(await fixed(slow, h.store)).toMatchObject({ status: 'failed', reason: 'superseded' })
    expect(await h.seen()).toEqual(['b1', 'a1'])
  })

  // @spec SMV-HOST-024
  it('开头还没有索引、期间别人完成了首次刷新：停手；重读那一下存储抛错 ⇒ store_error，什么都不写', async () => {
    const h = host()
    expect(await h.refresh(overtaken(h, V1, [V2]))).toMatchObject({ status: 'failed', reason: 'superseded' })
    expect(await h.seen()).toEqual(['a2', 'b1'])
    h.reads.index = 0
    h.changes.length = 0
    h.hooks.before = (op) => { if (op === 'readIndex' && h.reads.index === 2) throw new Error('down') }
    expect(await h.refresh(V3)).toMatchObject({ status: 'failed', reason: 'store_error', path: null })
    expect(h.changes).toEqual([])
    expect(await h.seen()).toEqual(['a2', 'b1'])
  })
})

describe('清理不删有人要用的键', () => {
  // @spec SMV-HOST-025
  it('开头还在 retired 里的键，期间被别的刷新重新记进 pending 并写好了：不删，对方换上之后读得到', async () => {
    const h = host()
    await h.refresh(V1)
    await h.refresh(V2) // a1 退下来
    const a1 = V1.key('a.jsonl')
    const mine: Release = {
      ...V3,
      get: async (url) => { // 别的刷新正要换回 V1：记了 pending、写好了分片，还没换索引
        const i = await h.index()
        if (!i.pending.includes(a1)) { await h.inner.writeIndex({ ...i, pending: [a1] }); await h.inner.writeShard(a1, [work(1, 'a1')]) }
        return V3.get(url)
      },
    }
    expect(await h.refresh(mine)).toMatchObject({ status: 'updated', cleaned: 0 })
    expect(h.inner.keys()).toContain(a1)
    expect((await h.index()).pending).toContain(a1)
  })

  // @spec SMV-HOST-025
  it('期间别的刷新刚记下的 pending：不删，仍留在清单里；这一版照常换上', async () => {
    const h = host()
    await h.refresh(V1)
    await h.refresh(V2)
    const mine: Release = {
      ...V3,
      get: async (url) => {
        const i = await h.index()
        if (!i.pending.includes('x@other')) await h.inner.writeIndex({ ...i, pending: ['x@other'] })
        return V3.get(url)
      },
    }
    h.changes.length = 0
    expect(await h.refresh(mine)).toMatchObject({ status: 'updated', cleaned: 1 })
    expect(h.changes.filter((c) => c.startsWith('deleteShard'))).toEqual([`deleteShard ${V1.key('a.jsonl')}`])
    expect(await h.index()).toMatchObject({ pending: ['x@other'], retired: [V2.key('a.jsonl')] })
    expect(await h.seen()).toEqual(['a3', 'b1'])
  })

  // @spec SMV-HOST-025
  it('旧键正是这一版要用的：不删，原地重写；换索引之前的任何时刻，读到的都是完整的上一版', async () => {
    const h = host()
    await h.refresh(V1)
    await h.refresh(V2)
    const during: unknown[] = []
    h.hooks.before = async (op) => { if (!op.startsWith('read')) during.push(await h.seen()) }
    h.changes.length = 0
    expect(await h.refresh(V1)).toMatchObject({ status: 'updated', cleaned: 0 })
    expect(h.changes).toEqual(['writeIndex', `writeShard ${V1.key('a.jsonl')}`, 'writeIndex'])
    expect(during).toEqual([['a2', 'b1'], ['a2', 'b1'], ['a2', 'b1']])
    expect(await h.seen()).toEqual(['a1', 'b1'])
  })
})

describe('重读只缩小窗口，互斥仍要宿主做', () => {
  it('重读之后、最后换索引之前别人换了版：引擎看不到，会被盖掉——所以接入指南把互斥写成必须', async () => {
    const h = host()
    await h.refresh(V1)
    let once = false
    h.hooks.before = async (op) => { if (op === 'writeShard' && !once) { once = true; await h.refresh(V2, h.inner) } }
    expect((await h.refresh(V3)).status).toBe('updated')
    expect(await h.seen()).toEqual(['a3', 'b1'])
  })
})
