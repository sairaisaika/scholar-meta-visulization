/**
 * 证据视图阶梯——钉五件：
 *   ① 阶梯顺序与契约常量同源，加视图不许只改一边；
 *   ② 手上有什么数据就选到哪一级，且说得出「为什么不是更高的那一级」；
 *   ③ 按「显著/不显著」投票计数不构成任何一级（Cochrane 12.2.2.1 判定其无效）——
 *      只有作者自报结果类型时必须落 gap_map、降级原因 no_direction；
 *   ④ 汇总菱形默认不画：度量不一致 / 缺方差 / 不足 5 条都要给出理由，不许悄悄不画；
 *   ⑤ 被引数等文献计量永不出现在效应量轴上（源码钉）；
 *   ⑥ 0.2.0：信天翁级真的要求精确 p；汇总还要求同一结局方向、同一研究设计；能汇总时连数一起算（与 scipy 对过）。
 */
import { readFileSync } from 'node:fs'
import { describeLadderGap, pickEvidenceView, assessPooling, poolEvidence, viewLadderMatchesContract, EVIDENCE_VIEWS, MIN_STUDIES_FOR_POOLING } from '../src/ladder'
import { EVIDENCE_VIEW_LADDER, NEVER_AS_EFFECT_AXIS } from '../src/types'
import { presentLadderGap } from '../src/present'
import type { EvidenceRecord } from '../src/types'
import { record } from './fixtures'

const base = (over: Partial<EvidenceRecord> = {}): EvidenceRecord => record({ year: 2024, cited_by_count: 120, ...over })
const eff = (over: Partial<NonNullable<EvidenceRecord['effect']>> = {}) => ({
  metric: 'smd' as const, value: -0.42, ci_low: -0.61, ci_high: -0.23, n: 120, higher_is_better: false, ...over,
})

describe('证据视图阶梯', () => {
  it('① 阶梯顺序与契约常量同源', () => {
    expect(viewLadderMatchesContract()).toBe(true)
    expect(EVIDENCE_VIEWS.map((v) => v.kind)).toEqual([...EVIDENCE_VIEW_LADDER])
  })

  // @spec SMV-LADDER-001
  it('② 有点估计 + CI ⇒ forest，且已是最高级（无降级原因）', () => {
    const d = pickEvidenceView([base({ effect: eff() }), base({ id: 'openalex:W2', effect: eff({ value: -0.1 }) })])
    expect(d.kind).toBe('forest')
    expect(d.usable).toBe(2)
    expect(d.downgrade_reason).toBeNull()
  })

  // @spec SMV-LADDER-002
  it('② 有点估计无 CI ⇒ estimates，降级原因 no_variance', () => {
    const d = pickEvidenceView([base({ effect: eff({ ci_low: null, ci_high: null }) })])
    expect(d.kind).toBe('estimates')
    expect(d.downgrade_reason).toBe('no_variance')
  })

  it('② 只有方向 ⇒ direction，降级原因 no_p_or_n；有点估计时先落 estimates', () => {
    expect(pickEvidenceView([base({ direction: 'favours' })]).kind).toBe('direction')
    expect(pickEvidenceView([base({ direction: 'favours' })]).downgrade_reason).toBe('no_p_or_n')
    const withN = [
      base({ direction: 'favours', effect: eff({ value: 0, ci_low: null, ci_high: null, n: 80 }) }),
      base({ id: 'openalex:W2', direction: 'against', effect: eff({ value: 0, ci_low: null, ci_high: null, n: 50 }) }),
    ]
    // 有点估计（value 有限）⇒ 先落 estimates；这正是「取最高可用」的表现
    expect(pickEvidenceView(withN).kind).toBe('estimates')
  })

  // @spec SMV-LADDER-004
  it('③ 只有作者自报的显著性 ⇒ gap_map（投票计数不构成任何一级），降级原因 no_direction', () => {
    const onsite = [
      base({ id: 'onsite:a1', source: 'onsite', self_reported_claim: 'significant', cited_by_count: null }),
      base({ id: 'onsite:a2', source: 'onsite', self_reported_claim: 'non_significant', cited_by_count: null }),
      base({ id: 'onsite:a3', source: 'onsite', self_reported_claim: 'mixed', cited_by_count: null }),
    ]
    const d = pickEvidenceView(onsite)
    expect(d.kind).toBe('gap_map')
    expect(d.downgrade_reason).toBe('no_direction')
    expect(d.total).toBe(3)
  })

  // @spec SMV-LADDER-005
  it('③ 空集也要给得出答案（不许抛，读图不该因为判据兜底整页崩）', () => {
    const d = pickEvidenceView([])
    expect(d.kind).toBe('gap_map')
    expect(d.total).toBe(0)
  })

  // @spec SMV-SYNTH-001
  it('④ 汇总菱形默认不画：度量混排 / 缺方差 / 不足 5 条各有理由', () => {
    expect(assessPooling([])).toEqual({ allowed: false, reason: 'not_applicable', studies: 0 })
    expect(assessPooling([base({ effect: eff() }), base({ id: 'x', effect: eff({ metric: 'or', value: 1.2 }) })]).reason).toBe('mixed_metrics')
    expect(assessPooling([base({ effect: eff() }), base({ id: 'x', effect: eff({ ci_low: null, ci_high: null }) })]).reason).toBe('no_variance')
    const four = Array.from({ length: 4 }, (_, i) => base({ id: `w${i}`, effect: eff() }))
    expect(assessPooling(four)).toEqual({ allowed: false, reason: 'too_few_studies', studies: 4 })
    const five = Array.from({ length: MIN_STUDIES_FOR_POOLING }, (_, i) => base({ id: `w${i}`, effect: eff() }))
    expect(assessPooling(five)).toEqual({ allowed: true, reason: 'ok', studies: 5 })
  })

  // @spec SMV-SYNTH-008
  it('⑤ 文献计量永不当效应量轴：阶梯判据里不出现被引类字段', () => {
    const src = readFileSync(`${__dirname}/../src/ladder.ts`, 'utf8')
    const judge = src.slice(src.indexOf('const hasEffect'), src.indexOf('export function viewLadderMatchesContract'))
    for (const banned of NEVER_AS_EFFECT_AXIS) {
      expect(judge).not.toMatch(new RegExp(`\\b${banned}\\b`))
    }
    expect(NEVER_AS_EFFECT_AXIS).toContain('cited_by_count')
  })

  // @spec SMV-LADDER-003
  it('⑥ 信天翁：方向 + 样本量 + **精确 p** 才够；缺 p 落 direction', () => {
    const noValue = (p: number | null, n: number) => eff({ value: null, ci_low: null, ci_high: null, n, p_value: p })
    const withP = [
      base({ direction: 'favours', effect: noValue(0.03, 80) }),
      base({ id: 'openalex:W2', direction: 'against', effect: noValue(0.4, 50) }),
    ]
    expect(pickEvidenceView(withP)).toEqual({ kind: 'albatross', usable: 2, total: 2, downgrade_reason: 'no_effect_sizes' })
    const noP = withP.map((r) => ({ ...r, effect: { ...r.effect!, p_value: null } }))
    expect(pickEvidenceView(noP).kind).toBe('direction')
    // 旧写法 NaN 与 null 同判（0.3.0 之前没有点估计只能写 NaN）
    const legacy = withP.map((r) => ({ ...r, effect: { ...r.effect!, value: Number.NaN } }))
    expect(pickEvidenceView(legacy)).toEqual(pickEvidenceView(withP))
  })

  // @spec SMV-SYNTH-006
  it('⑥ 汇总：结局方向没申报齐 / 不一致 ⇒ orientation_unclear；设计不一致 ⇒ mixed_designs；度量未知 ⇒ mixed_metrics', () => {
    const five = (over: (i: number) => Partial<EvidenceRecord>) =>
      Array.from({ length: 5 }, (_, i) => base({ id: `w${i}`, effect: eff(), ...over(i) }))
    expect(assessPooling(five((i) => ({ effect: eff({ higher_is_better: i === 0 ? true : false }) }))).reason).toBe('orientation_unclear')
    expect(assessPooling(five((i) => ({ effect: eff({ higher_is_better: i === 0 ? null : false }) }))).reason).toBe('orientation_unclear')
    expect(assessPooling(five((i) => ({ study_type: i === 0 ? 'cohort' : 'rct' }))).reason).toBe('mixed_designs')
    expect(assessPooling(five(() => ({ study_type: 'rct' }))).allowed).toBe(true)
    expect(assessPooling(five(() => ({ effect: eff({ metric: 'other' }) }))).reason).toBe('mixed_metrics')
  })

  // @spec SMV-SYNTH-007
  it('⑥ 能汇总时连数一起算：OR 在对数尺度汇总再取指数（REML + HKSJ + t(k−2) 预测区间，与 scipy 对过）', () => {
    const ors: Array<[number, number, number]> = [[1.5, 1.1, 2.05], [0.9, 0.6, 1.35], [2.1, 1.3, 3.4], [1.2, 0.95, 1.52], [1.8, 1.2, 2.7]]
    const recs = ors.map(([v, l, h], i) => base({ id: `w${i}`, effect: eff({ metric: 'or', value: v, ci_low: l, ci_high: h, higher_is_better: false }) }))
    const p = poolEvidence(recs)
    expect(p.allowed).toBe(true)
    const e = p.estimate!
    expect(e.method).toBe('reml_hksj')
    expect(e.metric).toBe('or')
    expect(e.k).toBe(5)
    expect(e.estimate).toBeCloseTo(1.4058620580433447, 7)
    expect(e.ci_low).toBeCloseTo(0.949290446422556, 6)
    expect(e.ci_high).toBeCloseTo(2.0820267745179604, 6)
    expect(e.pi_low).toBeCloseTo(0.5880305085055628, 6)
    expect(e.pi_high).toBeCloseTo(3.3611319441041743, 6)
    expect(e.i2).toBeCloseTo(0.6162611193422948, 9)
    expect(e.df).toBe(4)
  })

  it('⑥ 不能汇总时 estimate 为 null；判据不变', () => {
    expect(poolEvidence([base({ effect: eff() })])).toEqual({ allowed: false, reason: 'too_few_studies', studies: 1, estimate: null })
  })

  // @spec SMV-SYNTH-012
  it('⑥ 有一条带数字的社区记录 ⇒ community_numbers：只替换原本的 ok 与 too_few_studies，不剔掉它再算；不带数字的不挡', () => {
    const recs = (n: number, over: (i: number) => Partial<EvidenceRecord> = () => ({})) => Array.from({ length: n }, (_, i) => base({ id: `w${i}`, effect: eff(), ...over(i) }))
    const mixed = (n: number, over: Partial<EvidenceRecord> = {}) => recs(n, (i) => (i === 0 ? { source: 'community', ...over } : {}))
    expect(assessPooling(mixed(6))).toEqual({ allowed: false, reason: 'community_numbers', studies: 6 }) // 去掉它也还有五条，照样不合
    expect(poolEvidence(mixed(6))).toEqual({ allowed: false, reason: 'community_numbers', studies: 6, estimate: null })
    expect(assessPooling(mixed(2))).toEqual({ allowed: false, reason: 'community_numbers', studies: 2 })
    expect(poolEvidence(recs(6, () => ({ source: 'community' }))).reason).toBe('community_numbers')
    expect(assessPooling(mixed(5, { effect: eff({ metric: 'or', value: 1.2 }) })).reason).toBe('mixed_metrics')
    expect(assessPooling(mixed(5, { effect: eff({ higher_is_better: null }) })).reason).toBe('orientation_unclear')
    expect(assessPooling(mixed(5, { study_type: 'rct' })).reason).toBe('mixed_designs')
    expect(assessPooling(mixed(5, { effect: eff({ ci_low: null, ci_high: null }) })).reason).toBe('no_variance')
    expect(assessPooling([...recs(5), base({ id: 'c', source: 'community', effect: null })]).reason).toBe('ok')
    expect(assessPooling([base({ source: 'community', effect: null })]).reason).toBe('not_applicable')
  })
  // @spec SMV-SYNTH-013
  it('⑥ 到上一级还差什么：汇总那一句不看来源，社区数字够五项时仍说数字这边够了、合之前还要确认什么', () => {
    const five = Array.from({ length: 5 }, (_, i) => base({ id: `w${i}`, source: 'community', effect: eff() }))
    const gap = describeLadderGap(five)
    expect(gap.pooling).toEqual({ allowed: true, reason: 'ok', studies: 5, need: 0 })
    expect(presentLadderGap(gap, null, { locale: 'zh' }).pooling_text).toContain('数字这边够了')
    expect(describeLadderGap(five.slice(0, 2)).pooling).toMatchObject({ reason: 'too_few_studies', need: 3 })
  })

  it('⑥ 缺 higher_is_better 字段（旧记录 / 外部构造的记录）＝没申报，不能汇总', () => {
    const noOrientation = Array.from({ length: 5 }, (_, i) => {
      const { higher_is_better: _drop, ...e } = eff()
      return base({ id: `w${i}`, effect: e as unknown as NonNullable<EvidenceRecord['effect']> })
    })
    expect(assessPooling(noOrientation).reason).toBe('orientation_unclear')
  })
})

describe('到上一级还差什么（describeLadderGap）', () => {
  const dir = (id: string) => base({ id, direction: 'favours' })
  const full = (id: string) => base({ id, direction: 'favours', effect: { metric: 'smd', value: null, ci_low: null, ci_high: null, n: 50, p_value: 0.2, higher_is_better: null } })
  type Field = ReturnType<typeof describeLadderGap>['missing'][number]['field']
  /** 测试自己的一张表：各级要求哪几样（与 `docs/charts.md` 的阶梯表同一个意思；不从实现里取） */
  const NEEDS: Record<string, Field[]> = { direction: ['direction'], albatross: ['direction', 'n', 'p_value'], estimates: ['value'], forest: ['value', 'ci'] }
  const has: Record<Field, (r: EvidenceRecord) => boolean> = {
    direction: (r) => r.direction != null, n: (r) => r.effect?.n != null, p_value: (r) => r.effect?.p_value != null,
    value: (r) => r.effect?.value != null, ci: (r) => r.effect?.ci_low != null,
  }
  const blank = () => ({ metric: 'smd' as const, value: null as number | null, ci_low: null as number | null, ci_high: null as number | null, n: null as number | null, p_value: null as number | null, higher_is_better: null as boolean | null })
  /** 一条记录：五样各有没有 */
  const make = (id: string, f: Partial<Record<Field, boolean>>): EvidenceRecord => base({
    id, direction: f.direction ? 'favours' : null,
    effect: f.n || f.p_value || f.value ? { ...blank(), n: f.n ? 40 : null, p_value: f.p_value ? 0.03 : null, ...(f.value ? { value: -0.3, higher_is_better: false, ...(f.ci ? { ci_low: -0.5, ci_high: -0.1 } : {}) } : {}) } : null,
  })
  /** 把 slots 里的（第几条、哪一样）补上；下标超出现有记录的是新加的空白记录 */
  const fill = (records: readonly EvidenceRecord[], slots: ReadonlyArray<readonly [number, Field]>): EvidenceRecord[] => {
    const out = records.map((r) => ({ ...r, effect: r.effect ? { ...r.effect } : null }))
    const order: Field[] = ['direction', 'n', 'p_value', 'value', 'ci']
    for (const [i, field] of [...slots].sort((a, b) => order.indexOf(a[1]) - order.indexOf(b[1]))) {
      while (out.length <= i) out.push(base({ id: `new:${out.length}`, direction: null, effect: null }))
      const r = out[i]
      if (field === 'direction') { r.direction = 'favours'; continue }
      const e = (r.effect = r.effect ?? blank())
      if (field === 'n') e.n = 40
      if (field === 'p_value') e.p_value = 0.03
      if (field === 'value') { e.value = -0.3; e.higher_is_better = false }
      if (field === 'ci') { e.ci_low = -0.5; e.ci_high = -0.1 }
    }
    return out
  }
  const reaches = (records: readonly EvidenceRecord[], next: string) =>
    EVIDENCE_VIEW_LADDER.indexOf(pickEvidenceView(records).kind) <= EVIDENCE_VIEW_LADDER.indexOf(next as (typeof EVIDENCE_VIEW_LADDER)[number])
  /** 从 items 里取 k 个的全部取法 */
  const choose = <T,>(items: readonly T[], k: number): T[][] =>
    k === 0 ? [[]] : items.length < k ? [] : [...choose(items.slice(1), k - 1).map((c) => [items[0], ...c]), ...choose(items.slice(1), k)]
  /**
   * 不看实现怎么挑记录，直接穷举：
   *   ① 有一种补法，每一样恰好补提示说的那么多条（现有的或新加的），补完到了上一级；
   *   ② 这是最少的：上一级要求的这几样里，任取比提示总数少一处的补法，都到不了。
   */
  const checkGap = (start: readonly EvidenceRecord[]) => {
    const gap = describeLadderGap(start)
    if (!gap.next) return
    const fields = NEEDS[gap.next]
    expect(gap.missing.length).toBeGreaterThan(0)
    expect(gap.missing.every((m) => fields.includes(m.field) && m.count > 0)).toBe(true)
    const rows = start.length + 2 // 最多新加两条（各级最多要两条够格的记录）
    const open = (field: Field) => Array.from({ length: rows }, (_, i) => i).filter((i) => i >= start.length || !has[field](start[i]))
    let ways: Array<Array<readonly [number, Field]>> = [[]]
    for (const m of gap.missing) ways = ways.flatMap((w) => choose(open(m.field), m.count).map((rowsPicked) => [...w, ...rowsPicked.map((i) => [i, m.field] as const)]))
    expect(ways.some((w) => reaches(fill(start, w), gap.next!))).toBe(true)
    const total = gap.missing.reduce((n, m) => n + m.count, 0)
    const all = fields.flatMap((f) => open(f).map((i) => [i, f] as const))
    expect(choose(all, total - 1).some((w) => reaches(fill(start, w), gap.next!))).toBe(false)
  }

  // @spec SMV-LADDER-006
  it('到信天翁图：方向、人数、准确的 p 值三样都写明，不只报一样', () => {
    // 已有一条三样齐全的：还差一条，三样都要
    expect(describeLadderGap([full('a')])).toMatchObject({ current: 'direction', next: 'albatross', missing: [{ field: 'direction', count: 1 }, { field: 'n', count: 1 }, { field: 'p_value', count: 1 }] })
    // 再有一条只有方向的：给它补人数和 p 值就够
    expect(describeLadderGap([full('a'), dir('b')]).missing).toEqual([{ field: 'n', count: 1 }, { field: 'p_value', count: 1 }])
    // 只有一条带方向的：它要补人数和 p 值，另外还要一条三样齐全的
    expect(describeLadderGap([dir('a')]).missing).toEqual([{ field: 'direction', count: 1 }, { field: 'n', count: 2 }, { field: 'p_value', count: 2 }])
  })

  // @spec SMV-LADDER-006
  it('提示的条数补得到、也是最少的：一两条记录的全部组合，加上混着不相干记录的批', () => {
    const kinds: Array<Partial<Record<Field, boolean>>> = []
    for (const direction of [false, true]) for (const n of [false, true]) for (const p_value of [false, true]) {
      for (const [value, ci] of [[false, false], [true, false], [true, true]]) kinds.push({ direction, n, p_value, value, ci })
    }
    checkGap([])
    kinds.forEach((a) => checkGap([make('a', a)]))
    kinds.forEach((a) => kinds.forEach((b) => checkGap([make('a', a), make('b', b)])))
    // 三四条的批：固定种子抽 300 批（混着空白的、只有人数和 p 的、只有方向的……）
    let seed = 20261224
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n) }
    for (let t = 0; t < 300; t++) checkGap(Array.from({ length: 3 + rnd(2) }, (_, i) => make(`r${i}`, kinds[rnd(kinds.length)])))
  })

  // @spec SMV-LADDER-006
  it('条数说的是「缺得最少的那几条各补什么」：补在别的记录上到不了，所以句子里写明补在哪、几样要在同一条上', () => {
    const none = make('x', {})
    const onlyDir = (id: string) => make(id, { direction: true })
    // ① 空白 + 两条只有方向的：人数与 p 各 2 条，要补在那两条带方向的上
    const one = [none, onlyDir('a'), onlyDir('b')]
    expect(describeLadderGap(one).missing).toEqual([{ field: 'n', count: 2 }, { field: 'p_value', count: 2 }])
    expect(pickEvidenceView(fill(one, [[1, 'n'], [1, 'p_value'], [2, 'n'], [2, 'p_value']])).kind).toBe('albatross')
    expect(pickEvidenceView(fill(one, [[0, 'n'], [0, 'p_value'], [1, 'n'], [1, 'p_value']])).kind).toBe('direction') // 补到空白那条上：到不了
    // ② 两条空白 + 一条只有点估计：区间要补在有点估计的那条上
    const two = [none, make('y', {}), make('v', { value: true })]
    expect(describeLadderGap(two).missing).toEqual([{ field: 'ci', count: 1 }])
    expect(pickEvidenceView(fill(two, [[2, 'ci']])).kind).toBe('forest')
    expect(pickEvidenceView(fill(two, [[0, 'ci']])).kind).toBe('estimates')
    // ③ 一条三样齐全 + 一条只有人数和 p：方向要补在后一条上，新加一条只有方向的不算
    const three = [make('f', { direction: true, n: true, p_value: true }), make('np', { n: true, p_value: true })]
    expect(describeLadderGap(three).missing).toEqual([{ field: 'direction', count: 1 }])
    expect(pickEvidenceView(fill(three, [[1, 'direction']])).kind).toBe('albatross')
    expect(pickEvidenceView(fill(three, [[2, 'direction']])).kind).toBe('direction')
    // 给人看的句子：不写成三段「还差 N 条」（会被读成条数相加），写明补在哪几条、几样在同一条上
    const zh = presentLadderGap(describeLadderGap([onlyDir('a')]), null, { locale: 'zh' }).next_text
    expect(zh).toBe('再好一级的图是信天翁图。给缺得最少的几条记录补齐（几样要补在同一条记录上，现有的不够就新加）：方向 1 条、人数 2 条、准确的 p 值 2 条')
    expect(zh).not.toContain('还差')
    const en = presentLadderGap(describeLadderGap([onlyDir('a')]), null, { locale: 'en' }).next_text
    expect(en).toContain('direction on 1, number of people on 2, exact p-value on 2')
    expect(en).not.toMatch(/more record|a exact/)
  })
})
