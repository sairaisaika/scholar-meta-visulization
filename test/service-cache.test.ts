/**
 * 服务的缓存读写，单独测：只引入缓存那个文件，不构造服务。
 * 这里验的规则：没问成的不写回、能不能写由调用点说了算、同一个键的并发只取一次、没问成之后退避一小段时间、
 * 宿主缓存抛错只记日志。键的拼法（`sm1` 前缀与各段次序）接入方已有的缓存靠它命中，也钉在这里。
 */
import { BACKOFF_ERROR, ck, createCachedRead, RETRY_BACKOFF_SECONDS } from '../src/service-cache'
import { createMemoryCache } from '../src/ports'
import type { EvidenceCache } from '../src/ports'

/** 记下每次读写的宿主缓存；可以让读或写抛错 */
const recording = (fail: { get?: unknown; set?: unknown } = {}) => {
  const inner = createMemoryCache()
  const ops: Array<[string, string, (number | string)?]> = []
  const cache: EvidenceCache = {
    get: async (k) => {
      if ('get' in fail) { ops.push(['get', k, 'throw']); throw fail.get }
      const v = await inner.get(k)
      ops.push(['get', k, v === undefined ? 'miss' : 'hit'])
      return v
    },
    set: async (k, v, seconds) => {
      ops.push(['set', k, seconds])
      if ('set' in fail) throw fail.set
      await inner.set(k, v, seconds)
    },
  }
  return { cache, ops }
}

/** 一套缓存读写：宿主缓存、可拨的钟、记下来的日志 */
const setup = (fail: { get?: unknown; set?: unknown } = {}) => {
  const rec = recording(fail)
  let t = 1_000_000
  const log = jest.fn()
  const cached = createCachedRead({ hostCache: rec.cache, clock: () => t, log })
  return { ...rec, log, cached, advance: (seconds: number) => { t += seconds * 1000 } }
}

describe('服务缓存：键的拼法', () => {
  // @spec SMV-READABILITY-013
  it('每个键以 sm1 开头，各段照给的次序用竖线连起来，数字原样', () => {
    expect(ck('bundle', 'openalex', 'topic', 'T1')).toBe('sm1|bundle|openalex|topic|T1')
    expect(ck('sample2', 'x', 'field', '17', 25)).toBe('sm1|sample2|x|field|17|25')
    expect(ck('graph')).toBe('sm1|graph')
  })
})

describe('服务缓存：读、取、写回', () => {
  // @spec SMV-READABILITY-013
  it('没有就取，取到的按给的秒数写回；第二次命中、不再取', async () => {
    const s = setup()
    const fetcher = jest.fn(async () => ({ n: 1 }))
    expect(await s.cached('sm1|a', 60, fetcher)).toEqual({ n: 1 })
    expect(await s.cached('sm1|a', 60, fetcher)).toEqual({ n: 1 })
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(s.ops).toEqual([['get', 'sm1|a', 'miss'], ['set', 'sm1|a', 60], ['get', 'sm1|a', 'hit']])
  })

  // @spec SMV-READABILITY-013
  it('没问成（取回 null）不写回', async () => {
    const s = setup()
    expect(await s.cached('sm1|a', 60, async () => null)).toBeNull()
    expect(s.ops).toEqual([['get', 'sm1|a', 'miss']])
  })

  // @spec SMV-READABILITY-013
  it('调用点说不能写的值（比如没取全的）照常返回，但不写回', async () => {
    const s = setup()
    const v = await s.cached('sm1|a', 60, async () => ({ partial: true }), (x) => !x.partial)
    expect(v).toEqual({ partial: true })
    expect(s.ops).toEqual([['get', 'sm1|a', 'miss']])
  })

  // @spec SMV-READABILITY-013
  it('缓存里存着的 null 当没命中，照常去取', async () => {
    const s = setup()
    const host: EvidenceCache = { get: async () => null, set: async () => {} }
    const cached = createCachedRead({ hostCache: host, clock: () => 0, log: s.log })
    expect(await cached('sm1|a', 60, async () => 7)).toBe(7)
  })

  // @spec SMV-READABILITY-013
  it('同一个键同时来两次，只取一次，两边拿到同一个结果；取完之后不再合并', async () => {
    const s = setup()
    let release: (v: string) => void = () => {}
    const fetcher = jest.fn(() => new Promise<string>((resolve) => { release = resolve }))
    const a = s.cached('sm1|a', 60, fetcher, () => false)
    const b = s.cached('sm1|a', 60, fetcher, () => false)
    await new Promise((r) => setTimeout(r, 0))
    release('v')
    expect(await Promise.all([a, b])).toEqual(['v', 'v'])
    expect(fetcher).toHaveBeenCalledTimes(1)
    s.advance(RETRY_BACKOFF_SECONDS + 1)
    void s.cached('sm1|a', 60, fetcher, () => false)
    await new Promise((r) => setTimeout(r, 0))
    expect(fetcher).toHaveBeenCalledTimes(2)
    release('w')
  })

  // @spec SMV-READABILITY-013
  it('不同的键各取各的', async () => {
    const s = setup()
    const fetcher = jest.fn(async () => 1)
    await Promise.all([s.cached('sm1|a', 60, fetcher), s.cached('sm1|b', 60, fetcher)])
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
})

describe('服务缓存：没问成之后的退避', () => {
  // @spec SMV-SOURCE-022
  it('没取全的值在进程里记半分钟：其间照回同一份、不再取、不写回；过了再取', async () => {
    const s = setup()
    let n = 0
    const fetcher = jest.fn(async () => ({ partial: true, n: ++n }))
    const read = () => s.cached('sm1|a', 60, fetcher, (x) => !x.partial)
    const first = await read()
    first!.n = 99 // 调用方改了手上的那份，不影响下一次
    s.advance(RETRY_BACKOFF_SECONDS - 1)
    expect(await read()).toEqual({ partial: true, n: 1 })
    expect(fetcher).toHaveBeenCalledTimes(1)
    s.advance(2)
    expect(await read()).toEqual({ partial: true, n: 2 })
    expect(s.ops.filter((o) => o[0] === 'set')).toEqual([])
  })
  // @spec SMV-SOURCE-022
  it('其间宿主缓存里有了取全的（别的实例写的）：旧的那份作废，之后再没命中就重新取', async () => {
    const store = createMemoryCache({ now: () => 0 })
    const cached = createCachedRead({ hostCache: store, clock: () => 0, log: () => {} })
    let n = 0
    const read = () => cached('sm1|a', 60, async () => ({ partial: true, n: ++n }), (x: { partial: boolean; n: number }) => !x.partial)
    expect(await read()).toEqual({ partial: true, n: 1 })
    await store.set('sm1|a', { partial: false, n: 500 }, 60)
    expect(await read()).toEqual({ partial: false, n: 500 })
    await store.delete!('sm1|a')
    expect(await read()).toEqual({ partial: true, n: 2 })
  })
  // @spec SMV-SOURCE-022
  it('两个请求同时进来，一个读到取全的、一个没读到：没读到的那个取回的残缺不记下', async () => {
    let gets = 0
    const hostCache = { get: async () => (++gets === 2 ? { partial: false, n: 500 } : null), set: async () => {} }
    const cached = createCachedRead({ hostCache, clock: () => 0, log: () => {} })
    let n = 0
    const read = () => cached('sm1|a', 60, async () => ({ partial: true, n: ++n }), (x: { partial: boolean; n: number }) => !x.partial)
    expect(await Promise.all([read(), read()])).toEqual([{ partial: true, n: 1 }, { partial: false, n: 500 }])
    expect(await read()).toEqual({ partial: true, n: 2 })
  })
  // @spec SMV-SOURCE-022
  it('取的途中已经读到取全的：晚回来的残缺那份不再记下', async () => {
    const store = createMemoryCache({ now: () => 0 })
    const cached = createCachedRead({ hostCache: store, clock: () => 0, log: () => {} })
    let release = () => {}
    const gate = new Promise<void>((r) => { release = r })
    let n = 0
    const read = () => cached('sm1|a', 60, async () => { n++; if (n === 1) await gate; return { partial: true, n } }, (x: { partial: boolean; n: number }) => !x.partial)
    const slow = read()
    await new Promise((r) => setTimeout(r, 0))
    await store.set('sm1|a', { partial: false, n: 500 }, 60)
    expect(await read()).toEqual({ partial: false, n: 500 })
    release()
    expect(await slow).toEqual({ partial: true, n: 1 })
    await store.delete!('sm1|a')
    expect(await read()).toEqual({ partial: true, n: 2 })
    expect(await read()).toEqual({ partial: true, n: 2 }) // 之后照常记
  })

  // @spec SMV-READABILITY-013
  it('取回 null 之后的一小段时间里同一个键不再取，照回 null；过了再取', async () => {
    const s = setup()
    const fetcher = jest.fn(async () => null)
    await s.cached('sm1|a', 60, fetcher)
    s.advance(RETRY_BACKOFF_SECONDS - 1)
    expect(await s.cached('sm1|a', 60, fetcher)).toBeNull()
    expect(fetcher).toHaveBeenCalledTimes(1)
    s.advance(2)
    await s.cached('sm1|a', 60, fetcher)
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  // @spec SMV-READABILITY-013
  it('取的时候抛错：原样抛出；其间同一个键不再取，抛一条固定的错', async () => {
    const s = setup()
    const fetcher = jest.fn(async () => { throw new Error('boom') })
    await expect(s.cached('sm1|a', 60, fetcher)).rejects.toThrow('boom')
    await expect(s.cached('sm1|a', 60, fetcher)).rejects.toThrow(BACKOFF_ERROR)
    expect(BACKOFF_ERROR).toBe('external source backing off after a failure')
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(s.ops.filter((o) => o[0] === 'set')).toEqual([])
  })

  // @spec SMV-READABILITY-013
  it('调用点说这一次的 null 不算没问成（对方明说没有）：不退避，下一次照常取', async () => {
    const s = setup()
    const fetcher = jest.fn(async () => null)
    await s.cached('sm1|a', 60, fetcher, () => true, s.cache, () => false)
    await s.cached('sm1|a', 60, fetcher, () => true, s.cache, () => false)
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  // @spec SMV-READABILITY-013
  it('换成别的缓存（引擎自己的小缓存）时不退避：null 与抛错之后下一次都照常取', async () => {
    const s = setup()
    const own = createMemoryCache()
    const nothing = jest.fn(async () => null)
    await s.cached('sm1|a', 60, nothing, () => true, own)
    await s.cached('sm1|a', 60, nothing, () => true, own)
    expect(nothing).toHaveBeenCalledTimes(2)
    const boom = jest.fn(async () => { throw new Error('boom') })
    await expect(s.cached('sm1|b', 60, boom, () => true, own)).rejects.toThrow('boom')
    await expect(s.cached('sm1|b', 60, boom, () => true, own)).rejects.toThrow('boom')
    expect(s.ops).toEqual([])
  })
})

describe('服务缓存：宿主缓存出错', () => {
  // @spec SMV-READABILITY-013
  it('读抛错：记一条日志（只带键的种类），照常去取并写回', async () => {
    const s = setup({ get: new Error('kv down') })
    expect(await s.cached('sm1|bundle|x', 60, async () => 1)).toBe(1)
    expect(s.log.mock.calls).toEqual([['[evidence.service] cache get failed', { kind: 'bundle', error: 'kv down' }]])
    expect(s.ops).toEqual([['get', 'sm1|bundle|x', 'throw'], ['set', 'sm1|bundle|x', 60]])
  })

  // @spec SMV-READABILITY-013
  it('写抛错：记一条日志，取到的值照常返回；抛的不是 Error 时日志里是它转成的字符串', async () => {
    const s = setup({ set: 'quota' })
    expect(await s.cached('sm1|sample2|x', 60, async () => 1)).toBe(1)
    expect(s.log.mock.calls).toEqual([['[evidence.service] cache set failed', { kind: 'sample2', error: 'quota' }]])
  })

  // @spec SMV-READABILITY-013
  it('没有宿主缓存：不读不写，照常取，并发照样合并', async () => {
    const log = jest.fn()
    const cached = createCachedRead({ hostCache: null, clock: () => 0, log })
    let n = 0
    const fetcher = jest.fn(async () => ++n)
    expect(await Promise.all([cached('sm1|a', 60, fetcher), cached('sm1|a', 60, fetcher)])).toEqual([1, 1])
    expect(await cached('sm1|a', 60, fetcher)).toBe(2)
    expect(log).not.toHaveBeenCalled()
  })
})
