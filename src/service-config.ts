/**
 * 服务的生效配置：后台设置（给了的键）> 代码选项 > 注册表缺省值，三层合成一份；每次请求现算。
 * 不管设置怎么存、怎么验值（settings.ts）——这里只管「谁盖谁」与缓存时长从秒、天两种写法怎么合。
 */
import type { EvidenceSettings } from './types'
import { ONSITE_DEFAULT_LABEL, ONSITE_DEFAULT_LICENSE } from './onsite'
import { defaultSettings, isLiveSettings, settingsReader } from './settings'
import type { ValidatedSettings } from './settings'
import { DEFAULT_TTL } from './service-api'
import type { EvidenceServiceOptions } from './service-api'

/** 一次请求用的配置：生效的设置全表，加上服务各处直接要用的那几样 */
export interface ServiceConfig {
  /** 生效的设置全表（缓存那四项的天数是合成之后的） */
  settings: EvidenceSettings
  policy: EvidenceSettings['binding.machinePolicy']
  gate: EvidenceSettings['external.gate']
  sampleSize: number
  maxDois: number
  /** 各类缓存的时长（秒） */
  ttl: Record<keyof typeof DEFAULT_TTL, number>
  onsiteMeta: { source_label: string; license: string }
  graph: { minSupport: number; maxNodes: number }
  ledgerApply: EvidenceSettings['ledger.apply']
  reviewGate: EvidenceSettings['onsite.reviewGate']
  communityApply: EvidenceSettings['community.apply']
}

/** 代码选项这一层：写了的才算（站内来源名与许可总有值） */
function codeDefaultsOf(opts: EvidenceServiceOptions): Partial<EvidenceSettings> {
  const codeDefaults: Partial<EvidenceSettings> = {}
  if (opts.machineBinding) codeDefaults['binding.machinePolicy'] = opts.machineBinding
  if (opts.externalGate) codeDefaults['external.gate'] = opts.externalGate
  if (opts.sampleSize !== undefined) codeDefaults['external.sampleSize'] = Math.max(1, Math.min(opts.sampleSize, 50))
  if (opts.maxReferenceDois !== undefined) codeDefaults['external.maxReferenceDois'] = Math.max(0, opts.maxReferenceDois)
  codeDefaults['onsite.label'] = opts.onsiteLabel ?? ONSITE_DEFAULT_LABEL
  codeDefaults['onsite.license'] = opts.onsiteLicense ?? ONSITE_DEFAULT_LICENSE
  return codeDefaults
}

const DAY = 86_400
/** 设置里显示的天数（整数）：不到半天的显示 1 天，不显示 0 天——0 天的意思是不缓存。实际用的时长不变。 */
const shownDays = (seconds: number) => (seconds > 0 ? Math.max(1, Math.round(seconds / DAY)) : Math.round(seconds / DAY))
/** 三层合成：`v` 是这一次读到的后台设置（没配 ⇒ null） */
function toCfg(opts: EvidenceServiceOptions, codeDefaults: Partial<EvidenceSettings>, v: ValidatedSettings | null): ServiceConfig {
  const provided = v?.provided ?? {}
  const eff: EvidenceSettings = { ...defaultSettings(), ...codeDefaults, ...provided }
  const base = { ...DEFAULT_TTL, ...(opts.ttl ?? {}) }
  const days = (k: 'cache.resolveDays' | 'cache.bundleDays' | 'cache.sampleDays' | 'cache.countsDays', fallback: number) =>
    provided[k] !== undefined ? provided[k]! * DAY : fallback
  const ttl = {
    ...base,
    resolve: days('cache.resolveDays', base.resolve),
    bundle: days('cache.bundleDays', base.bundle),
    sample: days('cache.sampleDays', base.sample),
    counts: days('cache.countsDays', base.counts),
  }
  eff['cache.resolveDays'] = shownDays(ttl.resolve)
  eff['cache.bundleDays'] = shownDays(ttl.bundle)
  eff['cache.sampleDays'] = shownDays(ttl.sample)
  eff['cache.countsDays'] = shownDays(ttl.counts)
  return {
    settings: eff,
    policy: eff['binding.machinePolicy'],
    gate: eff['external.gate'],
    sampleSize: eff['external.sampleSize'],
    maxDois: eff['external.maxReferenceDois'],
    ttl,
    onsiteMeta: { source_label: eff['onsite.label'], license: eff['onsite.license'] },
    graph: { minSupport: eff['graph.minSupport'], maxNodes: eff['graph.maxNodes'] },
    ledgerApply: eff['ledger.apply'],
    reviewGate: eff['onsite.reviewGate'],
    communityApply: eff['community.apply'],
  }
}

/**
 * 两个取配置的函数：`cfg` 给等得起的路径（现读的设置会等它读完），`cfgNow` 给必须同步的路径（拿最近一次的值）。
 * 每调一次现算一次——后台改了设置，下一次请求就生效；不要把结果存起来跨请求用。
 */
export function createServiceConfig(opts: EvidenceServiceOptions): { cfg: () => Promise<ServiceConfig>; cfgNow: () => ServiceConfig } {
  const codeDefaults = codeDefaultsOf(opts)
  const input = opts.settings ?? null
  const read = settingsReader(input)
  const cfg = async (): Promise<ServiceConfig> => toCfg(opts, codeDefaults, isLiveSettings(input) ? await input.get() : read?.() ?? null)
  const cfgNow = (): ServiceConfig => toCfg(opts, codeDefaults, read?.() ?? null)
  return { cfg, cfgNow }
}
