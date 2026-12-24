/**
 * 特征测试（只钉现状，不带场景标记）：社区裁决里「一个 subject 怎么判」那一段——门槛两边各差一票、同一个人多条、
 * 分面平票、复录对不上、缺出处、只有模型表态，以及 `issues` 的先后。走公开入口 `resolveAnnotations`。
 * 要把那个长函数拆成「收立场 → 计票 → 定状态 → 核验与出处」几段，先有这一份；这里写的是**现在的行为**，
 * 其中几处看着不像本意（见各例的注），照样钉住——改它们要另走「先加场景、再写失败测试」。
 */
import { resolveAnnotations, DEFAULT_COMMUNITY_POLICY } from '../src/community'
import type { EvidenceAnnotation, EvidenceCommunityPolicy, EvidenceTagActor } from '../src/types'

const W = 'doi:10.1000/w1'
const person = (id: string, tier: EvidenceTagActor['tier']): EvidenceTagActor => ({ kind: 'person', id, tier })
const [c1, c2, c3, c4, c5] = [1, 2, 3, 4, 5].map((n) => person(`gh:${n}`, 'contributor')) as [EvidenceTagActor, EvidenceTagActor, EvidenceTagActor, EvidenceTagActor, EvidenceTagActor]
const ed = person('gh:9', 'editor')
const ed2 = person('gh:10', 'editor')
const mt = person('gh:11', 'maintainer')
const model: EvidenceTagActor = { kind: 'model', id: 'vocab-keywords', tier: 'model', model_version: '2026-10' }

/** 一条断言：`n` 既是编号也是先后（第 n 天），所以每例里谁先谁后一眼看得出 */
const ann = (n: number, by: EvidenceTagActor, kind: EvidenceAnnotation['kind'], op: EvidenceAnnotation['op'], subject: string, payload: EvidenceAnnotation['payload']): EvidenceAnnotation =>
  ({ id: `a${String(n).padStart(2, '0')}`, at: `2026-10-${String(n).padStart(2, '0')}T00:00:00Z`, work_id: W, kind, op, subject, by, payload, note: null, source: {}, supersedes: null })

const TAG = 'tag:adhd'
const tagAdd = (n: number, by: EvidenceTagActor, tag = 'ADHD') => ann(n, by, 'tag', 'add', TAG, { kind: 'tag', tag })
const tagRemove = (n: number, by: EvidenceTagActor) => ann(n, by, 'tag', 'remove', TAG, { kind: 'tag', tag: 'ADHD' })
const endorse = (n: number, by: EvidenceTagActor, subject = TAG) => ann(n, by, 'review', 'endorse', subject, { kind: 'review', reason: null })
const dispute = (n: number, by: EvidenceTagActor, subject = TAG, reason: string | null = 'no') => ann(n, by, 'review', 'dispute', subject, { kind: 'review', reason })
const unsure = (n: number, by: EvidenceTagActor, subject = TAG) => ann(n, by, 'review', 'unsure', subject, { kind: 'review', reason: null })

const FACET = 'facet:design'
const facet = (n: number, by: EvidenceTagActor, value: string, locator: string | null = 'Methods') =>
  ann(n, by, 'facet', 'add', FACET, { kind: 'facet', facet: 'design', value, ...(locator === null ? {} : { locator }) })

const ROW = 'row:o1'
/** 一行结果；`locator` 传空串 ＝ 没写出处 */
const rowPayload = (value: number, locator = 'Table 2') => ({
  kind: 'row' as const,
  context: { row_id: 'o1', outcome: 'ADHD-RS total score', comparison: 'methylphenidate vs placebo', population: 'adults', timepoint: '8 weeks', unit: 'points', analysis: 'unadjusted', kind: 'continuous' as const, locator },
  effect: { metric: 'smd' as const, value, ci_low: value - 0.3, ci_high: value + 0.3, n: 212, p_value: 0.004, higher_is_better: false },
  direction: null,
})
const row = (n: number, by: EvidenceTagActor, value = -0.42, locator = 'Table 2') => ann(n, by, 'row', 'add', ROW, rowPayload(value, locator))
const reExtract = (n: number, by: EvidenceTagActor, value = -0.42, peeked = false, reason: string | null = null) =>
  ann(n, by, 'review', 'endorse', ROW, { kind: 'review', reason, re_extraction: { effect: rowPayload(value).effect, direction: null }, peeked })

const one = (list: EvidenceAnnotation[], policy: EvidenceCommunityPolicy = DEFAULT_COMMUNITY_POLICY) => {
  const d = resolveAnnotations(list, policy)
  expect(d).toHaveLength(1)
  return d[0]!
}

describe('特征：贡献者层按比例——门槛两边各差一票', () => {
  // 缺省：门槛 0.5、两侧 80% 区间、至少 2 人、反对不到 2 人只算挑战
  it.each<[string, number, number, string, { n: number; add: number; remove: number; challengers: number }]>([
    ['1 认可', 1, 0, 'pending', { n: 1, add: 1, remove: 0, challengers: 0 }],
    ['2 认可（差的那一票补上）', 2, 0, 'accepted', { n: 2, add: 2, remove: 0, challengers: 0 }],
    ['1 认可 1 反对（反对只算挑战）', 1, 1, 'pending', { n: 1, add: 1, remove: 0, challengers: 1 }],
    ['2 认可 1 反对（反对只算挑战）', 2, 1, 'accepted', { n: 2, add: 2, remove: 0, challengers: 1 }],
    ['2 认可 2 反对（反对够数，入 n）', 2, 2, 'disputed', { n: 4, add: 2, remove: 2, challengers: 0 }],
    ['3 认可 2 反对', 3, 2, 'disputed', { n: 5, add: 3, remove: 2, challengers: 0 }],
    ['1 认可 2 反对', 1, 2, 'disputed', { n: 3, add: 1, remove: 2, challengers: 0 }],
    ['1 认可 3 反对（区间上限还在门槛之上）', 1, 3, 'disputed', { n: 4, add: 1, remove: 3, challengers: 0 }],
    ['1 认可 4 反对（区间整体低于门槛）', 1, 4, 'rejected', { n: 5, add: 1, remove: 4, challengers: 0 }],
  ])('标签 %s', (_name, adds, removes, state, quorum) => {
    const people = [c1, c2, c3, c4, c5]
    const list = [tagAdd(1, c1), ...people.slice(1, adds).map((p, i) => endorse(2 + i, p)), ...people.slice(adds, adds + removes).map((p, i) => dispute(10 + i, p))]
    expect(one(list)).toMatchObject({ kind: 'tag', state, decided_by: 'contributor', value: 'ADHD', quorum, issues: [], verification: null })
  })

  it('提出的人自己撤了：0 认可 1 反对 ⇒ pending（挑战不入 n，区间为空）；再来一个反对 ⇒ rejected', () => {
    const alone = one([tagAdd(1, c1), tagRemove(2, c1)])
    expect(alone).toMatchObject({ state: 'pending', value: 'ADHD', effective_id: null, support: { contributor: { add: 0, remove: 1 } } })
    expect(alone.quorum).toMatchObject({ n: 0, add: 0, remove: 0, challengers: 1, challenged: true, share: null, ci_low: null, ci_high: null })
    const two = one([tagAdd(1, c1), tagRemove(2, c1), dispute(3, c2)])
    expect(two).toMatchObject({ state: 'rejected', quorum: { n: 2, add: 0, remove: 2, challengers: 0 }, effective_id: null, reasons: ['no'] })
  })

  it('只有一条「去掉」也出一条裁决（pending）；只有评议、没有人提出过 ⇒ 没有裁决', () => {
    expect(one([tagRemove(1, c1)])).toMatchObject({ state: 'pending', value: 'ADHD', quorum: { n: 0, challengers: 1 } })
    expect(resolveAnnotations([endorse(1, c1), dispute(2, c2)])).toEqual([])
  })

  it('不确定：不入 n、只记数；提出的人改成不确定以后没有人表态 ⇒ 这条裁决整个不出现', () => {
    expect(one([tagAdd(1, c1), endorse(2, c2), unsure(3, c3)])).toMatchObject({ state: 'accepted', quorum: { n: 2, unsure: 1 }, support: { contributor: { add: 2, remove: 0 } } })
    expect(resolveAnnotations([tagAdd(1, c1), unsure(2, c1)])).toEqual([])
  })

  it('只有模型表态 ⇒ 没有裁决；模型的立场记在 support 里、不计票', () => {
    expect(resolveAnnotations([tagAdd(1, model)])).toEqual([])
    expect(resolveAnnotations([tagAdd(1, model), endorse(2, model)])).toEqual([])
    const d = one([tagAdd(1, model), tagAdd(2, c1)])
    expect(d).toMatchObject({ state: 'pending', decided_by: 'contributor', quorum: { n: 1, add: 1 } })
    expect(d.support).toEqual({ model: { add: 1, remove: 0 }, contributor: { add: 1, remove: 0 } })
  })

  it('比例裁决的层换成编辑：只有贡献者表态 ⇒ 没有裁决；编辑按比例；维护者一人说了算', () => {
    const policy: EvidenceCommunityPolicy = { ...DEFAULT_COMMUNITY_POLICY, quorum: { ...DEFAULT_COMMUNITY_POLICY.quorum, tier: 'editor' } }
    expect(resolveAnnotations([tagAdd(1, c1), endorse(2, c2)], policy)).toEqual([])
    expect(one([tagAdd(1, c1), endorse(2, ed)], policy)).toMatchObject({ state: 'pending', decided_by: 'editor', quorum: { n: 1 } })
    expect(one([tagAdd(1, c1), endorse(2, ed), endorse(3, ed2)], policy)).toMatchObject({ state: 'accepted', decided_by: 'editor', quorum: { n: 2 } })
    expect(one([tagAdd(1, c1), endorse(2, ed), endorse(3, ed2), dispute(4, mt)], policy)).toMatchObject({ state: 'removed', decided_by: 'maintainer', quorum: null })
  })
})

describe('特征：同一个人多条只算最新', () => {
  it('时间晚的算；先后与数组里的次序无关', () => {
    const list = [tagAdd(1, c1), endorse(2, c2), dispute(3, c2), endorse(4, c2)]
    expect(one(list)).toMatchObject({ state: 'accepted', quorum: { n: 2, add: 2, challengers: 0 } })
    expect(one([...list].reverse())).toMatchObject({ state: 'accepted', quorum: { n: 2, add: 2, challengers: 0 } })
    expect(one([tagAdd(1, c1), endorse(2, c2), endorse(3, c2), dispute(4, c2)])).toMatchObject({ state: 'pending', quorum: { n: 1, add: 1, challengers: 1 } })
  })

  it('同一时刻的两条：编号按字符串比，大的算最新', () => {
    const same = (id: string, a: EvidenceAnnotation): EvidenceAnnotation => ({ ...a, id, at: '2026-10-05T00:00:00Z' })
    const base = tagAdd(1, c1)
    expect(one([base, same('b1', endorse(0, c2)), same('b2', dispute(0, c2))]).quorum).toMatchObject({ add: 1, challengers: 1 })
    expect(one([base, same('b2', dispute(0, c2)), same('b1', endorse(0, c2))]).quorum).toMatchObject({ add: 1, challengers: 1 })
    // 现状：是字符串序，不是数值序——'b9' 排在 'b10' 后面，所以 b9 那条算最新
    expect(one([base, same('b9', endorse(0, c2)), same('b10', dispute(0, c2))]).quorum).toMatchObject({ add: 2, challengers: 0 })
  })

  it('last_changed 取这一组里最晚的时刻（不算票的那几条也算进去）；reasons 去重、截到 200 字、最多 10 条', () => {
    const long = 'x'.repeat(250)
    const d = one([
      tagAdd(1, c1), endorse(2, c2), dispute(3, c3, TAG, '  same reason  '), dispute(4, c4, TAG, 'same reason'), dispute(5, c5, TAG, long),
      dispute(6, person('gh:20', 'contributor'), TAG, null), unsure(7, person('gh:21', 'contributor')),
    ])
    expect(d.last_changed).toBe('2026-10-07T00:00:00Z')
    expect(d.reasons).toEqual(['same reason', 'x'.repeat(200)])
    const crowd = one([tagAdd(1, c1), ...Array.from({ length: 12 }, (_, i) => dispute(2 + i, person(`gh:${100 + i}`, 'contributor'), TAG, `reason ${i}`))])
    expect(crowd.reasons).toEqual(Array.from({ length: 10 }, (_, i) => `reason ${i}`))
  })

  it('不成形的断言跳过；多个 subject 按作品键、subject 排序', () => {
    const other = { ...tagAdd(3, c1), work_id: 'doi:10.1000/a0', subject: 'tag:z' }
    const junk = [null, 'x', { ...tagAdd(4, c1), work_id: '' }, { ...tagAdd(5, c1), subject: '  ' }, { ...tagAdd(6, c1), by: null }] as unknown as EvidenceAnnotation[]
    const d = resolveAnnotations([...junk, tagAdd(1, c1), { ...tagAdd(2, c1), subject: 'tag:a' }, other, ann(7, c1, 'tag', 'set', TAG, { kind: 'tag', tag: 'ADHD' })])
    expect(d.map((x) => [x.work_id, x.subject])).toEqual([['doi:10.1000/a0', 'tag:z'], [W, 'tag:a'], [W, TAG]])
    // op 不在认得的五种里的那条不算立场，但时间照样进 last_changed
    expect(d[2]).toMatchObject({ quorum: { n: 1 }, last_changed: '2026-10-07T00:00:00Z' })
  })
})

describe('特征：标签的值与生效的那一条', () => {
  it('值取「最先出现的那个人」的最新立场：是带标签的断言就有值，是不带标签的认可就为 null', () => {
    expect(one([tagAdd(1, c1, 'ADHD'), tagAdd(2, c2, 'adhd')])).toMatchObject({ state: 'accepted', value: 'ADHD' })
    expect(one([tagAdd(2, c2, 'adhd'), tagAdd(1, c1, 'ADHD')])).toMatchObject({ state: 'accepted', value: 'adhd' })
    // 现状：c2 先提出、后来又补了一条不带值的认可 ⇒ 结论照样 accepted，值却读不出来
    expect(one([tagAdd(1, c2), tagAdd(2, c1), endorse(3, c2)])).toMatchObject({ state: 'accepted', value: null })
    // 全是反对时：第一个人用评议反对 ⇒ null；用「去掉标签」反对 ⇒ 有值
    expect(one([tagAdd(1, c1), tagRemove(4, c1), dispute(3, c2)])).toMatchObject({ state: 'rejected', value: 'ADHD' })
    expect(one([dispute(3, c2), tagAdd(1, c1), tagRemove(4, c1)])).toMatchObject({ state: 'rejected', value: null })
  })

  it('effective_id 是胜出一方里最晚的那条立场——也可以是一条不带值的认可', () => {
    expect(one([tagAdd(1, c1), tagAdd(2, c2)]).effective_id).toBe('a02')
    expect(one([tagAdd(1, c1), endorse(2, c2)]).effective_id).toBe('a02')
    expect(one([tagAdd(3, c1), endorse(2, c2)]).effective_id).toBe('a03')
  })
})

describe('特征：分面（单选）', () => {
  it('票多的值胜出；其余值的票算反对；alternatives 只在不止一个值时出现', () => {
    expect(one([facet(1, c1, 'rct'), facet(2, c2, 'rct')])).toMatchObject({ state: 'accepted', value: 'rct', effective_id: 'a02', issues: [] })
    expect('alternatives' in one([facet(1, c1, 'rct'), facet(2, c2, 'rct')])).toBe(false)
    const d = one([facet(1, c1, 'rct'), facet(2, c2, 'rct'), facet(3, c3, 'cohort'), facet(4, c4, 'cohort'), facet(5, c5, 'rct')])
    expect(d).toMatchObject({ state: 'disputed', value: 'rct', effective_id: 'a05', quorum: { n: 5, add: 3, remove: 2 }, alternatives: [{ value: 'rct', votes: 3 }, { value: 'cohort', votes: 2 }] })
    expect(d.support).toEqual({ contributor: { add: 5, remove: 0 } }) // support 记的是每人的立场（都是「加」），不分值
  })

  it('平票：字母序靠前的值胜出（与先后、与谁先提无关）', () => {
    const tie = one([facet(1, c1, 'rct'), facet(2, c2, 'cohort')])
    expect(tie).toMatchObject({ state: 'pending', value: 'cohort', effective_id: 'a02', quorum: { n: 1, add: 1, challengers: 1 }, alternatives: [{ value: 'cohort', votes: 1 }, { value: 'rct', votes: 1 }] })
    expect(one([facet(2, c2, 'cohort'), facet(1, c1, 'rct')]).value).toBe('cohort')
    expect(one([facet(1, c1, 'rct'), facet(2, c2, 'rct'), facet(3, c3, 'cohort'), facet(4, c4, 'cohort')])).toMatchObject({ state: 'disputed', value: 'cohort', quorum: { add: 2, remove: 2 } })
  })

  it('不带值的认可算给当前胜出的值——平票时也就算给了字母序靠前的那个', () => {
    const d = one([facet(1, c1, 'rct'), facet(2, c2, 'cohort'), endorse(3, c3, FACET)])
    // 现状：1 比 1 平票，加一条没说认可哪个值的认可 ⇒ cohort 以 2 比 1 accepted
    expect(d).toMatchObject({ state: 'accepted', value: 'cohort', effective_id: 'a02', quorum: { n: 2, add: 2, challengers: 1 }, alternatives: [{ value: 'cohort', votes: 2 }, { value: 'rct', votes: 1 }] })
    expect(one([facet(1, c1, 'rct'), endorse(2, c2, FACET)])).toMatchObject({ state: 'accepted', value: 'rct', effective_id: 'a01' })
  })

  it('最高层没有人带值表态 ⇒ 这条裁决整个不出现：编辑的认可、编辑的反对、贡献者全是反对都是这样', () => {
    const base = [facet(1, c1, 'rct'), facet(2, c2, 'rct')]
    expect(one(base).state).toBe('accepted')
    // 现状：贡献者已经 accepted 的研究设计，编辑一认可（或一反对）就从结果里消失；标签在同样的情形下是 confirmed / removed
    expect(resolveAnnotations([...base, endorse(3, ed, FACET)])).toEqual([])
    expect(resolveAnnotations([...base, dispute(3, ed, FACET)])).toEqual([])
    expect(resolveAnnotations([facet(1, c1, 'rct'), ann(2, c1, 'facet', 'remove', FACET, { kind: 'facet', facet: 'design', value: 'rct' }), dispute(3, c2, FACET)])).toEqual([])
    // 编辑自己带值提出 ⇒ confirmed；两个编辑提了不同的值 ⇒ disputed
    expect(one([...base, facet(3, ed, 'cohort')])).toMatchObject({ state: 'confirmed', decided_by: 'editor', value: 'cohort', quorum: null })
    expect(one([facet(1, ed, 'rct'), facet(2, ed2, 'cohort')])).toMatchObject({ state: 'disputed', decided_by: 'editor', value: 'cohort' })
  })

  it('缺出处：只看生效的那一条（胜出值里最晚带值的）；只有研究设计这个分面要出处', () => {
    expect(one([facet(1, c1, 'rct', null), facet(2, c2, 'rct')])).toMatchObject({ state: 'accepted', issues: [] })
    expect(one([facet(1, c1, 'rct'), facet(2, c2, 'rct', null)])).toMatchObject({ state: 'pending', issues: ['missing_locator'], effective_id: 'a02' })
    expect(one([facet(1, c1, 'rct'), facet(2, c2, 'rct', '   ')])).toMatchObject({ state: 'pending', issues: ['missing_locator'] })
    expect(one([facet(1, ed, 'rct', null)])).toMatchObject({ state: 'pending', decided_by: 'editor', issues: ['missing_locator'] })
    // 还没到 accepted 的不标缺出处
    expect(one([facet(1, c1, 'rct', null)])).toMatchObject({ state: 'pending', issues: [] })
    const pop = (n: number, by: EvidenceTagActor) => ann(n, by, 'facet', 'add', 'facet:population', { kind: 'facet', facet: 'population', value: 'adults' })
    expect(one([pop(1, c1), pop(2, c2)])).toMatchObject({ state: 'accepted', issues: [] })
  })
})

describe('特征：结果行——复录、核验档、issues 的先后', () => {
  it('一个人抄：pending + needs_re_extraction；这时缺出处不另报', () => {
    expect(one([row(1, c1)])).toMatchObject({ state: 'pending', verification: 'single', re_extractions: 0, issues: ['needs_re_extraction'], independence: null, value: null, effective_id: 'a01' })
    expect(one([row(1, c1, -0.42, '')]).issues).toEqual(['needs_re_extraction'])
  })

  it('盲复录一致 ⇒ accepted / double；这时缺出处 ⇒ pending + missing_locator（核验档仍是 double）', () => {
    expect(one([row(1, c1), reExtract(2, c2)])).toMatchObject({ state: 'accepted', verification: 'double', re_extractions: 1, issues: [] })
    expect(one([row(1, c1, -0.42, ''), reExtract(2, c2)])).toMatchObject({ state: 'pending', verification: 'double', re_extractions: 1, issues: ['missing_locator'] })
  })

  it('不算独立复录的三种：看过原值、提出的人自己复录、不带复录的认可（最后一种连票都不算）', () => {
    expect(one([row(1, c1), reExtract(2, c2, -0.42, true)])).toMatchObject({ state: 'pending', verification: 'single', re_extractions: 0, issues: ['needs_re_extraction'], quorum: { n: 2, add: 2 } })
    expect(one([row(1, c1), reExtract(2, c1)])).toMatchObject({ state: 'pending', verification: 'single', re_extractions: 0, issues: ['needs_re_extraction'], quorum: { n: 1, add: 1 } })
    const bare = one([row(1, c1), endorse(2, c2, ROW)])
    expect(bare).toMatchObject({ state: 'pending', verification: 'single', issues: ['needs_re_extraction'], quorum: { n: 1, add: 1 } })
    expect(bare.support).toEqual({ contributor: { add: 1, remove: 0 } })
    // 平台配置说不要求复录：不带复录的认可算票，一个人抄的也能 accepted
    const lax: EvidenceCommunityPolicy = { ...DEFAULT_COMMUNITY_POLICY, row: { ...DEFAULT_COMMUNITY_POLICY.row, require_re_extraction: false } }
    expect(one([row(1, c1), endorse(2, c2, ROW)], lax)).toMatchObject({ state: 'accepted', verification: 'single', issues: [], quorum: { n: 2, add: 2 } })
  })

  it('复录对不上：那一票变成反对，贡献者层一律 disputed（哪怕反对人数不够计票）', () => {
    const d = one([row(1, c1), reExtract(2, c2, -0.24, false, 'I read -0.24')])
    expect(d).toMatchObject({ state: 'disputed', verification: 'single', re_extractions: 0, issues: ['extraction_conflict'], quorum: { n: 1, add: 1, challengers: 1 }, reasons: ['I read -0.24'] })
    expect(d.support).toEqual({ contributor: { add: 1, remove: 1 } })
    // 两个人复录一致、一个人对不上：按票是 accepted，照样 disputed
    expect(one([row(1, c1), reExtract(2, c2), reExtract(3, c3), reExtract(4, c4, -0.24)])).toMatchObject({ state: 'disputed', verification: 'double', re_extractions: 2, issues: ['extraction_conflict'], quorum: { n: 3, add: 3, challengers: 1 } })
    // 提出的人后来把数改了：早先一致的复录按新数比，对不上
    expect(one([row(1, c1), reExtract(2, c2), row(3, c1, -0.24)])).toMatchObject({ state: 'disputed', issues: ['extraction_conflict'], effective_id: 'a03' })
  })

  it('编辑层：认可不必带复录 ⇒ confirmed / editor；编辑已表态时复录对不上只标记、不改状态', () => {
    expect(one([row(1, c1), endorse(2, ed, ROW)])).toMatchObject({ state: 'confirmed', decided_by: 'editor', verification: 'editor', issues: [], quorum: null })
    expect(one([row(1, ed)])).toMatchObject({ state: 'confirmed', verification: 'editor', effective_id: 'a01' })
    expect(one([row(1, c1), reExtract(2, c2, -0.24), endorse(3, ed, ROW)])).toMatchObject({ state: 'confirmed', verification: 'editor', issues: ['extraction_conflict'] })
    // 编辑自己的复录对不上 ⇒ 算编辑反对：removed，核验档回到 single
    expect(one([row(1, c1), reExtract(2, ed, -0.24)])).toMatchObject({ state: 'removed', decided_by: 'editor', verification: 'single', issues: ['extraction_conflict'] })
  })

  it('issues 的先后：extraction_conflict → needs_re_extraction → missing_locator；能同时出现的只有头尾两样', () => {
    // 编辑认可 + 贡献者复录对不上 + 行没写出处
    expect(one([row(1, c1, -0.42, ''), reExtract(2, c2, -0.24), endorse(3, ed, ROW)])).toMatchObject({ state: 'pending', verification: 'editor', issues: ['extraction_conflict', 'missing_locator'] })
    // 对不上 ⇒ disputed，所以既不标「要复录」也不标「缺出处」
    expect(one([row(1, c1, -0.42, ''), reExtract(2, c2, -0.24)]).issues).toEqual(['extraction_conflict'])
    // 要复录 ⇒ pending，所以不标缺出处（见上）；编辑确认的行缺出处 ⇒ 只这一样
    expect(one([row(1, c1, -0.42, ''), endorse(2, ed, ROW)])).toMatchObject({ state: 'pending', issues: ['missing_locator'] })
  })

  it('同一行两个人各提一份、数不一样：都算认可票，内容以最晚提的那份为准', () => {
    // 现状：两份数字不同的提交互相算作支持（没有人复录）⇒ 2 票、要复录
    const d = one([row(1, c1, -0.42), row(2, c2, -0.24)])
    expect(d).toMatchObject({ state: 'pending', verification: 'single', issues: ['needs_re_extraction'], effective_id: 'a02', quorum: { n: 2, add: 2, challengers: 0 } })
    // 第三个人照最晚那份复录一致 ⇒ accepted
    expect(one([row(1, c1, -0.42), row(2, c2, -0.24), reExtract(3, c3, -0.24)])).toMatchObject({ state: 'accepted', verification: 'double', effective_id: 'a02', quorum: { n: 3, add: 3 } })
  })

  it('只有一条「去掉这一行」：没有提出的内容可比，带复录的认可一律算对不上', () => {
    const d = one([ann(1, c1, 'row', 'remove', ROW, rowPayload(-0.42)), reExtract(2, c2)])
    expect(d).toMatchObject({ state: 'disputed', verification: 'single', effective_id: null, issues: ['extraction_conflict'], quorum: { n: 2, add: 0, remove: 2 } })
  })

  it('独立性：只收编辑层的，取最晚的一条；不影响计票', () => {
    const ind = (n: number, by: EvidenceTagActor, study: string) =>
      ann(n, by, 'independence', 'set', ROW, { kind: 'independence', study_id: study, dependence_id: study, independence_verified: true, note: null })
    const d = one([row(1, c1), ind(2, ed, 'nct:1'), ind(4, ed2, 'nct:3'), ind(3, mt, 'nct:2'), ind(5, c2, 'nct:9')])
    expect(d.independence).toEqual({ study_id: 'nct:3', dependence_id: 'nct:3', independence_verified: true })
    expect(d).toMatchObject({ state: 'pending', decided_by: 'contributor', quorum: { n: 1 }, last_changed: '2026-10-05T00:00:00Z' })
    expect(resolveAnnotations([ind(1, ed, 'nct:1')])).toEqual([])
  })

  it('独立性：策略没写这一档门槛时，照样只收编辑层的（贡献者的不收）', () => {
    const ind = (n: number, by: EvidenceTagActor, study: string) =>
      ann(n, by, 'independence', 'set', ROW, { kind: 'independence', study_id: study, dependence_id: study, independence_verified: true, note: null })
    // min_tier 的三项都可以不写；这里只留另外两项
    const { independence: _dropped, ...others } = DEFAULT_COMMUNITY_POLICY.min_tier
    const policy: EvidenceCommunityPolicy = { ...DEFAULT_COMMUNITY_POLICY, min_tier: others }
    expect(policy.min_tier.independence).toBeUndefined()
    expect(one([row(1, c1), ind(2, c2, 'nct:9')], policy).independence).toBeNull()
    expect(one([row(1, c1), ind(2, ed, 'nct:1'), ind(3, c2, 'nct:9')], policy).independence).toEqual({ study_id: 'nct:1', dependence_id: 'nct:1', independence_verified: true })
  })
})

describe('特征：载荷与种类对不上的断言', () => {
  it('对行的认可带的不是评议载荷 ⇒ 当作没带复录（不算票）；独立性断言带的不是独立性载荷 ⇒ 不收；行没有语境 ⇒ 当作没写出处', () => {
    const odd = one([row(1, c1), ann(2, c2, 'review', 'endorse', ROW, { kind: 'tag', tag: 'x' })])
    expect(odd).toMatchObject({ state: 'pending', issues: ['needs_re_extraction'], quorum: { n: 1, add: 1 } })
    const ind = one([row(1, c1), ann(2, ed, 'independence', 'set', ROW, { kind: 'review', reason: null })])
    expect(ind).toMatchObject({ independence: null, decided_by: 'contributor' })
    const bare = { kind: 'row', effect: null, direction: null } as unknown as EvidenceAnnotation['payload']
    expect(one([ann(1, ed, 'row', 'add', ROW, bare)])).toMatchObject({ state: 'pending', verification: 'editor', issues: ['missing_locator'] })
  })
})

describe('特征：有最低层级的种类（绑定、评级）', () => {
  const bind = (n: number, by: EvidenceTagActor, op: 'add' | 'remove' = 'add') => ann(n, by, 'binding', op, 'binding:adhd', { kind: 'binding', topic: { id: 'openalex:T1', display_name: 'ADHD' } })
  it('层级不够的提出不算；够的照编辑层规则；层级不够的人的评议照样计在 support 里', () => {
    expect(resolveAnnotations([bind(1, c1)])).toEqual([])
    expect(one([bind(1, ed)])).toMatchObject({ kind: 'binding', state: 'confirmed', decided_by: 'editor', value: null, verification: null, effective_id: 'a01' })
    expect(one([bind(1, ed), bind(2, ed2, 'remove')])).toMatchObject({ state: 'disputed' })
    expect(one([bind(1, ed), bind(2, mt, 'remove')])).toMatchObject({ state: 'removed', decided_by: 'maintainer' })
    const d = one([bind(1, ed), dispute(2, c1, 'binding:adhd'), bind(3, c2, 'remove')])
    expect(d).toMatchObject({ state: 'confirmed', decided_by: 'editor' })
    expect(d.support).toEqual({ editor: { add: 1, remove: 0 }, contributor: { add: 0, remove: 1 } })
    // 平台把门槛放到贡献者：按比例
    const open: EvidenceCommunityPolicy = { ...DEFAULT_COMMUNITY_POLICY, min_tier: { ...DEFAULT_COMMUNITY_POLICY.min_tier, binding: 'contributor' } }
    expect(one([bind(1, c1), bind(2, c2)], open)).toMatchObject({ state: 'accepted', decided_by: 'contributor', quorum: { n: 2 } })
  })
})
