/**
 * 裁决规则的行为测试（走公开入口）：编辑核过的数字换不掉、改数要写理由、数字不同不算互相支持、换行号打不掉编辑核过的、
 * 以「不认可」带复录只标冲突、容差线上算一致、模型不影响人的结论；分面与绑定的认可算给当时那个值，结论指到提出内容的那一条。
 * 每条规则都把几种先后写出来，并把同一批断言打乱次序再裁决一遍——结论只看时刻，不看交进来的次序。
 */
import { DEFAULT_COMMUNITY_POLICY, matchReExtraction, reconcileRows, resolveAnnotations } from '../src/community'
import type { EvidenceAnnotation, EvidenceCommunityDecision, EvidenceCommunityPolicy, EvidenceTagActor } from '../src/types'

const W = 'doi:10.1000/w1'
const person = (id: string, tier: EvidenceTagActor['tier']): EvidenceTagActor => ({ kind: 'person', id, tier })
const c1 = person('gh:1', 'contributor'); const c2 = person('gh:2', 'contributor'); const c3 = person('gh:3', 'contributor'); const c4 = person('gh:4', 'contributor')
const ed = person('gh:9', 'editor'); const ed2 = person('gh:10', 'editor'); const mt = person('gh:11', 'maintainer')
const model = (id = 'm1'): EvidenceTagActor => ({ kind: 'model', id, tier: 'model', model_version: '1' })

/** 一条断言；第 n 天发出，编号也是 n */
const ann = (n: number, by: EvidenceTagActor, kind: EvidenceAnnotation['kind'], op: EvidenceAnnotation['op'], subject: string, payload: EvidenceAnnotation['payload'], note: string | null = null): EvidenceAnnotation =>
  ({ id: `a${String(n).padStart(2, '0')}`, at: `2026-10-${String(n).padStart(2, '0')}T00:00:00Z`, work_id: W, kind, op, subject, by, payload, note, source: {}, supersedes: null })
/** 裁决一条，并核对：交进来的次序倒过来、转半圈，结论逐字相同 */
const one = (list: EvidenceAnnotation[], policy: EvidenceCommunityPolicy = DEFAULT_COMMUNITY_POLICY): EvidenceCommunityDecision => {
  const d = resolveAnnotations(list, policy)
  expect(d).toHaveLength(1)
  const half = Math.ceil(list.length / 2)
  for (const again of [[...list].reverse(), [...list.slice(half), ...list.slice(0, half)]]) {
    const other = resolveAnnotations(again, policy)[0]!
    expect({ ...other, reasons: [...other.reasons].sort() }).toEqual({ ...d[0]!, reasons: [...d[0]!.reasons].sort() })
  }
  return d[0]!
}

const ROW = 'row:o1'
const input = (value: number, rowId = 'o1') => ({
  kind: 'row' as const,
  context: { row_id: rowId, outcome: 'ADHD-RS', comparison: 'mph vs placebo', population: 'adults', timepoint: '8 weeks', unit: 'points', analysis: 'unadjusted', kind: 'continuous' as const, locator: 'Table 2' },
  effect: { metric: 'smd' as const, value, ci_low: value - 0.3, ci_high: value + 0.3, n: 212, p_value: 0.004, higher_is_better: false },
  direction: null,
})
const row = (n: number, by: EvidenceTagActor, value: number, note: string | null = null) => ann(n, by, 'row', 'add', ROW, input(value), note)
const review = (n: number, by: EvidenceTagActor, op: 'endorse' | 'dispute' | 'unsure', subject = ROW, value?: number) =>
  ann(n, by, 'review', op, subject, { kind: 'review', reason: null, ...(value === undefined ? {} : { re_extraction: { effect: input(value).effect, direction: null }, peeked: false }) })

// @spec SMV-ROW-010
describe('编辑核过的数字，低一层的人换不掉', () => {
  const kept = (id: string) => ({ state: 'confirmed', decided_by: 'editor', verification: 'editor', effective_id: id, issues: ['extraction_conflict'] })
  it('贡献者提 → 编辑认可 → 另一位贡献者再提不同的数：仍是编辑认可的那份', () => {
    expect(one([row(1, c1, -0.42), review(2, ed, 'endorse'), row(3, c2, -0.24)])).toMatchObject({ ...kept('a01'), support: { editor: { add: 1, remove: 0 }, contributor: { add: 1, remove: 1 } } })
  })
  it('编辑带着对得上的复录认可、编辑自己提出：同样换不掉；提出的人自己改数也一样', () => {
    expect(one([row(1, c1, -0.42), review(2, ed, 'endorse', ROW, -0.42), row(3, c2, -0.24)])).toMatchObject(kept('a01'))
    expect(one([row(1, ed, -0.42), row(2, c1, -0.24)])).toMatchObject(kept('a01'))
    expect(one([row(1, c1, -0.42), review(2, ed, 'endorse'), row(3, c1, -0.24)])).toMatchObject(kept('a01'))
  })
  it('后来又有人附和新数、编辑又点一次认可：都换不掉', () => {
    expect(one([row(1, c1, -0.42), review(2, ed, 'endorse'), row(3, c2, -0.24), review(4, c3, 'endorse', ROW, -0.24)])).toMatchObject(kept('a01'))
    expect(one([row(1, c1, -0.42), review(2, ed, 'endorse'), row(3, c2, -0.24), review(4, ed, 'endorse')])).toMatchObject(kept('a01'))
    expect(one([row(1, c1, -0.42), review(2, ed, 'endorse'), row(3, c2, -0.24), review(4, ed2, 'endorse')])).toMatchObject(kept('a01'))
  })
  it('认可时已有几份提议：核的是那一刻生效的（最新的）那份', () => {
    expect(one([row(1, c1, -0.42), row(2, c2, -0.24), review(3, ed, 'endorse'), row(4, c3, -0.6)])).toMatchObject(kept('a02'))
  })
  it('认可在提出之前：那一刻没有生效的内容，不算核过', () => {
    expect(one([review(1, ed, 'endorse'), row(2, c1, -0.42)])).toMatchObject({ state: 'pending', decided_by: 'contributor', verification: 'single', effective_id: 'a02' })
  })
  it('附的复录对不上的认可不算核过：之后贡献者改成他抄的那个数，才按他核过的算，再来的人换不掉', () => {
    expect(one([row(1, c1, -0.42), review(2, ed, 'endorse', ROW, -0.24)])).toMatchObject({ state: 'removed', issues: ['extraction_conflict'] })
    expect(one([row(1, c1, -0.42), review(2, ed, 'endorse', ROW, -0.24), row(3, c1, -0.24)])).toMatchObject({ state: 'confirmed', verification: 'editor', effective_id: 'a03', issues: [] })
    expect(one([row(1, c1, -0.42), review(2, ed, 'endorse', ROW, -0.24), row(3, c1, -0.24), row(4, c2, -0.6)])).toMatchObject(kept('a03'))
  })
  it('维护者核过的，编辑写了理由也换不掉', () => {
    expect(one([row(1, c1, -0.42), review(2, mt, 'endorse'), row(3, ed, -0.24, 'typo in the table')])).toMatchObject({ state: 'confirmed', decided_by: 'maintainer', effective_id: 'a01', issues: ['extraction_conflict'] })
  })
  it('编辑收回认可（改成不确定）：回到贡献者一层，按还站得住的最新提议算', () => {
    const d = one([row(1, c1, -0.42), review(2, ed, 'endorse'), row(3, c2, -0.24), review(4, ed, 'unsure')])
    expect(d).toMatchObject({ state: 'disputed', decided_by: 'contributor', effective_id: 'a03', issues: ['extraction_conflict'] })
    // 编辑收回自己提的数：没人再主张它，不拿它去比别人的
    expect(one([row(1, c1, -0.42), row(2, ed, -0.24), review(3, ed, 'unsure')])).toMatchObject({ state: 'pending', decided_by: 'contributor', effective_id: 'a01', issues: ['needs_re_extraction'] })
    // 另一位编辑还认可着：不受影响
    expect(one([row(1, c1, -0.42), review(2, ed, 'endorse'), review(3, ed2, 'endorse'), row(4, c2, -0.24), review(5, ed, 'unsure')])).toMatchObject(kept('a01'))
  })
})

// @spec SMV-ROW-010, SMV-ROW-012
describe('改数的编辑又收回：先前编辑核过的那份恢复，低一层的人仍换不掉', () => {
  const back = { state: 'confirmed', decided_by: 'editor', verification: 'editor', effective_id: 'a01' }
  it('先前那位是自己提的、或只点了认可，都一样', () => {
    const own = [row(1, ed, -0.42), row(2, ed2, -0.24, 'corrected'), review(3, ed2, 'unsure')]
    expect(one(own)).toMatchObject({ ...back, issues: [] })
    expect(one([...own, row(4, c2, -0.6)])).toMatchObject({ ...back, issues: ['extraction_conflict'] })
    const bare = [row(1, c1, -0.42), review(2, ed, 'endorse'), row(3, ed2, -0.24, 'corrected'), review(4, ed2, 'unsure')]
    expect(one([...bare, row(5, c2, -0.6)])).toMatchObject({ ...back, issues: ['extraction_conflict'] })
  })
  it('接连改了两次：收回最后一次，退到前一次；前一次的人也收回了，再往前退', () => {
    const ed3 = person('gh:12', 'editor')
    const twice = [row(1, ed, -0.42), row(2, ed2, -0.24, 'corrected'), row(3, ed3, -0.6, 'corrected again')]
    expect(one(twice)).toMatchObject({ effective_id: 'a03', support: { editor: { add: 1, remove: 0 } } })
    expect(one([...twice, review(4, ed3, 'unsure')])).toMatchObject({ state: 'confirmed', effective_id: 'a02', support: { editor: { add: 1, remove: 0 } } })
    expect(one([...twice, review(4, ed2, 'unsure'), review(5, ed3, 'unsure'), row(6, c1, -0.9)])).toMatchObject({ state: 'confirmed', effective_id: 'a01' })
  })
})

// @spec SMV-ROW-012
describe('没写理由不换：绕不开', () => {
  it('维护者在场时编辑没写理由提了不同的数，维护者收回之后也不生效', () => {
    const list = [row(1, c1, -0.42), review(2, ed, 'endorse'), review(3, mt, 'endorse'), row(4, ed2, -0.24), review(5, mt, 'unsure')]
    expect(one(list)).toMatchObject({ state: 'confirmed', decided_by: 'editor', effective_id: 'a01', issues: ['extraction_conflict'] })
    // 写了理由的：维护者在场时换不掉他核过的，维护者收回之后才轮到
    const noted = [...list.slice(0, 3), row(4, ed2, -0.24, 'corrected')]
    expect(one(noted)).toMatchObject({ decided_by: 'maintainer', effective_id: 'a01' })
    expect(one([...noted, list[4]!])).toMatchObject({ state: 'confirmed', decided_by: 'editor', effective_id: 'a04' })
  })
  it('容差以内一点一点挪也不行：没写理由，生效的仍是原来那份，也不算冲突', () => {
    expect(one([row(1, ed, 0.42), row(2, ed, 0.424), row(3, ed, 0.428)])).toMatchObject({ state: 'confirmed', effective_id: 'a01', issues: ['extraction_conflict'] })
    expect(one([row(1, ed, 0.42), row(2, ed2, 0.424)])).toMatchObject({ state: 'confirmed', effective_id: 'a01', issues: [], support: { editor: { add: 2, remove: 0 } } })
  })
  it('数字一样、换了结局名：没写理由不换；写了才换', () => {
    const moved = (n: number, note: string | null) => ann(n, ed2, 'row', 'add', ROW, { ...input(-0.42), context: { ...input(-0.42).context, outcome: 'CGI' } }, note)
    expect(one([row(1, ed, -0.42), moved(2, null)])).toMatchObject({ state: 'confirmed', effective_id: 'a01', issues: [] })
    expect(one([row(1, ed, -0.42), moved(2, 'wrong outcome')])).toMatchObject({ state: 'confirmed', effective_id: 'a02', issues: [] })
  })
})

// @spec SMV-ROW-010, SMV-ROW-011
describe('内容残缺的行', () => {
  it.each<[string, Record<string, unknown>]>([['区间缺键', { ci_low: undefined, ci_high: undefined }], ['区间是无穷大', { ci_high: Infinity }]])('%s：自己与自己不算冲突', (_name, over) => {
    const odd = (n: number, by: EvidenceTagActor) => ann(n, by, 'row', 'add', ROW, { ...input(-0.42), effect: { ...input(-0.42).effect, ...over } })
    expect(one([odd(1, c1)])).toMatchObject({ state: 'pending', issues: ['needs_re_extraction'], quorum: { n: 1, add: 1 } })
    expect(one([odd(1, ed)])).toMatchObject({ state: 'confirmed', issues: [] })
    expect(one([odd(1, c1), review(2, ed, 'endorse')])).toMatchObject({ state: 'confirmed', issues: [] })
  })
  it('缺键与写成 null 是一回事', () => {
    const { ci_low: _low, ...rest } = input(-0.42).effect
    expect(matchReExtraction({ effect: rest as never, direction: null }, { effect: { ...rest, ci_low: null }, direction: null })).toEqual({ match: true, diffs: [] })
  })
  it('评议没有载荷也不抛', () => {
    expect(one([row(1, c1, -0.42), { ...review(2, c2, 'unsure'), payload: undefined as never }])).toMatchObject({ state: 'pending', quorum: { unsure: 1 } })
  })
})

// @spec SMV-ROW-011
describe('两位贡献者对同一行提出不同的数字', () => {
  it('有争议、标抄录冲突，不算互相支持', () => {
    expect(one([row(1, c1, -0.42), row(2, c2, -0.24)])).toMatchObject({ state: 'disputed', verification: 'single', effective_id: 'a02', issues: ['extraction_conflict'], quorum: { add: 1, challengers: 1 }, support: { contributor: { add: 1, remove: 1 } } })
    expect(one([row(1, c1, -0.42), row(2, c2, -0.24), review(3, c3, 'endorse', ROW, -0.24)])).toMatchObject({ state: 'disputed', issues: ['extraction_conflict'] })
  })
  it('数字对得上：算一票，不算盲复录；提过这一行的人再「复录」也不算', () => {
    expect(one([row(1, c1, -0.42), row(2, c2, -0.421)])).toMatchObject({ state: 'pending', verification: 'single', re_extractions: 0, issues: ['needs_re_extraction'], quorum: { n: 2, add: 2 } })
    expect(one([row(1, c1, -0.42), row(2, c2, -0.42), review(3, c1, 'endorse', ROW, -0.42)])).toMatchObject({ state: 'pending', re_extractions: 0 })
  })
  it('同一个人改自己的数字不算冲突；改口去认可别人的数，自己原先那份就不再主张', () => {
    expect(one([row(1, c1, -0.42), row(2, c1, -0.24)])).toMatchObject({ state: 'pending', effective_id: 'a02', issues: ['needs_re_extraction'], quorum: { n: 1 } })
    expect(one([row(1, c1, -0.42), row(2, c2, -0.24), review(3, c2, 'unsure')])).toMatchObject({ state: 'pending', effective_id: 'a01', issues: ['needs_re_extraction'] })
    expect(one([row(1, c1, -0.42), row(2, c2, -0.24), review(3, c2, 'endorse', ROW, -0.42)])).toMatchObject({ state: 'pending', effective_id: 'a01', issues: ['needs_re_extraction'], quorum: { n: 2, add: 2 } })
  })
  it('提出的人再对这一行光点一下认可：自己那一票还在', () => {
    expect(one([row(1, c1, -0.42), row(2, c2, -0.24), review(3, c2, 'endorse')])).toMatchObject({ effective_id: 'a02', support: { contributor: { add: 1, remove: 1 } } })
    expect(one([row(1, c1, -0.42), review(2, c1, 'endorse')])).toMatchObject({ state: 'pending', quorum: { n: 1, add: 1 } })
  })
  it('平台不要求复录时，光点的认可只算给他认可的那份数字，提出的人改了数就不跟着走', () => {
    const lax: EvidenceCommunityPolicy = { ...DEFAULT_COMMUNITY_POLICY, row: { ...DEFAULT_COMMUNITY_POLICY.row, require_re_extraction: false } }
    expect(one([row(1, c1, -0.42), review(2, c2, 'endorse')], lax)).toMatchObject({ state: 'accepted', quorum: { n: 2 } })
    expect(one([row(1, c1, -0.42), review(2, c2, 'endorse'), row(3, c1, -0.24)], lax)).toMatchObject({ state: 'pending', effective_id: 'a03', quorum: { n: 1 } })
  })
})

// @spec SMV-ROW-012
describe('编辑改已经核过的数字', () => {
  it('写了理由：换成他的数，先前编辑的认可不再计票；自己改自己的也一样', () => {
    expect(one([row(1, c1, -0.42), review(2, ed, 'endorse'), row(3, ed2, -0.24, 'Table 2 was corrected')])).toMatchObject({ state: 'confirmed', effective_id: 'a03', issues: [], support: { editor: { add: 1, remove: 0 }, contributor: { add: 0, remove: 1 } } })
    expect(one([row(1, ed, -0.42), row(2, ed2, -0.24, 'Table 2 was corrected')])).toMatchObject({ state: 'confirmed', effective_id: 'a02', issues: [], support: { editor: { add: 1, remove: 0 } } })
    expect(one([row(1, ed, -0.42), row(2, ed, -0.24, 'my typo')])).toMatchObject({ state: 'confirmed', effective_id: 'a02', issues: [] })
  })
  it.each([[null], ['   ']])('没写理由（note = %j）：数字不换，标抄录冲突，编辑这一层的结论保持', (note) => {
    for (const second of [ed, ed2, mt]) {
      expect(one([row(1, c1, -0.42), review(2, ed, 'endorse'), row(3, second, -0.24, note)])).toMatchObject({ state: 'confirmed', decided_by: 'editor', effective_id: 'a01', issues: ['extraction_conflict'], support: { editor: { add: 1, remove: 0 } } })
    }
  })
  it('没写理由的那次之后光点一下认可，冲突仍标着', () => {
    expect(one([row(1, ed, -0.42), row(2, ed2, -0.24), review(3, ed2, 'endorse')])).toMatchObject({ state: 'confirmed', effective_id: 'a01', issues: ['extraction_conflict'] })
  })
  it('数字对得上、只补别的（如出处）：不用写理由就换上；之前没有编辑核过：也不用', () => {
    const noLocator = { ...input(-0.42), context: { ...input(-0.42).context, locator: '' } }
    expect(one([ann(1, ed, 'row', 'add', ROW, noLocator)])).toMatchObject({ state: 'pending', issues: ['missing_locator'] })
    expect(one([ann(1, ed, 'row', 'add', ROW, noLocator), row(2, ed2, -0.42)])).toMatchObject({ state: 'confirmed', effective_id: 'a02', issues: [] })
    expect(one([row(1, c1, -0.42), row(2, ed, -0.24)])).toMatchObject({ state: 'confirmed', effective_id: 'a02', issues: ['extraction_conflict'] })
  })
  it('原先核过的人收回之后，被挡下的那次提交开始算数', () => {
    expect(one([row(1, ed, -0.42), row(2, ed2, -0.24), review(3, ed, 'unsure')])).toMatchObject({ state: 'confirmed', effective_id: 'a02', issues: [] })
  })
})

const LAX: EvidenceCommunityPolicy = { ...DEFAULT_COMMUNITY_POLICY, row: { ...DEFAULT_COMMUNITY_POLICY.row, require_re_extraction: false } }
const about = (n: number, by: EvidenceTagActor, outcome: string, value: number, note: string | null = null) =>
  ann(n, by, 'row', 'add', ROW, { ...input(value), context: { ...input(value).context, outcome } }, note)

// @spec SMV-ROW-010, SMV-ROW-012
describe('维护者改过数之后', () => {
  const start = [row(1, ed, -0.42), row(2, mt, -0.24, 'corrected')]
  it('编辑没写理由再提别的数，不趁维护者收回时生效；写了理由的才轮到', () => {
    expect(one([...start, row(3, ed2, -0.6), review(4, mt, 'unsure')])).toMatchObject({ state: 'confirmed', decided_by: 'editor', effective_id: 'a01', issues: ['extraction_conflict'] })
    expect(one([...start, row(3, ed, -0.6), review(4, mt, 'unsure')])).toMatchObject({ effective_id: 'a01', issues: ['extraction_conflict'] })
    expect(one([...start, row(3, ed2, -0.6, 'reread'), review(4, mt, 'unsure')])).toMatchObject({ state: 'confirmed', effective_id: 'a03' })
  })
  it('编辑提的与维护者改成的一样：算认可维护者那份，不标冲突；维护者收回后仍按那份', () => {
    expect(one([...start, row(3, ed2, -0.24)])).toMatchObject({ decided_by: 'maintainer', effective_id: 'a02', issues: [] })
    expect(one([...start, row(3, ed2, -0.24), review(4, mt, 'unsure')])).toMatchObject({ state: 'confirmed', decided_by: 'editor', effective_id: 'a02', issues: [] })
  })
})

// @spec SMV-ROW-010
it('提出之前的认可，带着复录也不算：复录只有数字，那时还不知道这一行说的是哪个结局', () => {
  expect(one([review(1, ed, 'endorse', ROW, -0.42), row(2, c1, -0.42)])).toMatchObject({
    state: 'pending', decided_by: 'contributor', verification: 'single', re_extractions: 0, effective_id: 'a02', support: { contributor: { add: 1, remove: 0 } },
  })
  expect(one([review(1, c2, 'endorse', ROW, -0.42), row(2, c1, -0.42)])).toMatchObject({ state: 'pending', verification: 'single', re_extractions: 0, quorum: { n: 1 } })
})

// @spec SMV-ROW-011
it('平台不要求复录时，收回了自己那份的人再光点认可，认的是当时生效的别人那份，不把自己撤回的数字带回来', () => {
  expect(one([row(1, c1, -0.42), row(2, c2, -0.24), review(3, c2, 'unsure'), review(4, c2, 'endorse')], LAX))
    .toMatchObject({ state: 'accepted', effective_id: 'a01', issues: [], quorum: { n: 2, add: 2 } })
  expect(one([row(1, c1, -0.42), row(2, c2, -0.24), review(3, c2, 'endorse')], LAX)).toMatchObject({ state: 'disputed', effective_id: 'a02' })
})

// @spec SMV-ROW-012
describe('换了结局，给旧结局的认可不跟着走', () => {
  it('编辑写理由换了结局、数字不变：先前编辑的认可不再计票；只差大小写与空格的不算换', () => {
    expect(one([about(1, ed, 'ADHD-RS', -0.42), about(2, ed2, 'sleep', -0.42, 'different outcome')])).toMatchObject({ state: 'confirmed', effective_id: 'a02', support: { editor: { add: 1, remove: 0 } } })
    expect(one([about(1, ed, 'ADHD-RS', -0.42), about(2, ed2, 'adhd-rs ', -0.42, 'tidy')])).toMatchObject({ effective_id: 'a02', support: { editor: { add: 2, remove: 0 } } })
  })
  it('贡献者自己换了结局：别人先前盲抄的复录与光点的认可都要重来', () => {
    const list = [about(1, c1, 'ADHD-RS', -0.42), review(2, c2, 'endorse', ROW, -0.42)]
    expect(one(list)).toMatchObject({ state: 'accepted', verification: 'double' })
    expect(one([...list, about(3, c1, 'sleep', -0.42)])).toMatchObject({ state: 'pending', verification: 'single', re_extractions: 0, effective_id: 'a03', quorum: { n: 1 } })
    expect(one([about(1, c1, 'ADHD-RS', -0.42), review(2, c2, 'endorse'), about(3, c1, 'sleep', -0.42)], LAX)).toMatchObject({ state: 'pending', quorum: { n: 1 } })
  })
})

// @spec SMV-ROW-012
describe('编辑没写理由、数字一样却换了结局', () => {
  it('不换、不标冲突，也不当成对旧结局的认可；原先核过的人收回之后才轮到他那份', () => {
    const list = [about(1, ed, 'ADHD-RS', -0.42), about(2, ed2, 'sleep', -0.42)]
    expect(one(list)).toMatchObject({ state: 'confirmed', effective_id: 'a01', issues: [], support: { editor: { add: 1, remove: 0 } } })
    expect(one([...list, review(3, ed, 'unsure')])).toMatchObject({ state: 'confirmed', effective_id: 'a02', support: { editor: { add: 1, remove: 0 } } })
  })
  it('只有维护者核过旧结局：维护者收回之后，生效的是编辑自己提的那份，不是维护者那份', () => {
    const list = [about(1, mt, 'ADHD-RS', -0.42), about(2, ed, 'sleep', -0.42)]
    expect(one(list)).toMatchObject({ decided_by: 'maintainer', effective_id: 'a01' })
    expect(one([...list, review(3, mt, 'unsure')])).toMatchObject({ state: 'confirmed', decided_by: 'editor', effective_id: 'a02' })
  })
})

// @spec SMV-ROW-012
it('写了理由改数、差在相对容差边上：先前的认可算不算取代，以新的那份为准比，与计票同一个方向', () => {
  const wide = (n: number, by: EvidenceTagActor, value: number, note: string | null = null) =>
    ann(n, by, 'row', 'add', ROW, { ...input(value), effect: { ...input(value).effect, ci_low: 1, ci_high: 3 } }, note)
  const clean = { state: 'confirmed', effective_id: 'a02', issues: [] }
  expect(one([wide(1, ed, 2.01002), wide(2, ed2, 2, 'correction')])).toMatchObject({ ...clean, support: { editor: { add: 1, remove: 0 } } })
  expect(one([wide(1, ed, 2), wide(2, ed2, 2.01002, 'correction')])).toMatchObject({ ...clean, support: { editor: { add: 2, remove: 0 } } })
})

// @spec SMV-ROW-010, SMV-ROW-012
describe('先前的表态与新数字：判取代与计票看同一个数', () => {
  const wide = (value: number) => ({ ...input(value), effect: { ...input(value).effect, ci_low: 1, ci_high: 3 } })
  const extracted = (n: number, by: EvidenceTagActor, value: number) =>
    ann(n, by, 'review', 'endorse', ROW, { kind: 'review', reason: null, re_extraction: { effect: wide(value).effect, direction: null }, peeked: false })
  it('第二位编辑认可时自己写的数与新数对不上：他那份被取代，不变成反对票', () => {
    const [first, last] = [ann(1, ed, 'row', 'add', ROW, wide(2)), ann(3, mt, 'row', 'add', ROW, wide(2.01002), 'correction')]
    const ed3 = person('gh:12', 'editor')
    for (const second of [ann(2, ed2, 'row', 'add', ROW, wide(1.991)), extracted(2, ed2, 1.991)]) {
      expect(one([first, second, last])).toMatchObject({ state: 'confirmed', effective_id: 'a03', issues: [], support: { editor: { add: 1, remove: 0 }, maintainer: { add: 1, remove: 0 } } })
      expect(one([first, second, { ...last, by: ed3 }])).toMatchObject({ state: 'confirmed', effective_id: 'a03', issues: [], support: { editor: { add: 2, remove: 0 } } })
    }
  })
  it('已被取代的复录不因为后来的数又接近而复活：改数的人收回，照样退回他改之前那份', () => {
    const [ed3, ed4] = [person('gh:12', 'editor'), person('gh:13', 'editor')]
    const add = (n: number, by: EvidenceTagActor, value: number, note: string | null = null) => ann(n, by, 'row', 'add', ROW, wide(value), note)
    const list = [add(1, ed, 2), extracted(2, ed2, 2), add(3, ed3, 2.03, 'reread'), add(4, ed4, 2.009, 'reread')]
    expect(one(list)).toMatchObject({ state: 'confirmed', effective_id: 'a04', support: { editor: { add: 1, remove: 0 } } })
    expect(one([...list, review(5, ed4, 'unsure')])).toMatchObject({ state: 'confirmed', effective_id: 'a03', support: { editor: { add: 1, remove: 0 } } })
  })
  it('改数只取代了其中一位的认可：改的人收回，那一票也还回来', () => {
    const list = [ann(1, ed, 'row', 'add', ROW, wide(2)), extracted(2, ed2, 1.991), ann(3, person('gh:12', 'editor'), 'row', 'add', ROW, wide(2.01002), 'reread')]
    expect(one(list.slice(0, 2))).toMatchObject({ effective_id: 'a01', support: { editor: { add: 2, remove: 0 } } })
    expect(one([...list, review(4, person('gh:12', 'editor'), 'unsure')])).toMatchObject({ state: 'confirmed', effective_id: 'a01', support: { editor: { add: 2, remove: 0 } } })
  })
  it('他那份在前一次改数里站得住、后一次才被取代：后一次收回，也还回来', () => {
    const [ed3, ed4] = [person('gh:12', 'editor'), person('gh:13', 'editor')]
    const add = (n: number, by: EvidenceTagActor, value: number, note: string | null = null) => ann(n, by, 'row', 'add', ROW, wide(value), note)
    const list = [add(1, ed, 1.991), add(2, ed3, 2, 'reread'), add(3, ed4, 2.01002, 'reread')]
    expect(one(list.slice(0, 2))).toMatchObject({ effective_id: 'a02', support: { editor: { add: 2, remove: 0 } } })
    expect(one([...list, review(4, ed4, 'unsure')])).toMatchObject({ state: 'confirmed', effective_id: 'a02', support: { editor: { add: 2, remove: 0 } } })
  })
  it('改数的人收回：退回他改之前正生效的那份，不退到更早的', () => {
    const [ed3, ed4] = [person('gh:12', 'editor'), person('gh:13', 'editor')]
    const add = (n: number, by: EvidenceTagActor, value: number, note: string | null = null) => ann(n, by, 'row', 'add', ROW, wide(value), note)
    const list = [add(1, ed, 2), add(2, ed3, 1.991, 'reread'), add(3, ed4, 2.01002, 'reread')]
    expect(one(list.slice(0, 2))).toMatchObject({ effective_id: 'a02', support: { editor: { add: 2, remove: 0 } } })
    expect(one([...list, review(4, ed4, 'unsure')])).toMatchObject({ state: 'confirmed', effective_id: 'a02', support: { editor: { add: 2, remove: 0 } } })
    // 期间有人认可过新的一份：不退
    expect(one([...list, review(4, person('gh:14', 'editor'), 'endorse'), review(5, ed4, 'unsure')])).toMatchObject({ state: 'confirmed', effective_id: 'a03' })
  })
  it('维护者撤回改数：期间编辑提的别的数挡不住，退回原维护者那份；编辑认可过新数也一样，原先只是编辑核过的才挡得住', () => {
    const mt2 = person('gh:15', 'maintainer')
    const add = (n: number, by: EvidenceTagActor, value: number, note: string | null = null) => ann(n, by, 'row', 'add', ROW, wide(value), note)
    const start = [add(1, mt, 2), add(2, mt2, 2.03, 'reread')]
    const undo = review(5, mt2, 'unsure')
    const back = { state: 'confirmed', decided_by: 'maintainer', effective_id: 'a01', issues: ['extraction_conflict'] }
    expect(one([...start, add(3, ed, 1.95, 'reread'), undo])).toMatchObject({ ...back, support: { maintainer: { add: 1, remove: 0 }, editor: { add: 0, remove: 1 } } })
    expect(one([...start, add(3, ed, 1.95), undo])).toMatchObject(back)
    expect(one([add(1, mt, 2), review(2, ed2, 'endorse'), add(3, mt2, 2.03, 'reread'), add(4, ed, 1.95, 'reread'), undo])).toMatchObject(back)
    expect(one([...start, review(3, ed, 'endorse'), undo])).toMatchObject({ ...back, issues: [], support: { maintainer: { add: 1, remove: 0 } } })
    expect(one([add(1, ed2, 2), start[1]!, review(3, ed, 'endorse'), undo])).toMatchObject({ state: 'confirmed', decided_by: 'editor', effective_id: 'a02' })
  })
  it('维护者改数期间，编辑写理由改了先前编辑核过的数：维护者撤回后按编辑改的算；编辑也撤回，才退到最早那份', () => {
    const add = (n: number, by: EvidenceTagActor, value: number, note: string | null = null) => ann(n, by, 'row', 'add', ROW, wide(value), note)
    const list = [add(1, ed, 2), add(2, mt, 2.03, 'reread'), add(3, ed2, 1.95, 'reread'), review(4, mt, 'unsure')]
    expect(one(list)).toMatchObject({ state: 'confirmed', effective_id: 'a03', issues: [], support: { editor: { add: 1, remove: 0 } } })
    expect(one([...list, review(5, ed2, 'unsure')])).toMatchObject({ state: 'confirmed', effective_id: 'a01', support: { editor: { add: 1, remove: 0 } } })
  })
  it('两次改数交错着撤回：与撤回的先后无关，已被取代的认可不变成反对票', () => {
    const add = (n: number, by: EvidenceTagActor, value: number, note: string | null = null) => ann(n, by, 'row', 'add', ROW, wide(value), note)
    const [ed3, both] = [person('gh:12', 'editor'), { state: 'confirmed', effective_id: 'a02', issues: [], support: { editor: { add: 1, remove: 0 } } }]
    for (const second of [review(3, ed2, 'endorse'), add(3, ed2, 2.03)]) {
      const list = [add(1, ed, 2), add(2, mt, 2.03, 'reread'), second, add(4, ed3, 1.95, 'reread')]
      expect(one([...list, review(5, mt, 'unsure')])).toMatchObject({ state: 'confirmed', effective_id: 'a04', issues: [], support: { editor: { add: 1, remove: 0 } } })
      expect(one([...list, review(5, mt, 'unsure'), review(6, ed3, 'unsure')])).toMatchObject(both)
      expect(one([...list, review(5, ed3, 'unsure'), review(6, mt, 'unsure')])).toMatchObject(both)
      expect(one([...list, review(5, mt, 'unsure'), review(6, ed3, 'unsure'), review(7, ed2, 'unsure')])).toMatchObject({ ...both, effective_id: 'a01' })
    }
  })
  it('后来才对得上的复录从对上那时起算：不被之前的改数取代，改数的人收回后仍算他核过', () => {
    const add = (n: number, by: EvidenceTagActor, value: number, note: string | null = null) => ann(n, by, 'row', 'add', ROW, wide(value), note)
    const ed3 = person('gh:12', 'editor')
    const list = [add(1, ed, 2), extracted(2, ed2, 2.03), add(3, ed, 1.95, 'reread'), add(4, ed3, 2.03, 'reread')]
    const kept = { state: 'confirmed', effective_id: 'a04', issues: [] }
    expect(one(list)).toMatchObject({ ...kept, support: { editor: { add: 2, remove: 0 } } })
    expect(one([...list, review(5, ed3, 'unsure')])).toMatchObject({ ...kept, support: { editor: { add: 1, remove: 0 } } })
    expect(one([...list, review(5, ed3, 'unsure'), add(6, c1, 2)])).toMatchObject({ state: 'confirmed', effective_id: 'a04' })
  })
  it('几份复录同时变得对得上：都算核过，维护者那份锁得住；生效的已有别人核过时也一样', () => {
    const late = [row(1, c1, -0.42), review(2, ed, 'endorse', ROW, -0.24), review(3, mt, 'endorse', ROW, -0.24), row(4, c1, -0.24)]
    expect(one([...late, row(5, ed2, -0.6, 'reread')])).toMatchObject({ state: 'confirmed', decided_by: 'maintainer', effective_id: 'a04' })
    const corrected = [row(1, ed, -0.42), review(2, mt, 'endorse', ROW, -0.24), row(3, ed, -0.24, 'my typo')]
    expect(one([...corrected, row(4, ed2, -0.6, 'reread')])).toMatchObject({ state: 'confirmed', decided_by: 'maintainer', effective_id: 'a03' })
  })
})

// @spec SMV-ROW-012
it('结局与数字一起换：当时对得上的旧复录不再计票；当时就对不上的仍算反对，换个结局名抹不掉冲突', () => {
  const swap = (by: EvidenceTagActor) => [about(1, by, 'ADHD-RS', -0.42), review(2, c2, 'endorse', ROW, -0.42), about(3, by, 'sleep', -0.24, 'wrong outcome')]
  expect(one(swap(c1))).toMatchObject({ state: 'pending', effective_id: 'a03', issues: ['needs_re_extraction'], support: { contributor: { add: 1, remove: 0 } } })
  expect(one(swap(ed))).toMatchObject({ state: 'confirmed', effective_id: 'a03', issues: [], support: { editor: { add: 1, remove: 0 } } })
  expect(one([about(1, c1, 'ADHD-RS', -0.42), review(2, c2, 'endorse', ROW, -0.6), about(3, c1, 'sleep', -0.42)])).toMatchObject({ state: 'disputed', issues: ['extraction_conflict'] })
  // 新的数正是他当时抄出的：他对数字没有异议了，也没认过新结局——两边都不替他投，等新的复录
  expect(one([about(1, c1, 'ADHD-RS', -0.42), review(2, c2, 'endorse', ROW, -0.24), about(3, c1, 'sleep', -0.24, 'wrong outcome')]))
    .toMatchObject({ state: 'pending', issues: ['needs_re_extraction'], support: { contributor: { add: 1, remove: 0 } } })
})

// @spec SMV-ROW-011
it('提出的人收回之后，头一个独立抄出同一个数的人补的是他那一份，不算两人复录；再来一个才算', () => {
  const peeked = { ...review(4, c3, 'endorse', ROW, 2), payload: { ...review(4, c3, 'endorse', ROW, 2).payload, peeked: true } as EvidenceAnnotation['payload'] }
  const list = [row(1, c1, 2), review(2, c1, 'unsure'), review(3, c2, 'endorse', ROW, 2), peeked]
  expect(one(list)).toMatchObject({ state: 'pending', verification: 'single', re_extractions: 0, issues: ['needs_re_extraction'] })
  expect(one([...list, review(5, c4, 'endorse', ROW, 2)])).toMatchObject({ verification: 'double', re_extractions: 1 })
  // 没收回的照旧
  expect(one([row(1, c1, 2), review(3, c2, 'endorse', ROW, 2)])).toMatchObject({ state: 'accepted', verification: 'double', re_extractions: 1 })
})

// @spec SMV-ROW-011, SMV-ROW-013
it('一份独立抄录都没有的行，不拿来与另一行互相印证；数字不同照样标争议', () => {
  const c = (n: number) => person(`gh:2${n}`, 'contributor')
  const seen = (n: number, by: EvidenceTagActor, s: string, value = 2) => { const a = review(n, by, 'endorse', s, value); return { ...a, payload: { ...a.payload, peeked: true } as EvidenceAnnotation['payload'] } }
  const add = (n: number, by: EvidenceTagActor, id: string, value = 2) => ann(n, by, 'row', 'add', `row:${id}`, input(value, id))
  const gone = (id: string, k: number) => [add(1, c(k), id), review(2, c(k), 'unsure', `row:${id}`), seen(3, c(k + 1), `row:${id}`), seen(4, c(k + 2), `row:${id}`)]
  const pair = (x: EvidenceAnnotation[], y: EvidenceAnnotation[], other = 2) => {
    const rows = [{ input: input(2, 'o1'), decision: one(x) }, { input: input(other, 'o2'), decision: one(y) }]
    reconcileRows(rows)
    return rows.map((r) => [r.decision.state, r.decision.verification])
  }
  expect(pair(gone('o1', 0), gone('o2', 3))).toEqual([['pending', 'single'], ['pending', 'single']])
  expect(pair(gone('o1', 0), [add(1, c(6), 'o2'), seen(2, c(7), 'row:o2')])).toEqual([['pending', 'single'], ['pending', 'single']])
  // 两边各有一份还在主张的抄录：照旧互相印证
  expect(pair([add(1, c(0), 'o1'), seen(2, c(1), 'row:o1')], [add(1, c(6), 'o2'), seen(2, c(7), 'row:o2')])).toEqual([['accepted', 'double'], ['accepted', 'double']])
  // 编辑光点认可的是数字对不对，不是又抄了一遍；编辑自己盲抄过的算一份
  const model1 = add(1, model(), 'o1')
  expect(pair([model1, review(2, ed, 'endorse', 'row:o1')], [add(1, c(6), 'o2'), seen(2, c(7), 'row:o2')])).toEqual([['confirmed', 'editor'], ['pending', 'single']])
  expect(pair([model1, review(2, ed, 'endorse', 'row:o1', 2)], [add(1, c(6), 'o2'), seen(2, c(7), 'row:o2')])).toEqual([['confirmed', 'editor'], ['accepted', 'double']])
  // 模型的数在中间，两边真人抄的彼此超出容差：不互相印证
  expect(pair([model1, review(2, c(0), 'endorse', 'row:o1', 1.992)], [add(1, c(6), 'o2', 2.008), seen(2, c(7), 'row:o2', 2.008)], 2.008)[1]).toEqual(['pending', 'single'])
  // 每份抄录也要与对方那行发出去的数对得上：2.016 对不上 2.000
  const via = (id: string, k: number, value: number, copy: number) =>
    [add(1, model(), id, value), review(2, c(k), 'endorse', `row:${id}`, copy), seen(3, c(k + 1), `row:${id}`, value)]
      .map((a) => (a.payload.kind === 'review' ? { ...a, payload: { ...a.payload, re_extraction: { effect: { ...input(2).effect, value: a.payload.re_extraction!.effect!.value }, direction: null } } } : { ...a, payload: { ...input(2, id), effect: { ...input(2).effect, value } } }))
  const across = (copy: number) => {
    const rows = ([['o1', 0, 2, 2.008], ['o2', 3, 2.008, copy]] as const).map(([id, k, value, own]) => ({ input: { ...input(2, id), effect: { ...input(2).effect, value } }, decision: one(via(id, k, value, own)) }))
    reconcileRows(rows)
    return rows.map((r) => [r.decision.state, r.decision.verification])
  }
  expect(across(2.016)).toEqual([['pending', 'single'], ['pending', 'single']])
  expect(across(2.009)).toEqual([['accepted', 'double'], ['accepted', 'double']])
  // 有几份抄录就逐份比，不只比头一份；多出来的第三行对不上，不连累另外两行
  const at = (n: number, by: EvidenceTagActor, id: string, value: number, op: 'add' | 'blind' | 'peek') => {
    const effect = { ...input(2).effect, value }
    return op === 'add' ? ann(n, by, 'row', 'add', `row:${id}`, { ...input(2, id), effect })
      : ann(n, by, 'review', 'endorse', `row:${id}`, { kind: 'review', reason: null, re_extraction: { effect, direction: null }, peeked: op === 'peek' })
  }
  const settle = (...sets: Array<[string, number, EvidenceAnnotation[]]>) => {
    const rows = sets.map(([id, value, list]) => ({ input: { ...input(2, id), effect: { ...input(2).effect, value } }, decision: one(list) }))
    reconcileRows(rows)
    return rows.map((r) => r.decision.verification)
  }
  const plain = (id: string, k: number, value = 2): [string, number, EvidenceAnnotation[]] => [id, value, [at(1, c(k), id, value, 'add'), at(2, c(k + 1), id, value, 'peek')]]
  const wideCopy = (copy: number): [string, number, EvidenceAnnotation[]] => ['o2', 2.008, [at(1, c(6), 'o2', 2.008, 'add'), at(2, c(7), 'o2', copy, 'blind')]]
  const byModel: [string, number, EvidenceAnnotation[]] = ['o2', 2.008, [at(1, model(), 'o2', 2.008, 'add'), at(2, c(6), 'o2', 2.008, 'blind'), at(3, c(7), 'o2', 2.016, 'blind')]]
  expect(settle(plain('o1', 0), wideCopy(2.016))).toEqual(['single', 'double'])
  expect(settle(plain('o1', 0), byModel)).toEqual(['single', 'double'])
  // 同一行里两份抄录各自贴着提出的数、分在两边：不影响它与别的行印证
  const spread: typeof byModel = ['o2', 2, [at(1, c(6), 'o2', 2, 'add'), at(2, c(7), 'o2', 1.995, 'blind'), at(3, c(8), 'o2', 2.007, 'blind')]]
  expect(settle(plain('o1', 0), spread)).toEqual(['double', 'double'])
  expect(settle(plain('o1', 0), wideCopy(2.009))).toEqual(['double', 'double'])
  expect(settle(plain('o1', 0), wideCopy(2.016), plain('o3', 3))).toEqual(['double', 'double', 'double'])
  expect(pair(gone('o1', 0), [add(1, c(6), 'o2', 3), seen(2, c(7), 'row:o2', 3)], 3).map((r) => r[0])).toEqual(['disputed', 'disputed'])
})

// @spec SMV-ROW-012, SMV-ROW-013
it('单位只差大小写也是两个单位（mPa 与 MPa）：旧单位的认可与复录不跟着走，换行号的两行也不拿来互相印证', () => {
  const unit = (n: number, by: EvidenceTagActor, u: string, rowId = 'o1', note: string | null = null) =>
    ann(n, by, 'row', 'add', `row:${rowId}`, { ...input(2, rowId), context: { ...input(2, rowId).context, unit: u } }, note)
  expect(one([unit(1, ed, 'mPa'), review(2, c2, 'endorse', ROW, 2), unit(3, ed2, 'MPa', 'o1', 'unit')]))
    .toMatchObject({ state: 'confirmed', effective_id: 'a03', support: { editor: { add: 1, remove: 0 } } })
  expect(one([unit(1, ed, 'mPa'), unit(3, ed2, ' mPa  ', 'o1', 'tidy')])).toMatchObject({ support: { editor: { add: 2, remove: 0 } } })
  const rows = [unit(1, c1, 'mPa'), unit(1, c2, 'MPa', 'o2')].map((a) => ({ input: a.payload as ReturnType<typeof input>, decision: resolveAnnotations([a])[0]! }))
  reconcileRows(rows)
  expect(rows.map((r) => r.decision.verification)).toEqual(['single', 'single'])
})

// @spec SMV-ROW-010, SMV-ROW-012
it('维护者在场时编辑写理由改了数：别的编辑再认可一次旧的数，挡不住维护者收回后按改的算', () => {
  const [ed3, ed4] = [person('gh:12', 'editor'), person('gh:14', 'editor')]
  const list = [row(1, ed, 2), review(2, mt, 'endorse'), row(3, ed3, 4, 'reread')]
  for (const again of [review(4, ed4, 'endorse'), review(4, ed4, 'endorse', ROW, 2), review(4, ed, 'endorse'), row(4, ed4, 2)]) {
    expect(one([...list, again])).toMatchObject({ state: 'confirmed', effective_id: 'a01', support: { maintainer: { add: 1, remove: 0 }, editor: { remove: 1 } } })
    expect(one([...list, again, review(5, mt, 'unsure')])).toMatchObject({ state: 'confirmed', effective_id: 'a03', issues: [], support: { editor: { add: 1, remove: 0 } } })
  }
  // 只给旧的数补上出处也一样；别人再认可补过出处的那份，同样挡不住
  const bare = (n: number, by: EvidenceTagActor, op: 'endorse' | null = null) =>
    op ? review(n, by, op) : ann(n, by, 'row', 'add', ROW, { ...input(2), context: { ...input(2).context, locator: '' } })
  const filled = [bare(1, ed), review(2, mt, 'endorse'), row(3, ed3, 4, 'reread'), row(4, ed4, 2)]
  expect(one([...filled, review(6, mt, 'unsure')])).toMatchObject({ state: 'confirmed', effective_id: 'a03', issues: [], support: { editor: { add: 1, remove: 0 } } })
  expect(one([...filled, review(5, ed, 'endorse'), review(6, mt, 'unsure')])).toMatchObject({ state: 'confirmed', effective_id: 'a03' })
  // 没人改过数时，补出处照旧换上
  expect(one([bare(1, ed), row(4, ed4, 2)])).toMatchObject({ state: 'confirmed', effective_id: 'a04', support: { editor: { add: 2, remove: 0 } } })
  // 自己写理由改回去的，照旧算数
  expect(one([...list, row(4, ed4, 2, 'checked again'), review(5, mt, 'unsure')])).toMatchObject({ state: 'confirmed', effective_id: 'a04' })
})

// @spec SMV-ROW-010
it('编辑改了自己核过的数又收回：他的表态都收回了，没有别人核过，就没有可退的；有别人核过才退回那份', () => {
  const list = [row(1, ed, 2), row(2, ed, 3, 'reread'), row(3, c1, 4), review(5, ed, 'unsure')]
  expect(one(list)).toMatchObject({ state: 'pending', effective_id: 'a03' })
  expect(one([row(1, ed2, 2), ...list.slice(1)])).toMatchObject({ state: 'confirmed', effective_id: 'a01' })
})

// @spec SMV-ROW-012
it('以「不认可」附的复录，换了单位后恰好等于新的数：两边都不替他投；同一单位、或没附数字的照旧算反对', () => {
  const unit = (n: number, value: number, u: string, note: string | null = null) =>
    ann(n, ed, 'row', 'add', ROW, { ...input(value), context: { ...input(value).context, unit: u } }, note)
  expect(one([unit(1, 2, 'mPa'), review(2, ed2, 'dispute', ROW, 3), unit(3, 3, 'Pa', 'unit')]))
    .toMatchObject({ state: 'confirmed', effective_id: 'a03', issues: [], support: { editor: { add: 1, remove: 0 } } })
  expect(one([unit(1, 2, 'mPa'), review(2, ed2, 'dispute'), unit(3, 3, 'Pa', 'unit')])).toMatchObject({ state: 'disputed' })
  expect(one([unit(1, 2, 'mPa'), review(2, ed2, 'dispute', ROW, 4), unit(3, 3, 'Pa', 'unit')])).toMatchObject({ state: 'disputed', issues: ['extraction_conflict'] })
  expect(one([unit(1, 3, 'Pa'), review(2, ed2, 'dispute', ROW, 3)])).toMatchObject({ state: 'disputed', issues: [] })
  // 当时对得上旧的数：他认的数字与反对的理由都是旧单位那份的
  expect(one([unit(1, 2, 'mPa'), review(2, ed2, 'dispute', ROW, 2), unit(3, 3, 'Pa', 'unit')]))
    .toMatchObject({ state: 'confirmed', effective_id: 'a03', issues: [], support: { editor: { add: 1, remove: 0 } } })
})

// @spec SMV-ROW-012
it('只补出处的例外不许顺带改数，差在第四位有效数字的 p 值也不行', () => {
  const at = (n: number, by: EvidenceTagActor, p_value: number, locator: string) =>
    ann(n, by, 'row', 'add', ROW, { ...input(-0.42), effect: { ...input(-0.42).effect, p_value }, context: { ...input(-0.42).context, locator } })
  expect(one([at(1, ed, 0.004, ''), at(2, ed2, 0.004001, 'Table 2')])).toMatchObject({ effective_id: 'a01', issues: ['missing_locator'] })
  expect(one([at(1, ed, 0.004, ''), at(2, ed2, 0.004, 'Table 2')])).toMatchObject({ effective_id: 'a02', issues: [] })
})

// @spec SMV-ROW-013
it('平台不要求复录时，换行号提的不同数字同样标得出来；缺出处而待定的行照旧不比', () => {
  const made = (rowId: string, value: number, by: EvidenceTagActor, locator = 'Table 2') => {
    const i = { ...input(value, rowId), context: { ...input(value, rowId).context, locator } }
    return { input: i, decision: resolveAnnotations([ann(1, by, 'row', 'add', `row:${rowId}`, i)], LAX)[0]! }
  }
  const rows = [made('o1', -0.42, ed), made('o2', -0.24, c1)]
  reconcileRows(rows, LAX)
  expect(rows.map((r) => [r.decision.state, r.decision.issues])).toEqual([['confirmed', ['extraction_conflict']], ['disputed', ['competing_value']]])
  const unlocated = [made('o1', -0.42, ed), made('o2', -0.24, ed2, '')]
  reconcileRows(unlocated, LAX)
  expect(unlocated.map((r) => [r.decision.state, r.decision.issues])).toEqual([['confirmed', []], ['pending', ['missing_locator']]])
  const few = [made('o1', -0.42, ed), made('o2', -0.24, c1, '')] // 票还不够、又缺出处：同样不比
  reconcileRows(few, LAX)
  expect(few.map((r) => [r.decision.state, r.decision.issues])).toEqual([['confirmed', []], ['pending', []]])
  // 票还不够的待定行只拿来找冲突，不算一次独立复录：引擎不知道两行是不是同一个人提的
  const agree = [made('o1', -0.42, ed), made('o2', -0.42, c1), made('o3', -0.42, c1)]
  reconcileRows(agree, LAX)
  expect(agree.map((r) => [r.decision.state, r.decision.verification, r.decision.re_extractions])).toEqual([['confirmed', 'editor', 0], ['pending', 'single', 0], ['pending', 'single', 0]])
})

// @spec SMV-ROW-013
describe('同一个结局位置上换一个行号', () => {
  const at = (rowId: string, value: number, by: EvidenceTagActor, endorsedBy: EvidenceTagActor | null = null, blind: EvidenceTagActor | null = null) => {
    const subject = `row:${rowId}`
    const list = [
      ann(1, by, 'row', 'add', subject, input(value, rowId)), ...(endorsedBy ? [review(2, endorsedBy, 'endorse', subject)] : []), ...(blind ? [review(3, blind, 'endorse', subject, value)] : []),
    ]
    return { input: input(value, rowId), decision: resolveAnnotations(list)[0]! }
  }
  const settle = (...make: Array<() => ReturnType<typeof at>>) => {
    const read = (order: number[]) => {
      const rows = make.map((f) => f())
      reconcileRows(order.map((i) => rows[i]!))
      return rows.map((r) => ({ state: r.decision.state, issues: r.decision.issues, verification: r.decision.verification }))
    }
    const forward = read(make.map((_, i) => i))
    expect(read(make.map((_, i) => make.length - 1 - i))).toEqual(forward)
    return forward
  }
  const edited = () => at('o1', -0.42, c1, ed)
  it.each<[string, () => ReturnType<typeof at>]>([
    ['一个人抄的', () => at('o2', -0.24, c2)],
    ['两个人盲抄一致的', () => at('o2', -0.24, c2, null, c3)],
  ])('低层的那行是%s：编辑核过的保持已确认并标抄录冲突，低层那行有争议并标竞争值', (_name, low) => {
    const [a, b] = settle(edited, low)
    expect(a).toEqual({ state: 'confirmed', verification: 'editor', issues: ['extraction_conflict'] })
    expect(b!.state).toBe('disputed')
    expect(b!.issues).toContain('competing_value')
  })
  it('三条：对得上编辑那份的不受牵连；对不上的才有争议', () => {
    const [a, b, c] = settle(edited, () => at('o2', -0.42, c2, null, c3), () => at('o3', -0.24, c4))
    expect(a).toMatchObject({ state: 'confirmed', issues: ['extraction_conflict'] })
    expect(b).toMatchObject({ state: 'accepted', issues: [] })
    expect(c!.state).toBe('disputed')
  })
  it('低层的两行各自对得上编辑那份、彼此对不上：两行都有争议；再多一条对不上编辑的，也不会让它们脱身', () => {
    const near = [() => at('o1', 0.42, c1, ed), () => at('o2', 0.424, c2, null, c3), () => at('o3', 0.416, c3, null, c4)]
    const far = () => at('o4', 0.9, c4, null, c1)
    expect(settle(...near).map((r) => r.state)).toEqual(['confirmed', 'disputed', 'disputed'])
    expect(settle(...near)[0]!.issues).toEqual([])
    expect(settle(...near, far).map((r) => r.state)).toEqual(['confirmed', 'disputed', 'disputed', 'disputed'])
    // 对得上编辑的一个人抄的行：互为复录，不因为另有一条对不上的就停在待定
    const [, single] = settle(near[0]!, () => at('o2', 0.42, c2), far)
    expect(single).toMatchObject({ verification: 'double', issues: [] })
  })
  it('两位编辑各核了不同的数：两条都有争议', () => {
    for (const r of settle(edited, () => at('o2', -0.24, c2, ed2))) expect(r).toMatchObject({ state: 'disputed', issues: ['competing_value'] })
  })
  it('数字对得上：不标冲突，一个人抄的那行互为复录、照常成立', () => {
    const [a, b] = settle(edited, () => at('o2', -0.421, c2))
    expect(a).toEqual({ state: 'confirmed', verification: 'editor', issues: [] })
    expect(b).toMatchObject({ verification: 'double', issues: [] })
  })
})

// @spec SMV-ROW-014
describe('以「不认可」提交、附了复录', () => {
  const accepted = [row(1, c1, -0.42), review(2, c2, 'endorse', ROW, -0.42)]
  it('对不上：标抄录冲突，状态照挑战规则（一个人只算挑战，满两人才有争议）', () => {
    expect(one([...accepted, review(3, c3, 'dispute', ROW, -0.24)])).toMatchObject({ state: 'accepted', issues: ['extraction_conflict'], quorum: { challengers: 1, challenged: true } })
    expect(one([...accepted, review(3, c3, 'dispute', ROW, -0.24), review(4, c4, 'dispute', ROW, -0.24)])).toMatchObject({ state: 'disputed', issues: ['extraction_conflict'] })
    // 对照：以「认可」带对不上的复录，一个人就有争议
    expect(one([...accepted, review(3, c3, 'endorse', ROW, -0.24)])).toMatchObject({ state: 'disputed', issues: ['extraction_conflict'] })
  })
  it('只有一个人抄的行：仍是待定，两样都标；编辑核过的行：保持已确认', () => {
    expect(one([row(1, c1, -0.42), review(2, c2, 'dispute', ROW, -0.24)])).toMatchObject({ state: 'pending', issues: ['extraction_conflict', 'needs_re_extraction'] })
    expect(one([row(1, c1, -0.42), review(2, ed, 'endorse'), review(3, c2, 'dispute', ROW, -0.24)])).toMatchObject({ state: 'confirmed', issues: ['extraction_conflict'] })
  })
  it('附的对得上、或没附复录：不标冲突', () => {
    expect(one([...accepted, review(3, c3, 'dispute', ROW, -0.42)])).toMatchObject({ state: 'accepted', issues: [] })
    expect(one([...accepted, review(3, c3, 'dispute')])).toMatchObject({ state: 'accepted', issues: [] })
  })
})

// @spec SMV-ROW-015
describe('差恰好等于容差', () => {
  const eff = (value: number) => ({ effect: { ...input(0).effect, value }, direction: null })
  it.each([[0.42, 0.425], [0.42, 0.415], [0.3, 0.305], [1, 1.005], [0.1, 0.105], [0.7, 0.695], [-0.42, -0.425], [200, 201], [120, 120.6], [0, 0.005]])('%d 与 %d：一致', (a, b) => {
    expect(matchReExtraction(eff(a), eff(b))).toEqual({ match: true, diffs: [] })
    if (Math.abs(a) <= 1) expect(matchReExtraction(eff(b), eff(a)).match).toBe(true)
  })
  it.each([[0.42, 0.42501], [0.42, 0.4250001], [200, 201.0001], [0, 0.0050001]])('%d 与 %d：超出一点，不一致', (a, b) => {
    expect(matchReExtraction(eff(a), eff(b))).toEqual({ match: false, diffs: ['value'] })
  })
  it('容差配成 0：只有完全相同才一致', () => {
    const zero = { relative: 0, absolute: 0 }
    expect(matchReExtraction(eff(0.42), eff(0.42), zero).match).toBe(true)
    expect(matchReExtraction(eff(0.42), eff(0.4200001), zero).match).toBe(false)
  })
})

// @spec SMV-ROW-016
describe('模型抄的数字不影响人的结论', () => {
  it('模型后提不同的数：生效的仍是真人那份，不标冲突', () => {
    expect(one([row(1, c1, -0.42), review(2, c2, 'endorse', ROW, -0.42), row(3, model(), -0.24)])).toMatchObject({ state: 'accepted', effective_id: 'a01', issues: [] })
    expect(one([row(1, model(), -0.24), row(2, c1, -0.42), row(3, model(), -0.24)])).toMatchObject({ state: 'pending', effective_id: 'a02', issues: ['needs_re_extraction'] })
  })
  it('模型的「复录」：对得上不算有人复录过，对不上不标冲突', () => {
    expect(one([row(1, c1, -0.42), review(2, model(), 'endorse', ROW, -0.42)])).toMatchObject({ state: 'pending', re_extractions: 0, issues: ['needs_re_extraction'] })
    expect(one([row(1, c1, -0.42), review(2, model(), 'endorse', ROW, -0.24)])).toMatchObject({ state: 'pending', issues: ['needs_re_extraction'] })
  })
  it('只有模型提过：头一个独立抄出同一个数的人是第一份抄录，再来一个才算两人复录', () => {
    const peek = review(3, c2, 'endorse', ROW, 2)
    const list = [row(1, model(), 2), review(2, c1, 'endorse', ROW, 2)]
    expect(one([...list, { ...peek, payload: { ...peek.payload, peeked: true } as EvidenceAnnotation['payload'] }]))
      .toMatchObject({ state: 'pending', verification: 'single', re_extractions: 0, issues: ['needs_re_extraction'] })
    expect(one([...list, peek])).toMatchObject({ state: 'accepted', verification: 'double', re_extractions: 1 })
  })
  it('只有模型提过、或提出的人收回了：两份盲抄各自贴着那个数、彼此却超出容差，是抄录冲突', () => {
    const near = (n: number, by: EvidenceTagActor, value: number) =>
      ann(n, by, 'review', 'endorse', ROW, { kind: 'review', reason: null, re_extraction: { effect: { ...input(2).effect, value }, direction: null }, peeked: false })
    const apart = { state: 'disputed', verification: 'single', re_extractions: 0, issues: ['extraction_conflict'], support: { contributor: { add: 1, remove: 1 } } }
    expect(one([row(1, model(), 2), near(2, c1, 1.992), near(3, c2, 2.008)])).toMatchObject(apart)
    expect(one([row(1, c3, 2), review(2, c3, 'unsure'), near(3, c1, 1.992), near(4, c2, 2.008)])).toMatchObject(apart)
    expect(one([row(1, model(), 2), near(2, c1, 1.992), near(3, c2, 1.995)])).toMatchObject({ state: 'accepted', verification: 'double' })
    // 与头一份对得上、却与发出去的那个数超出容差：照样是冲突——发的是那个数
    expect(one([row(1, model(), 2), near(2, c1, 2.008), near(3, c2, 2.016)])).toMatchObject(apart)
    // 编辑核过的，以编辑核过的那份为准
    expect(one([row(1, model(), 2), review(2, ed, 'endorse'), near(3, c1, 1.992), near(4, c2, 2.008)])).toMatchObject({ state: 'confirmed', issues: [] })
  })
  it('只有模型提过、编辑认可：可以，核的是模型那份；之后真人提不同的数换不掉', () => {
    expect(one([row(1, model(), -0.42), review(2, ed, 'endorse'), row(3, c1, -0.24)])).toMatchObject({ state: 'confirmed', effective_id: 'a01', issues: ['extraction_conflict'] })
  })
})

const FACET = 'facet:design'
const facet = (n: number, by: EvidenceTagActor, value: string, op: 'add' | 'remove' = 'add') => ann(n, by, 'facet', op, FACET, { kind: 'facet', facet: 'design', value, locator: 'Methods' })
const say = (n: number, by: EvidenceTagActor, op: 'endorse' | 'dispute' | 'unsure', subject = FACET) => review(n, by, op, subject)

// @spec SMV-QUORUM-011
describe('最高一层没有人带值表态，研究设计的结论仍在', () => {
  const base = [facet(1, c1, 'rct'), facet(2, c2, 'rct')]
  it('编辑只点认可 ⇒ 已确认，指到最新提这个值的那条；只点反对 ⇒ 已移除，不指到任何一条', () => {
    expect(one([...base, say(3, ed, 'endorse')])).toMatchObject({ state: 'confirmed', decided_by: 'editor', value: 'rct', effective_id: 'a02', issues: [] })
    expect(one([...base, say(3, ed, 'dispute')])).toMatchObject({ state: 'removed', decided_by: 'editor', value: 'rct', effective_id: null })
  })
  it('编辑认可之后，贡献者再提同一个值、没写出处：不会把已确认拉回待定', () => {
    const bare = { ...facet(4, c3, 'rct'), payload: { kind: 'facet' as const, facet: 'design', value: 'rct', locator: null } }
    expect(one([...base, say(3, ed, 'endorse'), bare])).toMatchObject({ state: 'confirmed', effective_id: 'a02', issues: [] })
  })
  it('编辑反对时有几个值：取真人里层级最高、票最多的那个', () => {
    expect(one([facet(1, c1, 'rct'), facet(2, c2, 'cohort'), facet(3, c3, 'rct'), say(4, ed, 'dispute')])).toMatchObject({ state: 'removed', value: 'rct' })
    expect(one([facet(1, c1, 'rct'), facet(2, c2, 'rct'), facet(3, ed, 'cohort'), say(4, mt, 'dispute')])).toMatchObject({ state: 'removed', decided_by: 'maintainer', value: 'cohort' })
    // 提过又收回的不算票：还站着的那个值在前
    expect(one([facet(1, c1, 'case_control'), say(2, c1, 'unsure'), facet(3, c2, 'rct'), say(4, ed, 'dispute')])).toMatchObject({ value: 'rct' })
  })
  it('贡献者全都反对：按比例', () => {
    expect(one([facet(1, c1, 'rct'), facet(2, c1, 'rct', 'remove'), say(3, c2, 'dispute')])).toMatchObject({ state: 'rejected', value: 'rct', effective_id: null, quorum: { n: 2, remove: 2 } })
    expect(one([facet(1, c1, 'rct'), facet(2, c1, 'rct', 'remove')])).toMatchObject({ state: 'pending', value: 'rct' })
  })
  it('只有模型提过值：借它的文字，票只算真人的；说法不同取最新一条，只作显示', () => {
    expect(one([facet(1, model(), 'rct'), say(2, ed, 'dispute')])).toMatchObject({ state: 'removed', value: 'rct', effective_id: null })
    expect(one([facet(1, model('m1'), 'rct'), facet(2, model('m2'), 'rct'), facet(3, model('m3'), 'cohort'), say(4, ed, 'dispute')])).toMatchObject({ state: 'removed', value: 'cohort' })
    expect(one([facet(1, model(), 'rct'), say(2, c1, 'endorse')])).toMatchObject({ state: 'pending', value: 'rct', effective_id: 'a01', quorum: { n: 1, add: 1 } })
  })
  it('从来没人提过值 ⇒ 没有结论', () => {
    expect(resolveAnnotations([facet(1, c1, ''), say(2, ed, 'endorse')])).toEqual([])
    expect(resolveAnnotations([say(1, ed, 'endorse')])).toEqual([])
  })
})

// @spec SMV-QUORUM-012
describe('不带值的认可算给当时单独领先的值', () => {
  it('当时并列：不计票，也不进各层计数，不抬高层级', () => {
    const tie = [facet(1, c1, 'rct'), facet(2, c2, 'cohort')]
    const before = one(tie)
    expect(one([...tie, say(3, c3, 'endorse')])).toMatchObject({ state: 'pending', value: 'cohort', quorum: before.quorum, support: before.support, alternatives: before.alternatives })
    expect(one([...tie, say(3, ed, 'endorse')])).toMatchObject({ state: 'pending', decided_by: 'contributor', support: { contributor: { add: 2, remove: 0 } } })
  })
  it('rct 单独领先时认可，之后 cohort 反超：这一票仍是 rct 的', () => {
    const d = one([facet(1, c1, 'rct'), say(2, c2, 'endorse'), facet(3, c3, 'cohort'), facet(4, c4, 'cohort')])
    expect(d.alternatives).toEqual([{ value: 'cohort', votes: 2 }, { value: 'rct', votes: 2 }])
    expect(d.state).toBe('disputed')
    // 编辑认可的是 rct：后来贡献者反超也不改
    expect(one([facet(1, c1, 'rct'), say(2, ed, 'endorse'), facet(3, c2, 'cohort'), facet(4, c3, 'cohort')])).toMatchObject({ state: 'confirmed', value: 'rct', effective_id: 'a01' })
  })
  it('领先不要求只出现过一个值：二比一时认可，算给两票的那个', () => {
    const d = one([facet(1, c1, 'rct'), facet(2, c2, 'rct'), facet(3, c3, 'cohort'), say(4, c4, 'endorse')])
    expect(d).toMatchObject({ state: 'accepted', value: 'rct', alternatives: [{ value: 'rct', votes: 3 }, { value: 'cohort', votes: 1 }] })
  })
  it('先看当时说了算的那一层：编辑定了 cohort，之后的认可认的就是 cohort，贡献者人再多也不算给 rct', () => {
    const base = [facet(1, c1, 'rct'), facet(2, c2, 'rct'), facet(3, ed, 'cohort')]
    expect(one([...base, say(4, ed2, 'endorse')])).toMatchObject({ state: 'confirmed', value: 'cohort', support: { editor: { add: 2, remove: 0 } } })
    expect(one([...base, say(4, mt, 'endorse')])).toMatchObject({ state: 'confirmed', decided_by: 'maintainer', value: 'cohort' })
    expect(one([...base, say(4, ed, 'endorse')])).toMatchObject({ state: 'confirmed', value: 'cohort' })
  })
  it('编辑先前光点的认可也算他那一层的：贡献者之后反超，别的编辑再认可，认的仍是编辑定的那个', () => {
    const base = [facet(1, c1, 'rct'), say(2, ed, 'endorse'), facet(3, c2, 'cohort'), facet(4, c3, 'cohort')]
    expect(one([...base, say(5, ed2, 'endorse')])).toMatchObject({ state: 'confirmed', value: 'rct', support: { editor: { add: 2, remove: 0 } } })
    expect(one([...base, say(5, ed, 'endorse')])).toMatchObject({ state: 'confirmed', value: 'rct' })
  })
  it('同一层里按页面上看得到的票数算领先：先前算给 rct 的认可也在内', () => {
    expect(one([facet(1, c1, 'rct'), say(2, c2, 'endorse'), facet(3, c3, 'cohort'), say(4, c4, 'endorse')])).toMatchObject({ alternatives: [{ value: 'rct', votes: 3 }, { value: 'cohort', votes: 1 }] })
  })
  it('自己提过值又光点认可：并列时保住自己原先那一票', () => {
    expect(one([facet(1, c1, 'rct'), facet(2, c2, 'cohort'), say(3, c1, 'endorse')])).toMatchObject({ alternatives: [{ value: 'cohort', votes: 1 }, { value: 'rct', votes: 1 }] })
  })
  it('没有真人提过值：几个模型说法一致才算；不同就不计票，模型多也不行', () => {
    expect(one([facet(1, model('m1'), 'rct'), facet(2, model('m2'), 'rct'), say(3, ed, 'endorse')])).toMatchObject({ state: 'confirmed', value: 'rct', effective_id: 'a02' })
    expect(resolveAnnotations([facet(1, model('m1'), 'rct'), facet(2, model('m2'), 'rct'), facet(3, model('m3'), 'cohort'), say(4, ed, 'endorse')])).toEqual([])
    // 有真人提过，就只看真人
    expect(one([facet(1, model('m1'), 'cohort'), facet(2, model('m2'), 'cohort'), facet(3, c1, 'rct'), say(4, c2, 'endorse')])).toMatchObject({ state: 'accepted', value: 'rct' })
  })
})

const TAG = 'tag:adhd'
const tag = (n: number, by: EvidenceTagActor, text: string, op: 'add' | 'remove' = 'add') => ann(n, by, 'tag', op, TAG, { kind: 'tag', tag: text })
const BIND = 'binding:adhd'
const bind = (n: number, by: EvidenceTagActor, topic: string | null, op: 'add' | 'remove' = 'add') =>
  ann(n, by, 'binding', op, BIND, { kind: 'binding', topic: topic === null ? null : { id: `openalex:${topic}`, display_name: topic } })

// @spec SMV-QUORUM-013
describe('结论指到提出内容的那一条', () => {
  it('标签：一人提出、另一人认可 ⇒ 指到提出的那条，写法就是它的写法', () => {
    expect(one([tag(1, c1, 'ADHD'), say(2, c2, 'endorse', TAG)])).toMatchObject({ state: 'accepted', effective_id: 'a01', value: 'ADHD' })
    expect(one([tag(1, c1, 'ADHD'), tag(2, c2, 'adhd'), say(3, c3, 'endorse', TAG)])).toMatchObject({ effective_id: 'a02', value: 'adhd' })
    expect(one([tag(1, c2, 'ADHD'), tag(2, c1, 'adhd'), say(3, c2, 'endorse', TAG)])).toMatchObject({ state: 'accepted', effective_id: 'a02', value: 'adhd' })
  })
  it('先取最高一层支持者自己提的，再取别的真人，最后才是模型', () => {
    expect(one([tag(1, ed, 'ADHD'), tag(2, c1, 'adhd')])).toMatchObject({ effective_id: 'a01', value: 'ADHD' })
    expect(one([tag(1, c1, 'ADHD'), tag(2, model(), 'adhd'), say(3, ed, 'endorse', TAG)])).toMatchObject({ state: 'confirmed', effective_id: 'a01', value: 'ADHD' })
    expect(one([tag(1, model(), 'adhd'), say(2, ed, 'endorse', TAG)])).toMatchObject({ state: 'confirmed', effective_id: 'a01', value: 'adhd' })
  })
  it('最高一层没有人支持 ⇒ 不指到任何一条；写法取真人最新一条带文字的，没有真人才取模型的', () => {
    expect(one([tag(1, c1, 'ADHD'), tag(2, model(), 'adhd'), say(3, ed, 'dispute', TAG)])).toMatchObject({ state: 'removed', effective_id: null, value: 'ADHD' })
    expect(one([tag(1, c1, 'ADHD'), tag(2, c1, 'adhd', 'remove'), say(3, c2, 'dispute', TAG)])).toMatchObject({ state: 'rejected', effective_id: null, value: 'adhd' })
    expect(one([tag(1, model(), 'adhd'), say(2, ed, 'dispute', TAG)])).toMatchObject({ state: 'removed', effective_id: null, value: 'adhd' })
  })
  it('绑定：编辑提出、另一位编辑认可 ⇒ 指到提出的那条', () => {
    expect(one([bind(1, ed, 'T1'), say(2, ed2, 'endorse', BIND)])).toMatchObject({ kind: 'binding', state: 'confirmed', effective_id: 'a01', value: null })
    // 层级不够的提议不算：不会指到贡献者提的那条
    expect(one([bind(1, ed, 'T1'), bind(2, c1, 'T2'), say(3, ed2, 'endorse', BIND)])).toMatchObject({ state: 'confirmed', effective_id: 'a01' })
    expect(one([bind(1, ed, 'T1'), say(2, mt, 'dispute', BIND)])).toMatchObject({ state: 'removed', effective_id: null })
  })
})

// @spec SMV-QUORUM-014
describe('同一个标签绑到不同的主题', () => {
  it('两位编辑绑了不同主题 ⇒ 有争议，不互相算支持；同一个主题 ⇒ 已确认', () => {
    expect(one([bind(1, ed, 'T1'), bind(2, ed2, 'T2')])).toMatchObject({ state: 'disputed', decided_by: 'editor' })
    expect('alternatives' in one([bind(1, ed, 'T1'), bind(2, ed2, 'T2')])).toBe(false)
    expect(one([bind(1, ed, 'T1'), bind(2, ed2, 'T1')])).toMatchObject({ state: 'confirmed', effective_id: 'a02' })
    expect(one([bind(1, ed, 'T1'), bind(2, ed2, null)])).toMatchObject({ state: 'disputed' })
  })
  it('维护者定的压过编辑；编辑改主意只算最新', () => {
    expect(one([bind(1, ed, 'T1'), bind(2, ed2, 'T2'), bind(3, mt, 'T1')])).toMatchObject({ state: 'confirmed', decided_by: 'maintainer', effective_id: 'a03' })
    expect(one([bind(1, ed, 'T1'), bind(2, ed, 'T2')])).toMatchObject({ state: 'confirmed', effective_id: 'a02' })
  })
  it('只点认可的算给他认可时的主题：之后提出的人改绑，不替他改口；当时就有分歧的不计', () => {
    expect(one([bind(1, ed, 'T1'), say(2, ed2, 'endorse', BIND), bind(3, ed, 'T2')])).toMatchObject({ state: 'disputed' })
    expect(one([bind(1, ed, 'T1'), bind(2, ed2, 'T2'), say(3, mt, 'endorse', BIND)])).toMatchObject({ state: 'disputed', decided_by: 'editor' })
  })
  it('维护者定的是 T1，编辑们都说 T2：另一位维护者只点认可，认的是 T1', () => {
    const mt2 = person('gh:13', 'maintainer')
    expect(one([bind(1, mt, 'T1'), bind(2, ed, 'T2'), bind(3, ed2, 'T2'), say(4, mt2, 'endorse', BIND)])).toMatchObject({ state: 'confirmed', decided_by: 'maintainer', effective_id: 'a01' })
  })
  it('平台把绑定放给贡献者层时，三比一也算争议，不按比例', () => {
    const open: EvidenceCommunityPolicy = { ...DEFAULT_COMMUNITY_POLICY, min_tier: { ...DEFAULT_COMMUNITY_POLICY.min_tier, binding: 'contributor' } }
    expect(one([bind(1, c1, 'T1'), bind(2, c2, 'T1'), bind(3, c3, 'T1'), bind(4, c4, 'T2')], open)).toMatchObject({ state: 'disputed', effective_id: 'a03' })
  })
})

// @spec SMV-ROW-017
describe('抄录冲突怎样算解决', () => {
  const start = [row(1, c1, -0.42), review(2, ed, 'endorse'), row(3, c2, -0.24)]
  const open = ['extraction_conflict']
  it('编辑整行重抄、对上生效的数：解除；谁重抄都行，写成提交同样的一行也行', () => {
    expect(one(start).issues).toEqual(open)
    for (const answer of [review(4, ed, 'endorse', ROW, -0.42), review(4, ed2, 'endorse', ROW, -0.42), review(4, mt, 'endorse', ROW, -0.42), row(4, ed, -0.42)]) {
      expect(one([...start, answer])).toMatchObject({ state: 'confirmed', verification: 'editor', effective_id: 'a01', issues: [] })
    }
  })
  it('编辑自己提交这一行并写理由：解除，换不换数字都一样；盖过两人盲抄一致的数也要理由', () => {
    expect(one([...start, row(4, ed, -0.42, 'checked against Table 2')])).toMatchObject({ state: 'confirmed', issues: [] })
    expect(one([...start, row(4, ed2, -0.24, 'Table 2 was corrected')])).toMatchObject({ state: 'confirmed', effective_id: 'a04', issues: [] })
    const double = [row(1, c1, -0.42), review(2, c2, 'endorse', ROW, -0.42)]
    expect(one([...double, row(3, ed, -0.24)])).toMatchObject({ state: 'confirmed', effective_id: 'a03', issues: open })
    expect(one([...double, row(3, ed, -0.24, 'they read the wrong arm')])).toMatchObject({ state: 'confirmed', effective_id: 'a03', issues: [] })
  })
  it('只点认可、贡献者重抄、冲突之前的重抄、对不上的重抄：都不解除', () => {
    expect(one([...start, review(4, ed, 'endorse')]).issues).toEqual(open)
    expect(one([...start, review(4, c3, 'endorse', ROW, -0.42)]).issues).toEqual(open)
    expect(one([row(1, c1, -0.42), review(2, ed, 'endorse', ROW, -0.42), row(3, c2, -0.24)]).issues).toEqual(open)
    expect(one([...start, review(4, ed2, 'endorse', ROW, -0.6)]).issues).toEqual(open)
    // 先对不上、后来有人改成他抄的那个数：他没写理由，盖不过别人抄的
    expect(one([row(1, c1, -0.42), review(2, ed, 'endorse', ROW, -0.24), row(3, c2, -0.24)])).toMatchObject({ effective_id: 'a03', issues: open })
  })
  it('模型不算编辑；以「不认可」附上不同的复录，同样要回应', () => {
    expect(one([...start, review(4, { ...model(), tier: 'editor' }, 'endorse', ROW, -0.42)]).issues).toEqual(open)
    const disputed = [row(1, c1, -0.42), review(2, ed, 'endorse'), review(3, c2, 'dispute', ROW, -0.24)]
    expect(one(disputed).issues).toEqual(open)
    expect(one([...disputed, review(4, ed, 'endorse', ROW, -0.42)]).issues).toEqual([])
  })
  it('回应的人之后只点认可：仍算解决；改成不确定或不认可：不算了，还有别人回应过的不受影响', () => {
    const answered = [...start, review(4, ed, 'endorse', ROW, -0.42)]
    expect(one([...answered, review(5, ed, 'endorse')]).issues).toEqual([])
    expect(one([...answered, review(5, ed2, 'endorse'), review(6, ed, 'unsure')])).toMatchObject({ state: 'confirmed', issues: open })
    expect(one([...answered, review(5, ed2, 'endorse', ROW, -0.42), review(6, ed, 'unsure')])).toMatchObject({ state: 'confirmed', issues: [] })
  })
  it('编辑之间还有争议：标记留着；维护者重抄定案之后去掉', () => {
    const split = [row(1, c1, -0.42), review(2, ed, 'endorse', ROW, -0.24), review(3, ed2, 'endorse', ROW, -0.42)]
    expect(one(split)).toMatchObject({ state: 'disputed', issues: open })
    expect(one([...split, review(4, mt, 'endorse', ROW, -0.42)])).toMatchObject({ state: 'confirmed', decided_by: 'maintainer', issues: [] })
  })
  it('挡下的提交后来重新算时，照它提交那一刻判：之后才有人提的同一个数，补不了它没写的理由', () => {
    const list = [row(1, c1, -0.42), review(2, c2, 'endorse', ROW, -0.42), review(3, ed, 'endorse'), row(4, ed2, -0.72), row(5, c3, -0.72), review(6, ed, 'unsure')]
    expect(one(list)).toMatchObject({ state: 'confirmed', issues: open })
  })
  it('没写理由、在容差以内换掉别人的数，不算重抄一致；数字一样的才算', () => {
    const at = (n: number, by: EvidenceTagActor, value: number) => ann(n, by, 'row', 'add', ROW, { ...input(2), effect: { ...input(2).effect, value } })
    const copy = (n: number, by: EvidenceTagActor, value: number) =>
      ann(n, by, 'review', 'endorse', ROW, { kind: 'review', reason: null, re_extraction: { effect: { ...input(2).effect, value }, direction: null }, peeked: false })
    const double = [at(1, c1, 2.01002), copy(2, c2, 2.01002)]
    expect(one([...double, at(3, ed, 2)])).toMatchObject({ effective_id: 'a03', issues: open })
    // 贴着生效的那份换一点，正好与另一个人的数拉开：冲突是他自己造成的
    expect(one([at(1, c1, 2.014), at(2, c2, 2.005), at(3, ed, 1.997)])).toMatchObject({ effective_id: 'a03', issues: open })
    expect(one([at(1, c1, 3), at(2, c2, 2), at(3, ed, 2)]).issues).toEqual([])
    expect(one([at(1, c1, 3), at(2, c2, 2), copy(3, ed, 2.004)]).issues).toEqual([])
  })
  it('说过不同数字的人之后只点认可：不同的数字还记着；改成不确定才算收回', () => {
    for (const said of [review(3, c3, 'endorse', ROW, -0.24), review(3, c3, 'dispute', ROW, -0.24), review(3, ed2, 'endorse', ROW, -0.24)]) {
      const list = [row(1, c1, -0.42), review(2, ed, 'endorse'), said]
      expect(one([...list, review(4, said.by, 'endorse')])).toMatchObject({ state: 'confirmed', effective_id: 'a01', issues: open })
      expect(one([...list, review(4, said.by, 'endorse'), review(5, ed, 'endorse', ROW, -0.42)]).issues).toEqual([])
      expect(one([...list, review(4, said.by, 'unsure')]).issues).toEqual([])
    }
  })
  it('同一行里编辑之间还有争议时，说过不同数字的人再点一次认可，也抹不掉标记', () => {
    const split = [row(1, c1, -0.42), review(2, ed, 'endorse'), review(3, c2, 'endorse', ROW, -0.72), review(4, ed, 'endorse', ROW, -0.42), review(5, ed2, 'dispute')]
    expect(one(split)).toMatchObject({ state: 'disputed', issues: open })
    expect(one([...split, review(6, c2, 'endorse')])).toMatchObject({ state: 'disputed', issues: open })
  })
  it('更高层写了理由改数之后，编辑又提交自己原来核过的那个数：是新的分歧；没再提交的不是', () => {
    const boss = person('boss', 'maintainer')
    const changed = [row(1, c1, -0.42), review(2, ed, 'endorse', ROW, -0.42), row(3, boss, -0.72, 'erratum')]
    expect(one(changed)).toMatchObject({ state: 'confirmed', issues: [] })
    expect(one([...changed, row(4, ed, -0.42)])).toMatchObject({ state: 'confirmed', effective_id: changed[2]!.id, issues: open })
    expect(one([...changed, row(4, ed, -0.42), review(5, boss, 'endorse', ROW, -0.72)])).toMatchObject({ state: 'confirmed', issues: [] })
  })
  it('写了理由换过结局位置之后，再来不同的数照样重新算，对着新位置重抄才解除', () => {
    const moved = (n: number, by: EvidenceTagActor, value: number, note: string | null) =>
      ann(n, by, 'row', 'add', ROW, { ...input(value), context: { ...input(value).context, outcome: 'Sleep quality' } }, note)
    const list = [...start, review(4, ed, 'endorse', ROW, -0.42), moved(5, ed2, -0.42, 'wrong outcome'), row(6, c3, -0.9)]
    expect(one(list).issues).toEqual(open)
    expect(one([...list, review(7, ed, 'endorse', ROW, -0.42)]).issues).toEqual([])
  })
})

// @spec SMV-ROW-018
describe('编辑回应之后又有新的分歧', () => {
  const answered = [row(1, c1, -0.42), review(2, ed, 'endorse'), row(3, c2, -0.24), review(4, ed, 'endorse', ROW, -0.42)]
  it.each<[string, EvidenceAnnotation]>([
    ['另一个人提了不同的数', row(5, c3, -0.6)],
    ['同一个人又提一次', row(5, c2, -0.24)],
    ['带着不同的复录认可', review(5, c3, 'endorse', ROW, -0.24)],
    ['带着不同的复录不认可', review(5, c3, 'dispute', ROW, -0.24)],
    ['另一位编辑没写理由提了不同的数', row(5, ed2, -0.24)],
    ['回应的编辑自己没写理由又提了不同的数', row(5, ed, -0.24)],
  ])('%s：重新标出，再回应一次又解除', (_name, fresh) => {
    expect(one(answered).issues).toEqual([])
    expect(one([...answered, fresh])).toMatchObject({ state: 'confirmed', effective_id: 'a01', issues: ['extraction_conflict'] })
    expect(one([...answered, fresh, review(6, ed, 'endorse', ROW, -0.42)]).issues).toEqual([])
  })
  it('抄的数对得上、或只是不认可：不重新标', () => {
    for (const calm of [row(5, c3, -0.42), review(5, c3, 'dispute'), review(5, c3, 'endorse', ROW, -0.42)]) expect(one([...answered, calm]).issues).toEqual([])
  })
  it('换行号提的不同数字：编辑在那之后重抄过的不标，之后又有人附和那个数的再标上；对方那行仍是有争议', () => {
    const other = 'row:o2'
    const base = [row(1, c1, -0.42), review(2, ed, 'endorse'), ann(3, c2, 'row', 'add', other, input(-0.24, 'o2'))]
    const settle = (extra: EvidenceAnnotation[]) => {
      const rows = resolveAnnotations([...base, ...extra]).map((decision) => ({ decision, input: decision.subject === ROW ? input(-0.42) : input(-0.24, 'o2') }))
      reconcileRows(rows)
      return rows.map((r) => [r.decision.state, r.decision.issues.filter((i) => i !== 'needs_re_extraction')])
    }
    const rival = ['disputed', ['competing_value']]
    expect(settle([])).toEqual([['confirmed', ['extraction_conflict']], rival])
    expect(settle([review(4, ed, 'endorse')])).toEqual([['confirmed', ['extraction_conflict']], rival])
    expect(settle([review(4, ed, 'endorse', ROW, -0.42)])).toEqual([['confirmed', []], rival])
    expect(settle([review(4, ed, 'endorse', ROW, -0.42), review(5, c3, 'endorse', other, -0.24)])).toEqual([['confirmed', ['extraction_conflict']], rival])
    // 附和的人又光点一次认可：他说过的数字还在
    expect(settle([review(4, ed, 'endorse', ROW, -0.42), review(5, c3, 'endorse', other, -0.24), review(6, c3, 'endorse', other)])[0]).toEqual(['confirmed', ['extraction_conflict']])
    // 对方那行自己先有争议了，也挡不掉这边的标记；编辑回应过才去掉
    const split = review(4, c3, 'endorse', other, -0.6)
    expect(settle([split])[0]).toEqual(['confirmed', ['extraction_conflict']])
    expect(settle([split, review(5, ed, 'endorse', ROW, -0.42)])[0]).toEqual(['confirmed', []])
    expect(settle([review(4, ed, 'endorse', ROW, -0.42), review(5, c3, 'endorse', other, -0.6)])[0]).toEqual(['confirmed', ['extraction_conflict']])
    // 对那一行以不认可附上编辑这边的数：不是新的分歧
    expect(settle([review(4, ed, 'endorse', ROW, -0.42), review(5, c3, 'dispute', other, -0.42)])[0]).toEqual(['confirmed', []])
  })
  it('换行号：看的是谁对这个位置说过、没收回、没被回应的数字，不是对方那行眼下生效的那份', () => {
    const O2 = 'row:o2'
    const say = (n: number, by: EvidenceTagActor, value: number, outcome = 'ADHD-RS', note: string | null = null) =>
      ann(n, by, 'row', 'add', O2, { ...input(value, 'o2'), context: { ...input(value, 'o2').context, outcome } }, note)
    const first = (list: EvidenceAnnotation[]) => {
      const all = [row(1, c1, -0.42), review(2, ed, 'endorse'), ...list]
      const byId = new Map(all.map((a) => [a.id, a]))
      const rows = resolveAnnotations(all).map((decision) => ({ decision, input: byId.get(decision.effective_id!)!.payload as ReturnType<typeof input> }))
      reconcileRows(rows)
      const own = rows.find((r) => r.decision.subject === ROW)!.decision
      expect(own.state).toBe('confirmed')
      return own.issues
    }
    const marked = ['extraction_conflict']
    const answer = (n: number) => review(n, ed, 'endorse', ROW, -0.42)
    // 对方那行后来又有人提了一致的数：先前那个不同的数还在
    expect(first([say(3, c2, -0.72), say(4, c3, -0.42)])).toEqual(marked)
    expect(first([say(3, c2, -0.42), review(4, c3, 'endorse', O2, -0.72)])).toEqual(marked)
    expect(first([say(3, c2, -0.72), say(4, c3, -0.42), answer(5)])).toEqual([])
    expect(first([say(3, c2, -0.72), answer(4), say(5, c3, -0.6), say(6, c4, -0.42)])).toEqual(marked)
    // 那一行还没人提交时就附上的数，也算对这个位置说的
    expect(first([review(3, c2, 'dispute', O2, -0.72), say(4, c3, -0.42)])).toEqual(marked)
    // 提出的人收回了、或只有模型提过：没有真人还在主张不同的数
    expect(first([say(3, c2, -0.72), review(4, c3, 'endorse', O2, -0.42), review(5, c2, 'unsure', O2)])).toEqual([])
    expect(first([say(3, model(), -0.72), review(4, c3, 'endorse', O2, -0.42)])).toEqual([])
    // 模型提的、有人点了认可：有真人站在那个数后面
    expect(first([say(3, model(), -0.72), review(4, c3, 'endorse', O2, -0.72)])).toEqual(marked)
    // 对别的结局说的数字，不算这个位置上的分歧
    const elsewhere = [say(3, c2, -0.72), answer(4), say(5, c3, -0.6, 'sleep'), review(6, c4, 'endorse', O2, -0.6), review(7, c3, 'unsure', O2)]
    expect(first(elsewhere)).toEqual([])
    // 那边的编辑只抄了别的结局，不算回应了这个位置上的数；写理由重交整行（换过结局）的算
    const moved = [say(3, c2, -0.72), say(4, c3, -0.6, 'sleep')]
    expect(first([...moved, review(5, ed2, 'endorse', O2, -0.6)])).toEqual(marked)
    expect(first([...moved, say(5, ed2, -0.6, 'sleep', 'wrong outcome')])).toEqual([])
    // 写理由重交之后又有编辑正确地重抄（别人或他自己）：整行的回应照旧；写理由的人收回了才失效
    const refiled = [...moved, say(5, ed2, -0.6, 'sleep', 'wrong outcome')]
    for (const by of [mt, ed2]) expect(first([...refiled, review(6, by, 'endorse', O2, -0.6)])).toEqual([])
    expect(first([...refiled, review(6, mt, 'endorse', O2, -0.6), review(7, ed2, 'unsure', O2)])).toEqual(marked)
    // 光点认可认的是当时那份：那份收回后退回到容差内的另一份，不算他附和了另一份
    const near = [say(3, c2, -0.428), answer(4), say(5, c3, -0.424), review(6, c4, 'endorse', O2)]
    expect(first(near)).toEqual([])
    expect(first([...near, review(7, c3, 'unsure', O2)])).toEqual([])
    // 后来的一份缺出处，抹不掉先前有出处的；缺出处的那份自己不拿来比
    const nowhere = (n: number, value: number) => ann(n, c3, 'row', 'add', O2, { ...input(value, 'o2'), context: { ...input(value, 'o2').context, locator: '' } })
    expect(first([say(3, c2, -0.72), nowhere(4, -0.42)])).toEqual(marked)
    const unsourced = ann(3, c2, 'row', 'add', O2, { ...input(-0.428, 'o2'), context: { ...input(-0.428, 'o2').context, locator: '' } })
    expect(first([unsourced, review(4, c4, 'endorse', O2), say(5, c2, -0.424)])).toEqual([])
    // 光点的认可按点的那一刻算：之后别人再提同一个数又收回，不翻出来
    const again = [say(3, c2, -0.72), review(4, c3, 'endorse', O2), review(5, c4, 'endorse', O2, -0.42), answer(6), say(7, c2, -0.72)]
    expect(first(again)).toEqual(marked)
    expect(first([...again, review(8, c2, 'unsure', O2)])).toEqual([])
    // 那边的编辑已经回应过的，这边不再标
    expect(first([say(3, c2, -0.72), say(4, ed2, -0.42, 'ADHD-RS', 'checked')])).toEqual([])
  })
})
