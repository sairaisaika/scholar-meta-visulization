/**
 * 特征测试（只钉现状，不带场景标记）：入库验形 `intakeArticle` 的问题清单——每条的代码、字段、动作，以及**先后**。
 * 清单的先后就是函数里各段检查的先后。要把这个函数拆成几段或改成检查表，先有这一份：拆完清单一条不许多、不许少、不许换位。
 *   ① 一篇什么都对的文章 ⇒ 清单为空（下面每一例都从它改出来，所以它先得干净）；
 *   ② 每样错单独出一次：一条问题，代码、字段、动作都对；
 *   ③ 两两同错：清单恰好是这两条，先后照 ② 的表（互斥的两对除外，原因写在表边上）；
 *   ④ 能同时错的全错一遍：整张清单；
 *   ⑤ 效应量内部的先后（点估计 → 区间 → 样本量 → p）与只报第一样的那几处；
 *   ⑥ 整条丢掉的四种情况谁先谁后；
 *   ⑦ 覆盖率报告里没走到的分支：发表时间兜底、年份上限、参考文献上限与不成形的条目。
 */
import { intakeArticle } from '../src/onsite'
import type { EvidenceIntakeIssue } from '../src/types'

const at = '2026-09-29T00:00:00.000Z'
const OPTS = { retrieved_at: at, requireReview: true, maxYear: 2027 }

type Draft = Record<string, unknown> & { tags: unknown[]; effect: Record<string, unknown>; references: unknown[] }
/** 一篇每个字段都填了、而且都填对了的文章 */
const good = (): Draft => ({
  id: 'a1', title: 'T', year: 2020, url: 'https://example.org/a', doi: '10.1000/abc', tags: ['adhd'], authors: ['A'],
  study_design: 'rct', publication_type: 'article', claim: 'significant', direction: 'favours',
  effect: { metric: 'smd', value: -0.3, ci_low: -0.5, ci_high: -0.1, n: 100, p_value: 0.01, higher_is_better: false },
  risk_of_bias: { tool: 'rob2', overall: 'low', source: 'review team' },
  reviewed_at: '2026-01-01T00:00:00Z',
  references: ['10.1000/r1'],
})
const run = (...faults: Array<(a: Draft) => void>) => {
  const a = good()
  for (const f of faults) f(a)
  return intakeArticle(a, OPTS)
}

interface Fault { name: string; break: (a: Draft) => void; issue: EvidenceIntakeIssue }
const cleared = (code: EvidenceIntakeIssue['code'], field: string): EvidenceIntakeIssue => ({ code, field, action: 'field_cleared' })
const many = Array.from({ length: 31 }, (_, i) => `tag ${i}`)

/** 按函数里检查的先后排：这张表的次序就是被钉住的次序 */
const FAULTS: readonly Fault[] = [
  { name: '年份', break: (a) => { a.year = 'abc' }, issue: cleared('invalid_year', 'year') },
  { name: '链接', break: (a) => { a.url = 'javascript:alert(1)' }, issue: cleared('invalid_url', 'url') },
  { name: 'DOI', break: (a) => { a.doi = 'not a doi' }, issue: cleared('invalid_doi', 'doi') },
  { name: '坏标签', break: (a) => { a.tags.push(42) }, issue: cleared('tag_invalid', 'tags') },
  { name: '标签太多', break: (a) => { a.tags.push(...many) }, issue: { code: 'too_many_tags', field: 'tags', action: 'value_adjusted' } },
  { name: '研究设计', break: (a) => { a.study_design = 'nope' }, issue: cleared('unknown_study_design', 'study_design') },
  { name: '自报结论认不出', break: (a) => { a.claim = 'nope' }, issue: cleared('unknown_claim', 'claim') },
  { name: '方向认不出', break: (a) => { a.direction = 'nope' }, issue: cleared('unknown_direction', 'direction') },
  { name: '样本量', break: (a) => { a.effect.n = -1 }, issue: cleared('n_invalid', 'effect.n') },
  { name: '方向与点估计矛盾', break: (a) => { a.direction = 'against' }, issue: { code: 'direction_conflicts_effect', field: 'direction', action: 'value_adjusted' } },
  { name: '自报结论与区间矛盾', break: (a) => { a.claim = 'non_significant' }, issue: { code: 'claim_conflicts_ci', field: 'claim', action: 'flagged' } },
  { name: 'p 与区间矛盾', break: (a) => { a.effect.p_value = 0.5 }, issue: { code: 'p_conflicts_ci', field: 'effect.p_value', action: 'flagged' } },
  { name: '偏倚风险', break: (a) => { a.risk_of_bias = 'low' }, issue: cleared('unknown_rob_tool', 'risk_of_bias') },
  { name: '没审阅', break: (a) => { delete a.reviewed_at }, issue: { code: 'awaiting_review', field: 'reviewed_at', action: 'flagged' } },
  { name: '引用用途', break: (a) => { a.references.push({ doi: '10.1000/r2', functions: ['zzz'] }) }, issue: cleared('unknown_citation_function', 'references') },
]
/** 同一个字段的两种错，后一种要前一种没错才看得到：认不出的自报结论 / 方向已经清空，没有东西可以与区间 / 点估计矛盾 */
const EXCLUSIVE: ReadonlyArray<readonly [string, string]> = [['自报结论认不出', '自报结论与区间矛盾'], ['方向认不出', '方向与点估计矛盾']]
const exclusive = (x: Fault, y: Fault) => EXCLUSIVE.some(([p, q]) => p === x.name && q === y.name)

describe('特征：入库验形的问题清单与先后', () => {
  it('① 什么都对的文章：清单为空，记录带齐各字段', () => {
    const r = run()
    expect(r.issues).toEqual([])
    expect(r.record).toEqual({
      id: 'onsite:a1', source: 'onsite', external_id: 'a1', title: 'T', year: 2020, authors: ['A'], doi: 'https://doi.org/10.1000/abc', url: 'https://example.org/a', topic_ids: [],
      study_type: 'rct', publication_type: 'article', self_reported_claim: 'significant', direction: 'favours',
      effect: { metric: 'smd', value: -0.3, ci_low: -0.5, ci_high: -0.1, n: 100, higher_is_better: false, p_value: 0.01 },
      cited_by_count: null, is_retracted: false, is_open_access: null,
      provenance: { source_label: 'On-site articles', license: 'unspecified', retrieved_at: at },
      tags: ['adhd'], risk_of_bias: { tool: 'rob2', overall: 'low', source: 'review team' }, reviewed_at: '2026-01-01T00:00:00.000Z',
    })
    expect(r.references).toEqual(['10.1000/r1'])
    expect([...r.purposes!.entries()]).toEqual([])
  })

  it.each(FAULTS.map((f) => [f.name, f] as const))('② 只错一样：%s ⇒ 恰好一条', (_name, f) => {
    const r = run(f.break)
    expect(r.issues).toEqual([f.issue])
    expect(r.record).not.toBeNull()
  })

  it('③ 两两同错：清单恰好是这两条，先后照表', () => {
    let pairs = 0
    for (const [i, x] of FAULTS.entries()) {
      for (const y of FAULTS.slice(i + 1)) {
        if (exclusive(x, y)) continue
        pairs++
        // 两种次序各改一遍：清单的先后由函数定，不由字段被改的先后定
        expect({ pair: `${x.name} + ${y.name}`, issues: run(x.break, y.break).issues }).toEqual({ pair: `${x.name} + ${y.name}`, issues: [x.issue, y.issue] })
        expect({ pair: `${y.name} + ${x.name}`, issues: run(y.break, x.break).issues }).toEqual({ pair: `${y.name} + ${x.name}`, issues: [x.issue, y.issue] })
      }
    }
    expect(pairs).toBe((FAULTS.length * (FAULTS.length - 1)) / 2 - EXCLUSIVE.length)
  })

  it('③ 互斥的两对：只报「认不出」的那一条', () => {
    // 这里的次序有讲究：两样都改同一个字段，后改的才是文章里最后的值，所以「认不出」放后面
    expect(run((a) => { a.claim = 'non_significant' }, (a) => { a.claim = 'nope' }).issues).toEqual([cleared('unknown_claim', 'claim')])
    expect(run((a) => { a.direction = 'against' }, (a) => { a.direction = 'nope' }).issues).toEqual([cleared('unknown_direction', 'direction')])
    // 方向认不出 ⇒ 清空后从点估计推出来（不是留空）
    expect(run((a) => { a.direction = 'nope' }).record!.direction).toBe('favours')
  })

  it('④ 字段全填错：整张清单（效应量里点估计、区间、样本量、p 各一条）', () => {
    const r = intakeArticle({
      id: 'a1', title: 'T', year: 'abc', published_at: 'also not a date', url: 'javascript:alert(1)', doi: 'not a doi', tags: [42, 'adhd', ...many],
      study_design: 'nope', claim: 'nope', direction: 'nope',
      effect: { metric: 'or', value: -1, ci_low: 0.5, ci_high: 0.2, n: 1.5, p_value: 2, higher_is_better: 'yes' },
      risk_of_bias: { tool: 'rob2', overall: 'nope', source: 'x' },
      references: [{ doi: '10.1000/r2', functions: ['zzz'] }],
    }, OPTS)
    expect(r.issues).toEqual([
      cleared('invalid_year', 'year'),
      cleared('invalid_url', 'url'),
      cleared('invalid_doi', 'doi'),
      cleared('tag_invalid', 'tags'),
      { code: 'too_many_tags', field: 'tags', action: 'value_adjusted' },
      cleared('unknown_study_design', 'study_design'),
      cleared('unknown_claim', 'claim'),
      cleared('unknown_direction', 'direction'),
      cleared('ratio_not_positive', 'effect.value'),
      cleared('ci_without_estimate', 'effect.ci'),
      cleared('n_invalid', 'effect.n'),
      cleared('p_invalid', 'effect.p_value'),
      cleared('rob_judgement_invalid', 'risk_of_bias.overall'),
      { code: 'awaiting_review', field: 'reviewed_at', action: 'flagged' },
      cleared('unknown_citation_function', 'references'),
    ])
    // 什么都没留下的效应量整个为 null；记录照样成立（只清字段，不丢整条）
    expect(r.record).toMatchObject({ year: null, url: null, doi: null, study_type: null, self_reported_claim: null, direction: null, effect: null })
    expect(r.record!.tags).toHaveLength(30)
    expect(r.references).toEqual(['10.1000/r2'])
  })

  it('④ 字段都合法但互相矛盾：方向、自报结论、p 三条矛盾排在各字段的问题之后、偏倚风险之前', () => {
    const r = run(
      (a) => { a.year = 3000 }, (a) => { a.direction = 'against' }, (a) => { a.claim = 'non_significant' }, (a) => { a.effect.p_value = 0.5 }, (a) => { a.effect.n = 0 },
      (a) => { a.risk_of_bias = { tool: 'rob2', overall: 'low' } }, (a) => { a.reviewed_at = 'not a time' },
    )
    expect(r.issues).toEqual([
      cleared('invalid_year', 'year'),
      cleared('n_invalid', 'effect.n'),
      { code: 'direction_conflicts_effect', field: 'direction', action: 'value_adjusted' },
      { code: 'claim_conflicts_ci', field: 'claim', action: 'flagged' },
      { code: 'p_conflicts_ci', field: 'effect.p_value', action: 'flagged' },
      cleared('rob_source_missing', 'risk_of_bias.source'),
      { code: 'awaiting_review', field: 'reviewed_at', action: 'flagged' },
    ])
    // 矛盾的方向改成 unclear，申报的「数值大是好是坏」一并清掉；自报结论与 p 只标记、不改
    expect(r.record).toMatchObject({ direction: 'unclear', self_reported_claim: 'non_significant', effect: { higher_is_better: null, p_value: 0.5, n: null } })
  })

  it('⑤ 效应量内部：认不出度量就不往下看；区间只报第一样不对的', () => {
    const effect = (e: unknown) => intakeArticle({ id: 'a1', title: 'T', effect: e }, { retrieved_at: at })
    // 不是对象、度量认不出：各一条，后面的字段再错也不报
    expect(effect('smd 0.3').issues).toEqual([cleared('unknown_metric', 'effect')])
    expect(effect(7).issues).toEqual([cleared('unknown_metric', 'effect')])
    expect(effect({ metric: 'zzz', value: 'abc', n: -1, p_value: 2 }).issues).toEqual([cleared('unknown_metric', 'effect.metric')])
    // 点估计：不是数 / 不在值域里（比值类与其余度量代码不同）
    expect(effect({ metric: 'smd', value: 'abc' }).issues).toEqual([cleared('effect_not_finite', 'effect.value')])
    expect(effect({ metric: 'r', value: 2 }).issues).toEqual([cleared('value_out_of_range', 'effect.value')])
    expect(effect({ metric: 'hr', value: 0 }).issues).toEqual([cleared('ratio_not_positive', 'effect.value')])
    // 区间的五样按这个先后只报一样：没有点估计 → 缺一头 → 不在值域里 → 上下限反了 → 点估计不在里面
    const ci = (over: Record<string, unknown>) => effect({ metric: 'or', value: 2, ...over }).issues
    expect(effect({ metric: 'or', ci_low: 3, ci_high: -1 }).issues).toEqual([cleared('ci_without_estimate', 'effect.ci')])
    expect(ci({ ci_low: 'abc', ci_high: -1 })).toEqual([cleared('ci_incomplete', 'effect.ci')])
    expect(ci({ ci_high: 3 })).toEqual([cleared('ci_incomplete', 'effect.ci')])
    expect(ci({ ci_low: 3, ci_high: -1 })).toEqual([cleared('ratio_not_positive', 'effect.ci')])
    expect(effect({ metric: 'r', value: 0.5, ci_low: 0.2, ci_high: 1.5 }).issues).toEqual([cleared('value_out_of_range', 'effect.ci')])
    expect(ci({ ci_low: 3, ci_high: 1 })).toEqual([cleared('ci_inverted', 'effect.ci')])
    expect(ci({ ci_low: 3, ci_high: 3 })).toEqual([cleared('ci_inverted', 'effect.ci')])
    expect(ci({ ci_low: 3, ci_high: 4 })).toEqual([cleared('ci_excludes_estimate', 'effect.ci')])
    // 四段各错一样：点估计 → 区间 → 样本量 → p
    expect(effect({ metric: 'smd', value: 'abc', ci_low: 1, ci_high: 0, n: 'many', p_value: 0 }).issues).toEqual([
      cleared('effect_not_finite', 'effect.value'), cleared('ci_without_estimate', 'effect.ci'), cleared('n_invalid', 'effect.n'), cleared('p_invalid', 'effect.p_value'),
    ])
    expect(effect({ metric: 'smd', value: 0.2, ci_low: 1, ci_high: 0, n: 'many', p_value: 0 }).issues).toEqual([
      cleared('ci_inverted', 'effect.ci'), cleared('n_invalid', 'effect.n'), cleared('p_invalid', 'effect.p_value'),
    ])
    // 区间清掉以后没有东西可以与自报结论 / p 矛盾
    expect(run((a) => { a.effect.ci_low = 0.1 }, (a) => { a.claim = 'non_significant' }, (a) => { a.effect.p_value = 0.5 }).issues).toEqual([cleared('ci_inverted', 'effect.ci')])
    // 只填了度量（或只剩度量）：没有可用的内容 ⇒ null，不报问题
    expect(effect({ metric: 'smd' })).toMatchObject({ issues: [], record: { effect: null } })
    expect(effect({ metric: 'smd', higher_is_better: true })).toMatchObject({ issues: [], record: { effect: null } })
  })

  it('⑤ p 与区间矛盾的两头：p 很小而区间含无效应、p 不小而区间不含；0.04 与 0.06 之间不标', () => {
    const p = (p_value: number, ci_low: number, ci_high: number) =>
      intakeArticle({ id: 'a1', title: 'T', effect: { metric: 'smd', value: -0.3, ci_low, ci_high, p_value } }, { retrieved_at: at }).issues.map((i) => i.code)
    expect(p(0.04, -0.7, 0.1)).toEqual(['p_conflicts_ci'])
    expect(p(0.041, -0.7, 0.1)).toEqual([])
    expect(p(0.06, -0.5, -0.1)).toEqual(['p_conflicts_ci'])
    expect(p(0.059, -0.5, -0.1)).toEqual([])
    expect(p(0.5, -0.7, 0.1)).toEqual([])
    expect(p(0.001, -0.5, -0.1)).toEqual([])
  })

  it('⑥ 整条丢掉：编号 → 标题 → 不公开 → 已撤稿，只报最先碰到的一条；其余字段再错也不报', () => {
    const bad = { year: 'abc', url: 'javascript:x', tags: [42], effect: 'x' }
    const drop = (a: unknown) => intakeArticle(a, OPTS)
    const dropped = (code: EvidenceIntakeIssue['code'], field: string) => [{ code, field, action: 'record_dropped' }]
    expect(drop({ ...bad, title: '', is_public: false, is_retracted: true }).issues).toEqual(dropped('missing_id', 'id'))
    expect(drop({ ...bad, id: 'a', title: '', is_public: false, is_retracted: true }).issues).toEqual(dropped('missing_title', 'title'))
    expect(drop({ ...bad, id: 'a', title: 'T', is_public: false, is_retracted: true }).issues).toEqual(dropped('not_public', 'is_public'))
    expect(drop({ ...bad, id: 'a', title: 'T', is_retracted: true }).issues).toEqual(dropped('retracted', 'is_retracted'))
    // 编号与标题的边界：数字编号收、非有限数不收；长度上限 128 / 1000；标题不是字符串
    expect(drop({ id: 7, title: 'T' }).record!.id).toBe('onsite:7')
    expect(drop({ id: Infinity, title: 'T' }).issues).toEqual(dropped('missing_id', 'id'))
    expect(drop({ id: '   ', title: 'T' }).issues).toEqual(dropped('missing_id', 'id'))
    expect(drop({ id: 'x'.repeat(128), title: 'T' }).record).not.toBeNull()
    expect(drop({ id: 'x'.repeat(129), title: 'T' }).issues).toEqual(dropped('missing_id', 'id'))
    expect(drop({ id: 'a', title: 42 }).issues).toEqual(dropped('missing_title', 'title'))
    expect(drop({ id: 'a', title: 'x'.repeat(1000) }).record).not.toBeNull()
    expect(drop({ id: 'a', title: 'x'.repeat(1001) }).issues).toEqual(dropped('missing_title', 'title'))
    // 丢掉的那条：没有记录、没有参考文献、用途表是空的
    const r = drop([])
    expect(r).toMatchObject({ record: null, references: [], issues: dropped('missing_id', 'id') })
    expect(r.purposes!.size).toBe(0)
  })

  it('⑦ 年份：填了 year 就不看 published_at（year 不合法也不拿它兜底）；发表时间认不出、越界各报一条', () => {
    const year = (over: Record<string, unknown>, maxYear = 2027) => {
      const r = intakeArticle({ id: 'a1', title: 'T', ...over }, { retrieved_at: at, maxYear })
      return { year: r.record!.year, issues: r.issues }
    }
    expect(year({ year: 'abc', published_at: '2020-05-01' })).toEqual({ year: null, issues: [cleared('invalid_year', 'year')] })
    expect(year({ year: 2020.5 })).toEqual({ year: null, issues: [cleared('invalid_year', 'year')] })
    expect(year({ year: 999 })).toEqual({ year: null, issues: [cleared('invalid_year', 'year')] })
    expect(year({ year: '2020' })).toEqual({ year: 2020, issues: [] })
    expect(year({ year: 2027 })).toEqual({ year: 2027, issues: [] })
    expect(year({ year: 2028 })).toEqual({ year: null, issues: [cleared('invalid_year', 'year')] })
    expect(year({ year: 2028 }, 2028)).toEqual({ year: 2028, issues: [] })
    expect(year({ published_at: '2020-05-01T00:00:00Z' })).toEqual({ year: 2020, issues: [] })
    expect(year({ published_at: new Date('2021-05-01T00:00:00Z') })).toEqual({ year: 2021, issues: [] })
    expect(year({ year: '  ', published_at: '2020-05-01' })).toEqual({ year: 2020, issues: [] })
    expect(year({ published_at: 'not a date' })).toEqual({ year: null, issues: [cleared('invalid_year', 'published_at')] })
    expect(year({ published_at: 20200501 })).toEqual({ year: null, issues: [cleared('invalid_year', 'published_at')] })
    expect(year({ published_at: new Date(NaN) })).toEqual({ year: null, issues: [cleared('invalid_year', 'published_at')] })
    expect(year({ published_at: '3000-01-01' })).toEqual({ year: null, issues: [cleared('invalid_year', 'published_at')] })
  })

  it('⑦ 年份的两处边界：不给上限时按当前年份加一；发表时间的年份从 1000 起收', () => {
    const year = (over: Record<string, unknown>) => {
      const r = intakeArticle({ id: 'a1', title: 'T', ...over }, { retrieved_at: at })
      return { year: r.record!.year, issues: r.issues }
    }
    // 把时钟钉在年中，测试与实现读到的是同一年；用的年份与上一例的 maxYear 不同，免得碰巧相等
    jest.useFakeTimers().setSystemTime(new Date('2030-06-15T00:00:00Z'))
    try {
      expect(year({ year: 2031 })).toEqual({ year: 2031, issues: [] })
      expect(year({ year: 2032 })).toEqual({ year: null, issues: [cleared('invalid_year', 'year')] })
      expect(year({ published_at: '2031-06-01' })).toEqual({ year: 2031, issues: [] })
      expect(year({ published_at: '2032-06-01' })).toEqual({ year: null, issues: [cleared('invalid_year', 'published_at')] })
    } finally { jest.useRealTimers() }
    expect(year({ year: 1000 })).toEqual({ year: 1000, issues: [] })
    expect(year({ published_at: '1000-06-01' })).toEqual({ year: 1000, issues: [] })
    expect(year({ published_at: '0999-06-01' })).toEqual({ year: null, issues: [cleared('invalid_year', 'published_at')] })
  })

  it('⑦ 标签原文太长：归一后不超长也不收——原文去掉首尾空白后超过 200 个字符就算坏标签', () => {
    // 一长串分隔符归一后折成一个空格：键只有三个字符，原文却很长
    const padded = (length: number) => `a${'-'.repeat(length - 2)}b`
    const tags = (list: unknown[]) => {
      const r = intakeArticle({ id: 'a1', title: 'T', tags: list }, { retrieved_at: at })
      return { tags: r.record!.tags, issues: r.issues }
    }
    expect(tags([padded(200)])).toEqual({ tags: [padded(200)], issues: [] })
    expect(tags([`  ${padded(200)}  `])).toEqual({ tags: [padded(200)], issues: [] })
    expect(tags([padded(201)])).toEqual({ tags: [], issues: [cleared('tag_invalid', 'tags')] })
    expect(tags([padded(300), 'adhd'])).toEqual({ tags: ['adhd'], issues: [cleared('tag_invalid', 'tags')] })
  })

  it('⑦ 参考文献：不成形的条目跳过不报；同一个 DOI 只留一次；最多 500 条', () => {
    const refs = (references: unknown) => intakeArticle({ id: 'a1', title: 'T', references }, { retrieved_at: at })
    const odd = refs(['10.1000/R1', 42, null, { doi: 'https://doi.org/10.1000/r1' }, { doi: 42 }, 'not a doi', ['10.1000/r9'], { doi: '10.1000/r2' }])
    expect(odd.references).toEqual(['10.1000/r1', '10.1000/r2'])
    expect(odd.issues).toEqual([])
    expect(refs('10.1000/r1').references).toEqual([])
    const lots = refs(Array.from({ length: 600 }, (_, i) => `10.1000/n${i}`))
    expect(lots.references).toHaveLength(500)
    expect(lots.references.at(-1)).toBe('10.1000/n499')
    // 到了 500 条就停：后面条目的用途不读，写错了也不报
    const tail = refs([...Array.from({ length: 500 }, (_, i) => `10.1000/n${i}`), { doi: '10.1000/late', functions: ['zzz'] }])
    expect(tail.issues).toEqual([])
    expect(tail.references).toHaveLength(500)
  })

  it('⑦ 记录里几处不报问题的收拾：作者、出版物形态、链接缺了拿 DOI 顶、来源写 community', () => {
    const r = intakeArticle({
      id: 'a1', title: '  T  ', doi: 'doi:10.1000/ABC', authors: [' A ', 7, '', 'x'.repeat(201), ...Array.from({ length: 30 }, (_, i) => `B${i}`)], publication_type: '  Review  ',
    }, { retrieved_at: at, source: 'community', source_label: 'L', license: 'CC0-1.0' })
    expect(r.issues).toEqual([])
    expect(r.record).toMatchObject({ id: 'community:a1', source: 'community', title: 'T', doi: 'https://doi.org/10.1000/abc', url: 'https://doi.org/10.1000/abc', publication_type: 'review' })
    expect(r.record!.authors).toHaveLength(20)
    expect(r.record!.authors.slice(0, 2)).toEqual(['A', 'B0'])
    expect(r.record!.provenance).toEqual({ source_label: 'L', license: 'CC0-1.0', retrieved_at: at })
    expect(intakeArticle({ id: 'a1', title: 'T', publication_type: 'x'.repeat(41) }).record!.publication_type).toBeNull()
    expect(intakeArticle({ id: 'a1', title: 'T', publication_type: 7 }).record!.publication_type).toBeNull()
  })
})
