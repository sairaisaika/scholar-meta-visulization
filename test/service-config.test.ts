/**
 * 服务的生效配置，单独测：只引入配置那个文件，不构造服务。
 * 这里验三层谁盖谁（后台设置里给了的键 > 代码选项 > 注册表缺省值）、缓存时长怎么从两种写法合成、每次取都是现读。
 */
import { createServiceConfig } from '../src/service-config'
import { createLiveSettings, defaultSettings } from '../src/settings'
import { createMemoryOnsiteSource } from '../src/ports'
import { DEFAULT_TTL } from '../src/service-api'

const onsite = createMemoryOnsiteSource([])
const DAY = 86_400

describe('服务配置：三层优先级', () => {
  // @spec SMV-READABILITY-013
  it('什么都不给：全是注册表的缺省值，站内来源名与许可用引擎的缺省写法，缓存时长是缺省秒数', () => {
    const c = createServiceConfig({ onsite }).cfgNow()
    const d = defaultSettings()
    expect(c.settings).toEqual({ ...d, 'onsite.label': 'On-site articles', 'onsite.license': 'unspecified' })
    expect(c).toMatchObject({
      policy: 'first_hit', gate: 'onsite_tags_only', sampleSize: 25, maxDois: 200,
      onsiteMeta: { source_label: 'On-site articles', license: 'unspecified' },
      graph: { minSupport: 2, maxNodes: 60 }, ledgerApply: 'merge', reviewGate: 'off', communityApply: 'off',
    })
    expect(c.ttl).toEqual(DEFAULT_TTL)
  })

  // @spec SMV-READABILITY-013
  it('代码选项盖过缺省值', () => {
    const c = createServiceConfig({
      onsite, machineBinding: 'off', externalGate: 'any', sampleSize: 7, maxReferenceDois: 9, onsiteLabel: '站名', onsiteLicense: 'CC BY 4.0',
    }).cfgNow()
    expect(c).toMatchObject({ policy: 'off', gate: 'any', sampleSize: 7, maxDois: 9, onsiteMeta: { source_label: '站名', license: 'CC BY 4.0' } })
    expect(c.settings['binding.machinePolicy']).toBe('off')
    expect(c.settings['onsite.label']).toBe('站名')
  })

  // @spec SMV-READABILITY-013
  it('后台设置里给了的键盖过代码选项；没给的键仍用代码选项', () => {
    const c = createServiceConfig({
      onsite, machineBinding: 'off', externalGate: 'any', sampleSize: 7, onsiteLabel: '站名',
      settings: { 'binding.machinePolicy': 'first_hit', 'external.sampleSize': 11, 'onsite.label': '后台改的名' },
    }).cfgNow()
    expect(c).toMatchObject({ policy: 'first_hit', gate: 'any', sampleSize: 11, onsiteMeta: { source_label: '后台改的名' } })
  })

  // @spec SMV-READABILITY-013
  it('后台设置里不合法的值与认不出的键不算「给了」：仍用代码选项', () => {
    const c = createServiceConfig({ onsite, sampleSize: 7, settings: { 'external.sampleSize': 'many', 'no.such.key': 1 } }).cfgNow()
    expect(c.sampleSize).toBe(7)
  })

  // @spec SMV-READABILITY-013
  it('代码选项里越界的数收进范围：示例篇数 1 到 50，引用 DOI 数不小于 0', () => {
    expect(createServiceConfig({ onsite, sampleSize: 0 }).cfgNow().sampleSize).toBe(1)
    expect(createServiceConfig({ onsite, sampleSize: 999 }).cfgNow().sampleSize).toBe(50)
    expect(createServiceConfig({ onsite, maxReferenceDois: -3 }).cfgNow().maxDois).toBe(0)
  })
})

describe('服务配置：缓存时长', () => {
  // @spec SMV-READABILITY-013
  it('代码里按秒给；后台按天给，给了的那几项盖过代码；生效设置里的天数是合成之后四舍五入的，不到半天显示 1', () => {
    const viaCode = createServiceConfig({ onsite, ttl: { resolve: 111, bundle: 2 * DAY, sample: 333, onsite: 5 } }).cfgNow()
    expect(viaCode.ttl).toEqual({ ...DEFAULT_TTL, resolve: 111, bundle: 2 * DAY, sample: 333, onsite: 5 })
    expect(viaCode.settings['cache.resolveDays']).toBe(1)
    expect(viaCode.settings['cache.bundleDays']).toBe(2)
    expect(viaCode.settings['cache.countsDays']).toBe(7)

    const both = createServiceConfig({
      onsite, ttl: { resolve: 111, bundle: 222, sample: 333 }, settings: { 'cache.resolveDays': 2, 'cache.sampleDays': 3 },
    }).cfgNow()
    expect(both.ttl).toMatchObject({ resolve: 2 * DAY, bundle: 222, sample: 3 * DAY, counts: 7 * DAY, suggest: DAY, dois: 30 * DAY, onsite: 300 })
    expect(both.settings['cache.resolveDays']).toBe(2)
    expect(both.settings['cache.sampleDays']).toBe(3)
  })

  // @spec SMV-READABILITY-013
  it('后台把天数设成 0：就是 0 秒，不退回代码里的值', () => {
    const c = createServiceConfig({ onsite, ttl: { counts: 999 }, settings: { 'cache.countsDays': 0 } }).cfgNow()
    expect(c.ttl.counts).toBe(0)
  })
})

describe('服务配置：每次取都是现读', () => {
  // @spec SMV-READABILITY-013
  it('设置是一个函数：每取一次配置调它一次，改了下一次就生效；它抛错时按没给算', async () => {
    let stored: unknown = {}
    const read = jest.fn(() => {
      if (stored === 'throw') throw new Error('db down')
      return stored
    })
    const { cfg, cfgNow } = createServiceConfig({ onsite, settings: read })
    expect(read).not.toHaveBeenCalled()
    expect(cfgNow().policy).toBe('first_hit')
    stored = { 'binding.machinePolicy': 'off' }
    expect((await cfg()).policy).toBe('off')
    expect(read).toHaveBeenCalledTimes(2)
    stored = 'throw'
    expect(cfgNow().policy).toBe('first_hit')
    expect(read).toHaveBeenCalledTimes(3)
  })

  // @spec SMV-READABILITY-013
  it('现读的设置：等得起的那条路每次都等它读完；等不起的那条路拿最近一次的值', async () => {
    let stored: Record<string, unknown> = { 'external.gate': 'any' }
    const live = createLiveSettings(() => stored, { ttlMs: 0 })
    const { cfg, cfgNow } = createServiceConfig({ onsite, settings: live })
    expect(cfgNow().gate).toBe('onsite_tags_only') // 还没读过：全缺省
    expect((await cfg()).gate).toBe('any')
    stored = { 'external.gate': 'onsite_tags_only', 'onsite.reviewGate': 'reviewed_only' }
    const c = await cfg()
    expect([c.gate, c.reviewGate]).toEqual(['onsite_tags_only', 'reviewed_only'])
    expect(cfgNow().reviewGate).toBe('reviewed_only')
  })

  // @spec SMV-READABILITY-013
  it('设置是 null 或没给：两条路都只有代码选项与缺省值', async () => {
    const { cfg, cfgNow } = createServiceConfig({ onsite, settings: null, externalGate: 'any' })
    expect(cfgNow().gate).toBe('any')
    expect((await cfg()).gate).toBe('any')
  })
})
