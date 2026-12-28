/**
 * 特征测试（只钉现状，不带场景标记）：效应量度量注册表 `src/effects.ts` 的直接测试——
 * 每种度量的无效应值、值域的边、分析尺度的来回，以及方向与「区间排除无效应」两条判断。
 * 以前只经过入库验形与汇总间接走到；把「同一条规则只留一处」之前先有这一份。
 */
import { EFFECT_METRICS, directionFromEffect, effectMetricsMatchContract, intervalExcludesNull, isEffectMetric, pointEstimate } from '../src/effects'
import { effectDecimals } from '../src/present'
import { buildSynthesisTable, type SynthesisContext } from '../src/synthesis'
import { EVIDENCE_EFFECT_METRICS, EVIDENCE_STUDY_DESIGNS } from '../src/types'
import type { EvidenceEffectMetric, EvidenceRecord, EvidenceStudyDesign } from '../src/types'
import { intakeArticle } from '../src/onsite'
import { EFFECT_TRAITS, effectFitsOutcomeKind, effectMinDecimals } from '../src/effect-traits'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import ts from 'typescript'

describe('特征：效应量度量注册表', () => {
  it('注册表与契约值域同源；每一项的 metric 就是它的键', () => {
    expect(effectMetricsMatchContract()).toBe(true)
    expect(Object.keys(EFFECT_METRICS)).toEqual(['smd', 'md', 'hedges_g', 'cohens_d', 'or', 'rr', 'hr', 'r', 'prevalence', 'other'])
    for (const m of EVIDENCE_EFFECT_METRICS) expect(EFFECT_METRICS[m].metric).toBe(m)
  })

  it('无效应值：差值类与相关系数是 0，比值类是 1，患病率与 other 没有', () => {
    expect(Object.fromEntries(EVIDENCE_EFFECT_METRICS.map((m) => [m, EFFECT_METRICS[m].nullValue]))).toEqual({
      smd: 0, md: 0, hedges_g: 0, cohens_d: 0, or: 1, rr: 1, hr: 1, r: 0, prevalence: null, other: null,
    })
  })

  it.each<[EvidenceEffectMetric, number[], number[]]>([
    ['smd', [-1e9, 0, 3.5], [NaN, Infinity, -Infinity]],
    ['md', [-5, 0], [NaN, Infinity]],
    ['hedges_g', [0.2], [NaN]],
    ['cohens_d', [-0.2], [Infinity]],
    ['or', [1e-9, 1, 50], [0, -1, NaN, Infinity]],
    ['rr', [0.5], [0, -0.5]],
    ['hr', [2], [0, -2]],
    ['r', [-1, 0, 1], [-1.0001, 1.0001, NaN]],
    ['prevalence', [0, 0.5, 1], [-0.0001, 1.0001, NaN]],
    ['other', [-1e9, 0, 1e9], [NaN, Infinity]],
  ])('值域 %s：边上的收、边外的不收', (metric, inside, outside) => {
    for (const x of inside) expect([metric, x, EFFECT_METRICS[metric].inDomain(x)]).toEqual([metric, x, true])
    for (const x of outside) expect([metric, x, EFFECT_METRICS[metric].inDomain(x)]).toEqual([metric, x, false])
  })

  it('分析尺度：差值类原样、比值类取对数、相关系数用 Fisher z、患病率用 logit；来回一趟还是原数；other 不能汇总', () => {
    const scale = (m: EvidenceEffectMetric, x: number) => EFFECT_METRICS[m].toAnalysis!(x)
    expect(scale('smd', -0.42)).toBe(-0.42)
    expect(scale('or', 1)).toBe(0)
    expect(scale('rr', 2)).toBeCloseTo(Math.LN2, 12)
    expect(scale('hr', 0.5)).toBeCloseTo(-Math.LN2, 12)
    expect(scale('r', 0.5)).toBeCloseTo(0.5493061443340549, 12) // atanh(0.5) = ln(3) / 2
    expect(scale('prevalence', 0.25)).toBeCloseTo(-Math.log(3), 12) // ln(0.25 / 0.75)
    for (const [m, x] of [['smd', -0.42], ['md', 3], ['hedges_g', 0.2], ['cohens_d', -0.2], ['or', 2.5], ['rr', 0.4], ['hr', 1.7], ['r', -0.3], ['prevalence', 0.12]] as Array<[EvidenceEffectMetric, number]>) {
      const spec = EFFECT_METRICS[m]
      expect(spec.fromAnalysis!(spec.toAnalysis!(x))).toBeCloseTo(x, 12)
    }
    expect(EFFECT_METRICS.other.toAnalysis).toBeNull()
    expect(EFFECT_METRICS.other.fromAnalysis).toBeNull()
    // 值域的边在分析尺度上是无穷：相关系数 ±1、患病率 0 与 1
    expect([scale('r', 1), scale('r', -1), scale('prevalence', 0), scale('prevalence', 1)]).toEqual([Infinity, -Infinity, -Infinity, Infinity])
  })

  it('isEffectMetric：只认契约里的写法（小写、不留空白）', () => {
    for (const m of EVIDENCE_EFFECT_METRICS) expect(isEffectMetric(m)).toBe(true)
    for (const x of ['SMD', ' smd', 'odds_ratio', '', null, undefined, 7, {}, ['smd'], 'toString', 'constructor']) expect([x, isEffectMetric(x)]).toEqual([x, false])
  })

  it('pointEstimate：有限的数才算', () => {
    expect(pointEstimate({ value: -0.3 })).toBe(-0.3)
    expect(pointEstimate({ value: 0 })).toBe(0)
    for (const value of [null, NaN, Infinity, -Infinity, '0.3' as unknown as number, undefined as unknown as number]) expect(pointEstimate({ value })).toBeNull()
    expect(pointEstimate(null)).toBeNull()
    expect(pointEstimate(undefined)).toBeNull()
  })

  it('directionFromEffect：点估计在无效应值的哪一边 × 数值大是好是坏；正好等于 ⇒ unclear；推不出来 ⇒ null', () => {
    const dir = (metric: EvidenceEffectMetric, value: number | null, higher_is_better: boolean | null) => directionFromEffect({ metric, value, higher_is_better })
    expect([dir('smd', 0.3, true), dir('smd', 0.3, false), dir('smd', -0.3, true), dir('smd', -0.3, false)]).toEqual(['favours', 'against', 'against', 'favours'])
    expect([dir('or', 1.5, true), dir('or', 1.5, false), dir('or', 0.5, true), dir('or', 0.5, false)]).toEqual(['favours', 'against', 'against', 'favours'])
    expect([dir('smd', 0, true), dir('or', 1, false), dir('r', 0, true)]).toEqual(['unclear', 'unclear', 'unclear'])
    // 比值类的无效应值是 1：0.9 在「小」的那一边，不是按 0 分
    expect(dir('rr', 0.9, false)).toBe('favours')
    expect([dir('smd', 0.3, null), dir('smd', null, true), dir('smd', NaN, true), dir('prevalence', 0.3, true), dir('other', 0.3, true)]).toEqual([null, null, null, null, null])
    // 度量不在注册表里（接入方自己拼的记录）⇒ null，不抛
    expect(directionFromEffect({ metric: 'zzz' as EvidenceEffectMetric, value: 0.3, higher_is_better: true })).toBeNull()
  })

  it('intervalExcludesNull：两头都在无效应值的同一侧才算排除；端点正好压在无效应值上不算；缺一头或度量没有无效应值 ⇒ null', () => {
    const ex = (metric: EvidenceEffectMetric, ci_low: number | null, ci_high: number | null) => intervalExcludesNull({ metric, ci_low, ci_high })
    expect([ex('smd', 0.1, 0.5), ex('smd', -0.5, -0.1), ex('smd', -0.1, 0.5)]).toEqual([true, true, false])
    expect([ex('smd', 0, 0.5), ex('smd', -0.5, 0)]).toEqual([false, false])
    expect([ex('or', 1.1, 2), ex('or', 0.5, 0.9), ex('or', 0.9, 1.1), ex('or', 1, 2)]).toEqual([true, true, false, false])
    expect([ex('smd', null, 0.5), ex('smd', 0.1, null), ex('prevalence', 0.1, 0.2), ex('other', 1, 2)]).toEqual([null, null, null, null])
    expect(intervalExcludesNull({ metric: 'zzz' as EvidenceEffectMetric, ci_low: 1, ci_high: 2 })).toBeNull()
  })
})

/**
 * 特征测试：每种度量「一句汇总里至少印几位小数」与「可以配哪几类结局」。
 * 这两样原先分别写在视图与合成表里；下面的两张表是对着搬之前的代码写的，从公开函数量出来——搬到一处之后必须逐项相同。
 */
describe('特征：每种度量的小数位下限与适用的结局类型', () => {
  /** 搬之前视图里的写法：比值、标准化效应量、相关系数、患病率至少两位；原单位的均数差与 other 没有下限 */
  const DECIMAL_FLOOR: Record<EvidenceEffectMetric, number> = {
    smd: 2, md: 0, hedges_g: 2, cohens_d: 2, or: 2, rr: 2, hr: 2, r: 2, prevalence: 2, other: 0,
  }
  /** 搬之前合成表里的行内表，按度量倒过来写：这种度量可以配哪几类结局（rate 与三种不可汇总的类型哪种度量都不配） */
  const OUTCOME_KINDS: Record<EvidenceEffectMetric, readonly SynthesisContext['kind'][]> = {
    smd: ['continuous', 'ordinal'], md: ['continuous', 'ordinal'], hedges_g: ['continuous', 'ordinal'], cohens_d: ['continuous', 'ordinal'],
    or: ['binary', 'ordinal'], rr: ['binary'], hr: ['survival'], r: ['correlation'], prevalence: [], other: [],
  }
  const ALL_KINDS: readonly SynthesisContext['kind'][] = ['continuous', 'binary', 'ordinal', 'rate', 'survival', 'correlation', 'qualitative', 'composite', 'metadata']
  const base: EvidenceRecord = intakeArticle(
    { id: 'x', title: 'Report x', study_design: 'rct', effect: { metric: 'md', value: 2, ci_low: 1, ci_high: 3, n: 80, higher_is_better: true } },
    { retrieved_at: '2026-10-21T00:00:00Z' },
  ).record!
  const context = (kind: SynthesisContext['kind']): SynthesisContext => ({
    record_id: base.id, report_id: 'report:x', study_id: 'study:x', dependence_id: 'participants:x', outcome: 'function', population: 'adults',
    comparison: 'A-v-B', timepoint: '12-weeks', unit: 'scale-points', analysis: 'unadjusted', kind, locator: 'Table 2, row 1', reviewed: true, independence_verified: true,
  })
  const withMetric = (metric: string): EvidenceRecord => ({ ...base, effect: { ...base.effect!, metric: metric as EvidenceEffectMetric } })
  const issuesFor = (record: EvidenceRecord, kind: SynthesisContext['kind']) => buildSynthesisTable([record], [context(kind)]).rows[0].issues

  it('内部性质表：每种度量的小数位下限与适用结局，与搬之前视图、合成表里的值逐项相同；键的次序与契约相同', () => {
    expect(Object.keys(EFFECT_TRAITS)).toEqual([...EVIDENCE_EFFECT_METRICS])
    expect(Object.fromEntries(EVIDENCE_EFFECT_METRICS.map((m) => [m, EFFECT_TRAITS[m].minDecimals]))).toEqual(DECIMAL_FLOOR)
    expect(Object.fromEntries(EVIDENCE_EFFECT_METRICS.map((m) => [m, [...EFFECT_TRAITS[m].outcomeKinds].sort()]))).toEqual(
      Object.fromEntries(EVIDENCE_EFFECT_METRICS.map((m) => [m, [...OUTCOME_KINDS[m]].sort()])))
    for (const m of EVIDENCE_EFFECT_METRICS) {
      expect([m, effectMinDecimals(m)]).toEqual([m, DECIMAL_FLOOR[m]])
      for (const kind of ALL_KINDS) expect([m, kind, effectFitsOutcomeKind(m, kind)]).toEqual([m, kind, OUTCOME_KINDS[m].includes(kind)])
    }
  })

  it('内部性质表：不认识的度量、对象原型上的名字——没有小数位下限，哪类结局都不配，不抛', () => {
    for (const metric of ['zzz', 'SMD', '', 'constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      expect([metric, effectMinDecimals(metric)]).toEqual([metric, 0])
      for (const kind of [...ALL_KINDS, 'zzz', 'constructor']) expect([metric, kind, effectFitsOutcomeKind(metric, kind)]).toEqual([metric, kind, false])
    }
  })

  it.each(EVIDENCE_EFFECT_METRICS.map((m) => [m] as const))('小数位下限 %s：区间很宽时就印到下限，区间很窄时最多 4 位', (metric) => {
    expect(effectDecimals(metric, 0, 1000)).toBe(DECIMAL_FLOOR[metric])
    expect(effectDecimals(metric, -50, 50)).toBe(DECIMAL_FLOOR[metric])
    expect(effectDecimals(metric, 0.1, 0.1000001)).toBe(4)
    // 区间不是有限正宽度：一律 2 位
    expect(effectDecimals(metric, 1, 1)).toBe(2)
    expect(effectDecimals(metric, NaN, 1)).toBe(2)
  })

  it('小数位下限：不认识的度量（接入方自己拼的记录）按没有下限算，不抛', () => {
    for (const metric of ['zzz', 'constructor', 'toString', '__proto__']) expect([metric, effectDecimals(metric as EvidenceEffectMetric, 0, 1000)]).toEqual([metric, 0])
  })

  it.each(EVIDENCE_EFFECT_METRICS.map((m) => [m] as const))('适用结局 %s：只有表里的结局类型不报 unsupported_kind_metric', (metric) => {
    const accepted = ALL_KINDS.filter((kind) => !issuesFor(withMetric(metric), kind).includes('unsupported_kind_metric'))
    expect(accepted).toEqual(ALL_KINDS.filter((kind) => OUTCOME_KINDS[metric].includes(kind)))
  })

  // @spec SMV-SYNTH-009
  it.each(['zzz', 'constructor', 'toString', '__proto__', ''])('适用结局：不认识的度量 %j（接入方自己拼的记录）⇒ 标成不支持，不抛', (metric) => {
    expect(issuesFor(withMetric(metric), 'continuous')).toEqual(['unsupported_kind_metric'])
  })

  it('适用结局：没有效应量的行不判这一条', () => {
    expect(issuesFor({ ...base, effect: null }, 'continuous')).toEqual(['missing_effect'])
  })

  it('可合成的研究设计：五种对照或观察性设计；其余设计与没有设计都报 unsupported_design', () => {
    const accepted = EVIDENCE_STUDY_DESIGNS.filter((design) => !issuesFor({ ...base, study_type: design }, 'continuous').includes('unsupported_design'))
    expect(accepted).toEqual<EvidenceStudyDesign[]>(['rct', 'non_randomised_controlled', 'cohort', 'case_control', 'cross_sectional'])
    expect(issuesFor({ ...base, study_type: null }, 'continuous')).toContain('unsupported_design')
  })
})

/**
 * 场景要的是「类型检查失败」，所以真的编一遍：拿仓里的 `src/effect-traits.ts`，把它引的契约文件在内存里换成多了一种度量的版本
 * （磁盘上的文件不动），用 `src/` 自己的编译选项查类型。
 */
// @spec SMV-READABILITY-010
describe('契约加了一种效应量却没填内部性质：类型检查失败', () => {
  const repo = resolve(__dirname, '..')
  const traitsFile = join(repo, 'src', 'effect-traits.ts')
  const contractFile = join(repo, 'src', 'types.ts')
  const contract = readFileSync(contractFile, 'utf8')
  const config = ts.parseJsonConfigFileContent(ts.readConfigFile(join(repo, 'tsconfig.src.json'), ts.sys.readFile).config, ts.sys, repo)
  /** 用给定的契约正文查 `effect-traits.ts` 的类型，回这个文件里的报错文字 */
  const diagnose = (contractText: string): string[] => {
    const host = ts.createCompilerHost(config.options)
    const read = host.readFile.bind(host)
    const same = (file: string) => resolve(file) === contractFile
    host.readFile = (file) => (same(file) ? contractText : read(file))
    const getSourceFile = host.getSourceFile.bind(host)
    host.getSourceFile = (file, languageVersion, ...rest) =>
      (same(file) ? ts.createSourceFile(file, contractText, languageVersion, true) : getSourceFile(file, languageVersion, ...rest))
    const program = ts.createProgram({ rootNames: [traitsFile], options: config.options, host })
    return ts.getPreEmitDiagnostics(program)
      .filter((d) => d.file && resolve(d.file.fileName) === traitsFile)
      .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))
  }
  const UNION = "  | 'r' | 'prevalence' | 'other'\n"
  const LIST = "  'smd', 'md', 'hedges_g', 'cohens_d', 'or', 'rr', 'hr', 'r', 'prevalence', 'other',\n"

  it('对照：契约原样时，内部性质表没有类型错误', () => {
    expect(diagnose(contract)).toEqual([])
  })

  it('契约多了一种度量、表里没填：报错并点出少了哪一种', () => {
    // 两处都在契约里恰好出现一次，换错了地方这里先红
    expect([contract.split(UNION).length - 1, contract.split(LIST).length - 1]).toEqual([1, 1])
    const widened = contract
      .replace(UNION, UNION.replace("'other'", "'other' | 'risk_difference'"))
      .replace(LIST, LIST.replace("'other',", "'other', 'risk_difference',"))
    const errors = diagnose(widened)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain("Property 'risk_difference' is missing")
  })

  it('视图与合成表只查这张表：两处都引它，自己不再写度量的名单', () => {
    for (const file of ['present/view.ts', 'present/community.ts', 'synthesis.ts']) {
      const text = readFileSync(join(repo, 'src', file), 'utf8')
      expect([file, /from '\.{1,2}\/effect-traits'/.test(text)]).toEqual([file, true])
      // 度量的名字只该出现在契约、公开注册表与内部性质表里
      expect([file, EVIDENCE_EFFECT_METRICS.filter((m) => m.length > 2 && m !== 'other' && text.includes(`'${m}'`))]).toEqual([file, []])
    }
  })
})
