/**
 * 服务的方法各是一个单独的函数，只收一个写明类型的上下文：这里不经过 createEvidenceService，直接拿上下文调方法，
 * 并核对「服务上有哪些方法」与「方法文件里导出了哪些函数」是同一份名单。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as readMethods from '../src/service-read'
import * as bindingMethods from '../src/service-bindings'
import { createServiceContext, guard } from '../src/service-context'
import type { ServiceContext } from '../src/service-context'
import { createEvidenceService } from '../src/service'
import { createMemoryBindingStore, createMemoryCache, createMemoryOnsiteSource } from '../src/ports'
import { createServiceConfig } from '../src/service-config'
import { createCachedRead } from '../src/service-cache'

const NOW = new Date('2026-09-29T00:00:00Z')
const articles = [
  { id: 1, title: 'A', tags: ['ADHD', 'sleep'], year: 2024, study_design: 'rct' },
  { id: 2, title: 'B', tags: ['adhd'], year: 2023, study_design: 'cohort' },
  { id: 3, title: 'C', tags: ['Sleep'], year: 2023 },
]
const source = (file: string) => readFileSync(join(__dirname, '..', 'src', file), 'utf8')

describe('服务的方法只收上下文', () => {
  // @spec SMV-READABILITY-014
  it('直接拿上下文调一个读者用的方法，结果与从服务上调的一样', async () => {
    const opts = { onsite: createMemoryOnsiteSource(articles), now: () => NOW, log: jest.fn() }
    const direct = await readMethods.getTagCounts(createServiceContext(opts), 'ADHD')
    const viaService = await createEvidenceService(opts).getTagCounts('ADHD')
    expect(direct.ok).toBe(true)
    expect(direct).toEqual(viaService)
  })

  // @spec SMV-READABILITY-014
  it('上下文可以手写：方法要的端口、时钟、日志、配置、缓存都在这一个对象上', async () => {
    const opts = { onsite: createMemoryOnsiteSource(articles), onsiteLabel: 'Site' }
    const log = jest.fn()
    const hostCache = createMemoryCache()
    const ctx: ServiceContext = {
      opts, now: () => NOW, log, ext: null, store: createMemoryBindingStore(), hostCache,
      ...createServiceConfig(opts),
      cached: createCachedRead({ hostCache, clock: () => NOW.getTime(), log }),
      onsiteCache: createMemoryCache(), goneCache: createMemoryCache(),
    }
    expect((await readMethods.settings(ctx))['onsite.label']).toBe('Site')
    expect(await readMethods.getNodeMap(ctx, 'topic', 'T1')).toEqual({ ok: false, error: 'not_configured' })
    const queue = await bindingMethods.bindingQueue(ctx, { minArticles: 2 })
    expect(queue.ok && queue.data.map((q) => [q.tag_key, q.articles])).toEqual([['adhd', 2], ['sleep', 2]])
    expect(bindingMethods.intake(ctx, { id: 9, title: 'T', tags: ['x'] }).record?.provenance.source_label).toBe('Site')
    expect(log).not.toHaveBeenCalled()
  })

  // @spec SMV-READABILITY-014
  it('方法里抛出来的错由上下文上的日志记一条，回「这次没取到」', async () => {
    const log = jest.fn()
    const ctx = createServiceContext({ onsite: createMemoryOnsiteSource([]), log })
    expect(await guard(ctx, async () => { throw new Error('boom') })).toEqual({ ok: false, error: 'unavailable' })
    expect(await guard(ctx, async () => { throw 'plain' })).toEqual({ ok: false, error: 'unavailable' })
    expect(log.mock.calls).toEqual([
      ['[evidence.service] failed', { error: 'boom' }], ['[evidence.service] failed', { error: 'plain' }],
    ])
  })

  // @spec SMV-READABILITY-014
  it('服务上的方法名单＝两个方法文件导出的函数名单，一个不多一个不少', () => {
    const exported = [...Object.keys(readMethods), ...Object.keys(bindingMethods)].sort()
    expect(new Set(exported).size).toBe(exported.length)
    expect(Object.keys(createEvidenceService({ onsite: createMemoryOnsiteSource([]) })).sort()).toEqual(exported)
  })

  // @spec SMV-READABILITY-014
  it('两个方法文件里导出的每个函数，第一个参数都是写明类型的上下文', () => {
    for (const file of ['service-read.ts', 'service-bindings.ts']) {
      const heads = [...source(file).matchAll(/^export (?:async )?function (\w+)\(\s*([^,)]*)/gm)]
      expect(heads.length).toBeGreaterThan(0)
      for (const [, name, first] of heads) expect([name, first]).toEqual([name, 'ctx: ServiceContext'])
      // 导出的只有函数声明：没有用 const 写的方法躲过上面那一条
      expect(source(file).match(/^export (?!(?:async )?function )/gm)).toBeNull()
    }
  })

  // @spec SMV-READABILITY-014
  it('装配服务的文件里只有一个函数声明，别的都是逐名转出', () => {
    const code = source('service.ts').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')
    expect(code.match(/\bfunction\b/g)).toHaveLength(1)
    expect(code.match(/^(?:const|let|class|interface|type)\b/gm)).toBeNull()
    expect(code).toMatch(/const ctx = createServiceContext\(opts\)/)
  })
})
