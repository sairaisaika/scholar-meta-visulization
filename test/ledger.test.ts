/**
 * 标签账本（规则在 `src/ledger.ts`，存储与门面在 `src/ledger-store.ts`）的用例，原先散在打标签与社区标注两个测试文件里，整块搬到这里（块内一字未改，编号照旧）：
 *   ③ 账本裁决：每人只算最新立场；人压过模型；最高一级内部分歧 ⇒ disputed；低置信模型断言不算；
 *   ④ 写入闸：低一级不能推翻高一级的结论、不能碰高一级的争议（要提修改申请）；同级或更高可以；
 *   ⑤ 修改申请：只有人；不能审自己的；层级要够（审核门槛与所涉标签的现行结论）；通过后以审核人名义写断言、即生效，同级要改得再申请；撤回只限申请人；
 *   ⑥ 账本门面端到端与写入细节；优待自己人：层级顺序与审核门槛是策略参数，接入方自己排；
 *   ⑧ 结论用到统计上：只有 present 计入、争议先不计入；图注标出模型决定与争议排除；服务接了账本就按它算，账本取不到回 unavailable；
 *   ① 比例裁决 `assessQuorum`：Wilson 区间与独立闭式实现（math.erf 二分反解 z）逐个对过；门槛 / 置信度 / 最少人数 / 挑战规则；
 *   ② 账本按层启用比例裁决：贡献者层 pending 不出现在结论里；编辑层照旧按一致 / 分歧；不设 quorum 行为与 0.5.0 相同。
 * 前五组（③ 到 ⑧）来自打标签的测试，用上半截的夹具；后两组（① ②）来自社区标注的测试，用下半截的夹具。
 */
import { createVocabularyTagger, runTagger } from '../src/tagging'
import { createEvidenceService, createMemoryOnsiteSource } from '../src/service'
import {
  applyWorkTags, resolveWorkTags, checkAssertion, openChangeRequest, decideChangeRequest, withdrawChangeRequest,
  assessQuorum, DEFAULT_QUORUM_RULE, resolveWorkTagsWithPending, DEFAULT_LEDGER_POLICY,
} from '../src/ledger'
import { createMemoryTagLedgerStore, createTagLedger } from '../src/ledger-store'
import { ledgerPolicyFromSettings, defaultSettings } from '../src/settings'
import { presentWorkTags, presentChangeRequests, presentTagSuggestions } from '../src/present'
import type { EvidenceTagActor, EvidenceTagAssertion } from '../src/types'

// ── 夹具（③ 到 ⑧）────────────────────────────────────────────────────────────────
const editor: EvidenceTagActor = { kind: 'person', id: 'ed-1', tier: 'editor' }
const editor2: EvidenceTagActor = { kind: 'person', id: 'ed-2', tier: 'editor' }
const maintainer: EvidenceTagActor = { kind: 'person', id: 'mt-1', tier: 'maintainer' }
const contributor: EvidenceTagActor = { kind: 'person', id: 'c-1', tier: 'contributor' }
const modelA: EvidenceTagActor = { kind: 'model', id: 'vocab', tier: 'model', model_version: '1' }
const modelB: EvidenceTagActor = { kind: 'model', id: 'llm', tier: 'model', model_version: '2026-09' }
let seq = 0
const as = (by: EvidenceTagActor, op: 'add' | 'remove', tag: string, at: string, confidence: number | null = null): EvidenceTagAssertion => ({
  id: `a${++seq}`, work_id: 'openalex:W1', tag_key: tag.toLowerCase(), tag_label: tag, op, by, confidence, at, note: null, request_id: null,
})

describe('③ 裁决', () => {
  // @spec SMV-LEDGER-001
  it('人压过模型；每人只算最新立场', () => {
    const tags = resolveWorkTags([
      as(modelA, 'add', 'ADHD', '2026-01-01', 0.9), as(modelB, 'add', 'ADHD', '2026-01-02', 0.8),
      as(contributor, 'remove', 'ADHD', '2026-01-03'),
      as(contributor, 'add', 'ADHD', '2026-01-04'), // 改主意
    ])
    expect(tags).toEqual([expect.objectContaining({ tag_key: 'adhd', state: 'present', decided_by: 'contributor', support: { model: { add: 2, remove: 0 }, contributor: { add: 1, remove: 0 } } })])
  })
  it('特征：同一时刻的两条按编号的字符串比，大的算最新；与先后写进来的次序无关', () => {
    const at = '2026-01-05'
    const add: EvidenceTagAssertion = { ...as(contributor, 'add', 'ADHD', at), id: 'x-2' }
    const remove: EvidenceTagAssertion = { ...as(contributor, 'remove', 'ADHD', at), id: 'x-10' }
    // 'x-2' > 'x-10'（按字符串比，不按数）：留下的是 add
    expect(resolveWorkTags([add, remove]).map((t) => [t.state, t.support])).toEqual([['present', { contributor: { add: 1, remove: 0 } }]])
    expect(resolveWorkTags([remove, add]).map((t) => [t.state, t.support])).toEqual([['present', { contributor: { add: 1, remove: 0 } }]])
  })
  it('特征：「同一个人」按 种类:编号 认——同编号的人与模型是两个表态者，同种类同编号、层级不同的仍是一个', () => {
    const person: EvidenceTagActor = { kind: 'person', id: 'same', tier: 'contributor' }
    const model: EvidenceTagActor = { kind: 'model', id: 'same', tier: 'model', model_version: '1' }
    const two = resolveWorkTags([as(person, 'add', 'ADHD', '2026-01-01'), as(model, 'add', 'ADHD', '2026-01-02', 0.9)])
    expect(two.map((t) => t.support)).toEqual([{ contributor: { add: 1, remove: 0 }, model: { add: 1, remove: 0 } }])
    const promoted: EvidenceTagActor = { ...person, tier: 'editor' }
    const one = resolveWorkTags([as(person, 'add', 'ADHD', '2026-01-01'), as(promoted, 'remove', 'ADHD', '2026-01-02')])
    expect(one.map((t) => [t.state, t.support])).toEqual([['absent', { editor: { add: 0, remove: 1 } }]])
  })
  // @spec SMV-LEDGER-002
  it('最高一级内部意见不一 ⇒ disputed（不投票）；更高一级表态后按它', () => {
    const base = [as(editor, 'add', 'Sleep', '2026-01-01'), as(editor2, 'remove', 'Sleep', '2026-01-02'), as(modelA, 'add', 'Sleep', '2026-01-01', 0.9)]
    expect(resolveWorkTags(base)[0]).toMatchObject({ state: 'disputed', decided_by: 'editor' })
    expect(resolveWorkTags([...base, as(maintainer, 'remove', 'Sleep', '2026-01-05')])[0]).toMatchObject({ state: 'absent', decided_by: 'maintainer' })
  })
  // @spec SMV-LEDGER-002
  it('同一级里二对一仍然是争议（不取多数）：两个说有一个说没有、一个说有两个说没有都一样', () => {
    const editor3: EvidenceTagActor = { ...editor2, id: 'editor-3' }
    expect(resolveWorkTags([as(editor, 'add', 'Sleep', '2026-01-01'), as(editor2, 'add', 'Sleep', '2026-01-02'), as(editor3, 'remove', 'Sleep', '2026-01-03')])[0])
      .toMatchObject({ state: 'disputed', decided_by: 'editor', support: { editor: { add: 2, remove: 1 } } })
    expect(resolveWorkTags([as(editor, 'add', 'Sleep', '2026-01-01'), as(editor2, 'remove', 'Sleep', '2026-01-02'), as(editor3, 'remove', 'Sleep', '2026-01-03')])[0])
      .toMatchObject({ state: 'disputed', decided_by: 'editor', support: { editor: { add: 1, remove: 2 } } })
  })
  // @spec SMV-LEDGER-003
  it('模型的最新立场没把握 ⇒ 没有立场（不回退到它更早的高置信结论）', () => {
    expect(resolveWorkTags([as(modelA, 'add', 'Diet', '2026-01-01', 0.9), as(modelA, 'add', 'Diet', '2026-02-01', 0.2)])).toEqual([])
    const mixed = resolveWorkTags([as(modelA, 'add', 'Diet', '2026-01-01', 0.9), as(modelA, 'add', 'Diet', '2026-02-01', 0.2), as(modelB, 'add', 'Diet', '2026-01-01', 0.6)])
    expect(mixed[0]).toMatchObject({ state: 'present', support: { model: { add: 1, remove: 0 } }, last_changed: '2026-01-01' })
  })
  it('低于置信门槛的模型断言不算；没给置信度的照算', () => {
    expect(resolveWorkTags([as(modelA, 'add', 'Diet', '2026-01-01', 0.3)])).toEqual([])
    expect(resolveWorkTags([as(modelA, 'add', 'Diet', '2026-01-01', null)])[0].state).toBe('present')
    const strict = { ...ledgerPolicyFromSettings({ ...defaultSettings(), 'ledger.modelMinConfidence': 95 }), tierOrder: ['maintainer', 'editor', 'contributor', 'model'] as const }
    expect(resolveWorkTags([as(modelA, 'add', 'Diet', '2026-01-01', 0.9)], strict)).toEqual([])
  })
})

describe('④ 写入闸', () => {
  const current = resolveWorkTags([as(editor, 'add', 'ADHD', '2026-01-01')])[0]
  // @spec SMV-LEDGER-005
  it('低一级推翻高一级的结论 ⇒ needs_change_request；附和可以；同级或更高可以', () => {
    expect(checkAssertion(current, { op: 'remove', by: contributor })).toEqual({ ok: false, refusal: 'needs_change_request' })
    expect(checkAssertion(current, { op: 'remove', by: modelA })).toEqual({ ok: false, refusal: 'needs_change_request' })
    expect(checkAssertion(current, { op: 'add', by: modelA })).toEqual({ ok: true })
    expect(checkAssertion(current, { op: 'remove', by: editor2 })).toEqual({ ok: true })
    expect(checkAssertion(current, { op: 'remove', by: maintainer })).toEqual({ ok: true })
    expect(checkAssertion(undefined, { op: 'remove', by: modelA })).toEqual({ ok: true })
  })
  it('高一级的争议低一级不能碰', () => {
    const disputed = resolveWorkTags([as(editor, 'add', 'X', '2026-01-01'), as(editor2, 'remove', 'X', '2026-01-02')])[0]
    expect(checkAssertion(disputed, { op: 'add', by: contributor })).toEqual({ ok: false, refusal: 'needs_change_request' })
  })
})

describe('⑤ 修改申请', () => {
  const open = () => openChangeRequest({ id: 'r1', work_id: 'openalex:W1', changes: [{ op: 'remove', tag: 'ADHD' }], by: contributor, reason: 'The paper is about autism.', at: '2026-02-01' })
  it('只有人能申请；作品 id 要认得出；要有改动和理由；标签要合法', () => {
    expect(open()).toMatchObject({ ok: true, value: { status: 'open', changes: [{ op: 'remove', tag_key: 'adhd', tag_label: 'ADHD' }] } })
    expect(openChangeRequest({ id: 'r', work_id: 'onsite:1', changes: [{ op: 'add', tag: 'x' }], by: modelA, reason: 'r', at: 't' })).toEqual({ ok: false, refusal: 'not_a_person' })
    expect(openChangeRequest({ id: 'r', work_id: 'w', changes: [{ op: 'add', tag: 'x' }], by: editor, reason: 'r', at: 't' })).toEqual({ ok: false, refusal: 'invalid_work' })
    expect(openChangeRequest({ id: 'r', work_id: 'onsite:1', changes: [], by: editor, reason: 'r', at: 't' })).toEqual({ ok: false, refusal: 'empty_request' })
    expect(openChangeRequest({ id: 'r', work_id: 'onsite:1', changes: [{ op: 'add', tag: 'x' }], by: editor, reason: '  ', at: 't' })).toEqual({ ok: false, refusal: 'empty_request' })
    expect(openChangeRequest({ id: 'r', work_id: 'onsite:1', changes: [{ op: 'add', tag: '  ' }], by: editor, reason: 'r', at: 't' })).toEqual({ ok: false, refusal: 'invalid_tag' })
  })
  // @spec SMV-LEDGER-006
  it('审核：不能审自己的；层级要 ≥ 门槛且 ≥ 现行结论；通过后以审核人名义写断言', () => {
    const req = (open() as { ok: true; value: import('../src/types').EvidenceTagChangeRequest }).value
    const current = resolveWorkTags([as(maintainer, 'add', 'ADHD', '2026-01-01')])
    let n = 0
    const newId = () => `new${++n}`
    expect(decideChangeRequest(req, { decision: 'accept', by: contributor, at: 't', current, newId })).toEqual({ ok: false, refusal: 'self_review' })
    expect(decideChangeRequest(req, { decision: 'accept', by: editor, at: 't', current, newId })).toEqual({ ok: false, refusal: 'insufficient_tier' }) // 现行结论是维护者给的
    const r = decideChangeRequest(req, { decision: 'accept', by: maintainer, note: 'agreed', at: '2026-02-02', current, newId })
    if (!r.ok) throw new Error(r.refusal)
    expect(r.value.request).toMatchObject({ status: 'accepted', decided_by: maintainer, decided_at: '2026-02-02', decision_note: 'agreed' })
    expect(r.value.assertions).toEqual([{ id: 'new1', work_id: 'openalex:W1', tag_key: 'adhd', tag_label: 'ADHD', op: 'remove', by: maintainer, confidence: null, at: '2026-02-02', note: 'agreed', request_id: 'r1' }])
    expect(decideChangeRequest(r.value.request, { decision: 'reject', by: maintainer, at: 't', current, newId })).toEqual({ ok: false, refusal: 'not_open' })
  })
  it('撤回只限申请人，且只在 open 时', () => {
    const req = (open() as { ok: true; value: import('../src/types').EvidenceTagChangeRequest }).value
    expect(withdrawChangeRequest(req, editor, 't')).toEqual({ ok: false, refusal: 'not_requester' })
    expect(withdrawChangeRequest(req, contributor, 't')).toMatchObject({ ok: true, value: { status: 'withdrawn' } })
  })
})

describe('⑥ 账本门面（端到端）与优待自己人', () => {
  // @spec SMV-LEDGER-007
  it('模型建议 → 贡献者想去掉被拒 → 提申请 → 编辑通过 → 结论改变；全程留痕', async () => {
    const store = createMemoryTagLedgerStore()
    let n = 0
    let t = 0
    const ledger = createTagLedger({ store, newId: () => `id${++n}`, now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, ++t)) })
    const tagger = createVocabularyTagger({ entries: [{ tag: 'ADHD' }, { tag: 'Sleep' }] })
    const run = (await runTagger(tagger, { work_id: 'openalex:W9', title: 'ADHD and sleep' }))!
    const w = await ledger.submitSuggestions('openalex:W9', run.suggestions, { id: tagger.id, version: tagger.version })
    expect(w.written.map((a) => [a.tag_key, a.by.kind, a.by.model_version, a.confidence])).toEqual([['adhd', 'model', '1', 0.7], ['sleep', 'model', '1', 0.7]])
    await ledger.assert('openalex:W9', [{ op: 'add', tag: 'ADHD' }], editor) // 编辑确认
    const blocked = await ledger.assert('openalex:W9', [{ op: 'remove', tag: 'ADHD' }], contributor)
    expect(blocked).toEqual({ written: [], unchanged: [], refused: [{ tag: 'ADHD', refusal: 'needs_change_request' }] })
    const req = await ledger.requestChange('openalex:W9', [{ op: 'remove', tag: 'ADHD' }], contributor, 'Mentions ADHD only as an exclusion criterion.')
    if (!req.ok) throw new Error(req.refusal)
    expect((await ledger.openRequests('openalex:W9')).map((r) => r.id)).toEqual([req.value.id])
    const d = await ledger.decide(req.value.id, 'accept', editor2, 'Checked the methods section.')
    expect(d.ok).toBe(true)
    const tags = await ledger.workTags('openalex:W9')
    // 通过即生效：编辑乙审核通过的「去掉」在编辑这一级说了算，编辑甲之前的「有」不再构成争议
    expect(tags.map((x) => [x.tag_key, x.state, x.decided_by, x.request_id])).toEqual([['adhd', 'absent', 'editor', req.value.id], ['sleep', 'present', 'model', null]])
    const rows = presentWorkTags(tags, { locale: 'zh' })
    expect(rows.find((r) => r.tag_key === 'adhd')).toMatchObject({ counted: false, reviewed: true, text: '没有（经编辑审核）' })
    // 经审核的结论：同级不能直接推翻（要再提申请），更高一级可以直接改
    // 编辑甲重申原立场：已在档、不重复写，也推翻不了审核结论；编辑乙想改回「有」：得再提申请
    expect(await ledger.assert('openalex:W9', [{ op: 'add', tag: 'ADHD' }], editor)).toEqual({ written: [], unchanged: ['adhd'], refused: [] })
    expect(await ledger.assert('openalex:W9', [{ op: 'add', tag: 'ADHD' }], editor2)).toEqual({ written: [], unchanged: [], refused: [{ tag: 'ADHD', refusal: 'needs_change_request' }] })
    expect((await ledger.workTags('openalex:W9')).find((x) => x.tag_key === 'adhd')).toMatchObject({ state: 'absent', request_id: req.value.id })
    expect(presentChangeRequests(await store.listRequests({}), { locale: 'en' })[0]).toMatchObject({
      status_text: 'Accepted', changes_text: 'Add: —; remove: ADHD', requester_id: 'c-1', requester_tier_text: 'contributor', reviewer_id: 'ed-2', decided_at: '2026-01-01',
    })
    expect(presentTagSuggestions(run.suggestions, { locale: 'en' })[0].confidence_text).toBe('Confidence 70%')
    expect(await ledger.decide('nope', 'accept', editor, null)).toEqual({ ok: false, refusal: 'not_found' })
    expect((await ledger.assert('openalex:W9', [{ op: 'add', tag: 'ADHD' }], maintainer)).written).toHaveLength(1)
    expect((await ledger.workTags('openalex:W9')).find((x) => x.tag_key === 'adhd')).toMatchObject({ state: 'present', decided_by: 'maintainer', request_id: null })
  })
  it('经审核的结论：同一级后来又通过的申请覆盖前一个；同级没经审核的分歧照样是争议', () => {
    const reviewed = (by: EvidenceTagActor, op: 'add' | 'remove', at: string, request_id: string): EvidenceTagAssertion => ({ ...as(by, op, 'X', at), request_id })
    const first = resolveWorkTags([as(editor, 'add', 'X', '2026-01-01'), reviewed(editor2, 'remove', '2026-01-02', 'r1')])[0]
    expect(first).toMatchObject({ state: 'absent', decided_by: 'editor', request_id: 'r1' })
    const third: EvidenceTagActor = { kind: 'person', id: 'ed-3', tier: 'editor' }
    const second = resolveWorkTags([as(editor, 'add', 'X', '2026-01-01'), reviewed(editor2, 'remove', '2026-01-02', 'r1'), reviewed(third, 'add', '2026-01-03', 'r2')])[0]
    expect(second).toMatchObject({ state: 'present', request_id: 'r2' })
    expect(resolveWorkTags([as(editor, 'add', 'X', '2026-01-01'), as(editor2, 'remove', 'X', '2026-01-02')])[0]).toMatchObject({ state: 'disputed', request_id: null })
    // 写入闸：同级对经审核的结论表同意可以，唱反调要申请；对没经审核的结论同级可以直接表态
    expect(checkAssertion(first, { op: 'remove', by: editor })).toEqual({ ok: true })
    expect(checkAssertion(first, { op: 'add', by: editor })).toEqual({ ok: false, refusal: 'needs_change_request' })
    expect(checkAssertion({ ...first, request_id: null }, { op: 'add', by: editor })).toEqual({ ok: true })
    expect(checkAssertion(first, { op: 'add', by: maintainer })).toEqual({ ok: true })
  })
  // @spec SMV-LEDGER-004
  it('层级顺序由接入方排：比如把自家编辑排在社区维护者之上', () => {
    const house: EvidenceTagActor = { kind: 'person', id: 'house-editor', tier: 'editor' }
    const community: EvidenceTagActor = { kind: 'person', id: 'community-maintainer', tier: 'maintainer' }
    const assertions = [as(community, 'add', 'X', '2026-01-01'), as(house, 'remove', 'X', '2026-01-02')]
    expect(resolveWorkTags(assertions)[0].state).toBe('present')
    const favourHouse = { tierOrder: ['editor', 'maintainer', 'contributor', 'model'] as const, modelMinConfidence: 0.5, reviewTier: 'editor' as const }
    expect(resolveWorkTags(assertions, favourHouse)[0]).toMatchObject({ state: 'absent', decided_by: 'editor' })
  })
})

describe('⑥ 账本门面的写入细节', () => {
  const setup = () => {
    let n = 0
    return createTagLedger({ store: createMemoryTagLedgerStore(), newId: () => `id${++n}`, now: () => new Date('2026-03-01T00:00:00Z') })
  }
  it('同一次写入里同一个标签只留最后一条；与现有立场相同的不重复写；层级变了算新立场', async () => {
    const ledger = setup()
    const w1 = await ledger.assert('openalex:W5', [{ op: 'add', tag: 'Sleep' }, { op: 'remove', tag: '#sleep' }, { op: 'add', tag: 'ADHD' }], contributor)
    expect(w1.written.map((a) => [a.tag_key, a.op])).toEqual([['sleep', 'remove'], ['adhd', 'add']])
    const w2 = await ledger.assert('openalex:W5', [{ op: 'remove', tag: 'Sleep' }, { op: 'add', tag: 'ADHD' }], contributor)
    expect(w2).toEqual({ written: [], unchanged: ['sleep', 'adhd'], refused: [] })
    const promoted: EvidenceTagActor = { ...contributor, tier: 'editor' }
    expect((await ledger.assert('openalex:W5', [{ op: 'add', tag: 'ADHD' }], promoted)).written).toHaveLength(1)
    expect((await ledger.workTags('openalex:W5')).find((t) => t.tag_key === 'adhd')).toMatchObject({ decided_by: 'editor' })
  })
  it('模型置信度夹到 [0, 1]；置信度变了算新立场', async () => {
    const ledger = setup()
    const a = await ledger.assert('doi:10.1000/x', [{ op: 'add', tag: 'Diet', confidence: 7 }], modelA)
    expect(a.written[0].confidence).toBe(1)
    expect((await ledger.assert('doi:10.1000/x', [{ op: 'add', tag: 'Diet', confidence: 1 }], modelA)).unchanged).toEqual(['diet'])
    expect((await ledger.assert('doi:10.1000/x', [{ op: 'add', tag: 'Diet', confidence: 0.6 }], modelA)).written).toHaveLength(1)
  })
  // @spec SMV-TAG-003
  it('作品 id 归一：不同写法落到同一个键；认不出的整批拒收', async () => {
    const ledger = setup()
    await ledger.assert('https://doi.org/10.1000/ABC', [{ op: 'add', tag: 'Sleep' }], editor)
    expect((await ledger.workTags('doi:10.1000/abc')).map((t) => t.tag_key)).toEqual(['sleep'])
    expect(await ledger.assert('not a work', [{ op: 'add', tag: 'Sleep' }], editor)).toEqual({ written: [], unchanged: [], refused: [{ tag: 'Sleep', refusal: 'invalid_work' }] })
    expect(await ledger.requestChange('nope', [{ op: 'add', tag: 'Sleep' }], editor, 'why')).toEqual({ ok: false, refusal: 'invalid_work' })
    expect(await ledger.workTags('nope')).toEqual([])
    expect(await ledger.openRequests('nope')).toEqual([])
  })
})

describe('⑧ 结论用到统计上', () => {
  const rec = (id: string, tags: string[], doi: string | null = null) => ({ id, doi, tags })
  const wt = (tag_key: string, state: 'present' | 'absent' | 'disputed', decided_by: EvidenceTagActor['tier'], label = tag_key) =>
    ({ tag_key, label, state, decided_by, support: {}, last_changed: '2026-01-01' })
  it('merge：去掉 absent / disputed，加上 present，账本没说的照旧；按 id 或 DOI 对上', () => {
    const decisions = new Map([
      ['onsite:1', [wt('adhd', 'absent', 'editor'), wt('sleep', 'present', 'model', 'Sleep'), wt('diet', 'disputed', 'editor')]],
      ['https://doi.org/10.1000/Z', [wt('anxiety', 'present', 'contributor', 'Anxiety')]],
    ])
    const r = applyWorkTags([rec('onsite:1', ['ADHD', 'Diet', 'Mood']), rec('onsite:2', ['ADHD'], '10.1000/z'), rec('onsite:3', ['ADHD'])], decisions)
    expect(r.records.map((x) => x.tags)).toEqual([['Mood', 'Sleep'], ['ADHD', 'Anxiety'], ['ADHD']])
    expect(r.stats).toEqual({ works_with_decisions: 2, added: 2, removed: 2, disputed_excluded: 1, model_decided: 1 })
    expect(r.caveats).toEqual(['model_decided_tags', 'disputed_tags_excluded'])
  })
  it('ledger_only：只用账本判 present 的；没有结论的记录没有标签', () => {
    const r = applyWorkTags([rec('onsite:1', ['ADHD', 'Mood']), rec('onsite:2', ['ADHD'])], new Map([['onsite:1', [wt('adhd', 'present', 'editor', 'ADHD')]]]), { mode: 'ledger_only' })
    expect(r.records.map((x) => x.tags)).toEqual([['ADHD'], []])
    expect(r.caveats).toEqual([])
  })
  // @spec SMV-LEDGER-008
  it('服务接了账本：计数按裁决后的标签算，图注带上；ledger.apply=off 时不用；账本取不到 ⇒ unavailable', async () => {
    const articles = [
      { id: 1, title: 'A', tags: ['ADHD', 'Sleep'], year: 2024 },
      { id: 2, title: 'B', tags: ['ADHD'], year: 2024 },
      { id: 3, title: 'C', tags: ['ADHD', 'Diet'], year: 2025 },
    ]
    const ledger = createTagLedger({ store: createMemoryTagLedgerStore() })
    await ledger.assert('onsite:2', [{ op: 'remove', tag: 'ADHD' }], editor)
    await ledger.submitSuggestions('onsite:3', [{ tag_key: 'sleep', label: 'Sleep', confidence: 0.9, rationale: null }], { id: 'm', version: '1' })
    const service = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), workTags: ledger })
    const tc = await service.getTagCounts('adhd')
    if (!tc.ok) throw new Error(tc.error)
    expect(tc.data.total).toBe(2)
    const tagSeries = tc.data.series.find((x) => x.dimension === 'tag')!
    expect(tagSeries.caveats).toContain('model_decided_tags')
    expect(tc.data.tag_graph!.caveats).toContain('model_decided_tags')
    const g = await service.getTagGraph({ minSupport: 1 })
    if (!g.ok) throw new Error(g.error)
    expect(g.data.nodes.find((n) => n.key === 'sleep')!.count).toBe(2)
    expect(g.data.caveats).toContain('model_decided_tags')

    // 模型决定的标签只在被筛掉的记录上 ⇒ 不带这条图注
    const more = [...articles, { id: 5, title: 'E', tags: ['Anxiety'], year: 2024 }, { id: 6, title: 'F', tags: ['Anxiety'], year: 2024 }]
    await ledger.assert('onsite:5', [{ op: 'remove', tag: 'Anxiety' }], editor)
    await ledger.submitSuggestions('onsite:5', [{ tag_key: 'sleep', label: 'Sleep', confidence: 0.9, rationale: null }], { id: 'm', version: '1' })
    const tcAnx = await createEvidenceService({ onsite: createMemoryOnsiteSource(more), workTags: ledger }).getTagCounts('anxiety')
    if (!tcAnx.ok) throw new Error(tcAnx.error)
    expect(tcAnx.data.total).toBe(1)
    expect(tcAnx.data.series.find((x) => x.dimension === 'tag')!.caveats).not.toContain('model_decided_tags')

    const off = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), workTags: ledger, settings: { 'ledger.apply': 'off' } })
    const tcOff = await off.getTagCounts('adhd')
    expect(tcOff.ok && tcOff.data.total).toBe(3)

    const broken = createEvidenceService({
      onsite: createMemoryOnsiteSource(articles), log: () => {},
      workTags: { forWorks: async () => { throw new Error('db down') } },
    })
    expect(await broken.getTagCounts('adhd')).toEqual({ ok: false, error: 'unavailable' })
  })
})

// ── 夹具（① ②）──────────────────────────────────────────────────────────────────
const close = (a: number | null, b: number, tol = 1e-9) => { expect(a).not.toBeNull(); expect(Math.abs(a! - b)).toBeLessThanOrEqual(tol) }
const person = (id: string, tier: EvidenceTagActor['tier']): EvidenceTagActor => ({ kind: 'person', id, tier })
const asrt = (by: EvidenceTagActor, op: 'add' | 'remove', tag: string, at: string, request: string | null = null): EvidenceTagAssertion => ({
  id: `${by.id}-${tag}-${at}`, work_id: 'doi:10.1/x', tag_key: tag.toLowerCase(), tag_label: tag, op, by, confidence: null, at, note: null, request_id: request,
})
const c1 = person('gh:1', 'contributor'); const c2 = person('gh:2', 'contributor'); const c3 = person('gh:3', 'contributor')
const ed = person('gh:9', 'editor')

describe('① 比例裁决 assessQuorum', () => {
  // 参考值：独立闭式实现（Brown, Cai & DasGupta 2001 式 4），z 由 math.erf 二分反解；两侧 80% ⇒ z = 1.2815515655446004
  // @spec SMV-QUORUM-003
  it.each<[number, number, number, number, string]>([
    [1, 0, 0.3784475032253529, 1, 'pending'],
    [2, 0, 0.5490923699884755, 1, 'accepted'],
    [3, 1, 0.43254145036907754, 0.9219192523148821, 'pending'],   // 1 个反对未达 min_disputers ⇒ 不入 n：实际按 3:0 算（见下一组）
    [4, 1, 0.5135414727563554, 0.9381042509712396, 'accepted'],
    [1, 1, 0.1642517200298993, 0.8357482799701007, 'disputed'],
    [1, 4, 0.06189574902876033, 0.4864585272436445, 'rejected'],
    [7, 3, 0.4973717052397509, 0.8462008219240327, 'disputed'],
    [8, 2, 0.6015960115342782, 0.9137627792113974, 'accepted'],
    [0, 2, 0, 0.45090763001152445, 'rejected'],
  ])('%i:%i（反对计票时）', (add, remove, low, high, state) => {
    // min_disputers 设 1：所有反对都入 n，直接对表
    const r = assessQuorum({ add, remove }, { ...DEFAULT_QUORUM_RULE, min_disputers: 1 })
    close(r.quorum.ci_low, low)
    close(r.quorum.ci_high, high)
    expect(r.quorum.n).toBe(add + remove)
    expect(r.state).toBe(state === 'pending' && add === 3 ? 'disputed' : state) // 3:1 全计票时跨门槛且两边有人 ⇒ disputed
  })
  // @spec SMV-QUORUM-005
  it('挑战规则：反对人数不到 min_disputers 不入 n，只标 challenged；到了才计票', () => {
    const one = assessQuorum({ add: 2, remove: 1 })
    expect(one).toMatchObject({ state: 'accepted', quorum: { n: 2, add: 2, remove: 0, challengers: 1, challenged: true } })
    const two = assessQuorum({ add: 2, remove: 2 })
    expect(two.state).toBe('disputed')
    expect(two.quorum).toMatchObject({ n: 4, challenged: false, challengers: 0 })
    close(two.quorum.ci_low, 0.23024, 1e-5)
  })
  // @spec SMV-QUORUM-001
  it('min_independent：一个人说有只是 pending；unsure 不入 n', () => {
    const r = assessQuorum({ add: 1, remove: 0, unsure: 3 })
    expect(r.state).toBe('pending')
    expect(r.quorum).toMatchObject({ n: 1, unsure: 3 })
    expect(assessQuorum({ add: 1, remove: 0 }, { ...DEFAULT_QUORUM_RULE, min_independent: 1 }).state).toBe('pending') // 1/1 下界 0.378 < 0.5
    expect(assessQuorum({ add: 0, remove: 0 }).quorum.ci_low).toBeNull()
  })
  // @spec SMV-QUORUM-003
  it('置信度旋钮：一致同意首次 accepted 所需人数 0.8 → 2、0.9 → 3、0.95 → 4；有 1 人反对（计票）时 0.8 → 5 人', () => {
    const rule = (confidence: number) => ({ ...DEFAULT_QUORUM_RULE, confidence, min_disputers: 1 })
    expect(assessQuorum({ add: 2, remove: 0 }, rule(0.9)).state).toBe('pending')
    expect(assessQuorum({ add: 3, remove: 0 }, rule(0.9)).state).toBe('accepted')
    expect(assessQuorum({ add: 3, remove: 0 }, rule(0.95)).state).toBe('pending')
    expect(assessQuorum({ add: 4, remove: 0 }, rule(0.95)).state).toBe('accepted')
    expect(assessQuorum({ add: 3, remove: 1 }, rule(0.8)).state).toBe('disputed')
    expect(assessQuorum({ add: 4, remove: 1 }, rule(0.8)).state).toBe('accepted')
    close(assessQuorum({ add: 3, remove: 0 }, rule(0.9)).quorum.z, 1.6448536269514715, 1e-8)
  })
  // @spec SMV-QUORUM-008
  it('参数不合法按缺省算，不抛错', () => {
    const r = assessQuorum({ add: 2, remove: 0 }, { tier: 'contributor', threshold: 2, confidence: 0, min_independent: -1, min_disputers: 1.5 })
    expect(r.quorum).toMatchObject({ threshold: 0.5, confidence: 0.8, min_independent: 2 })
    expect(r.state).toBe('accepted')
  })
})

describe('② 账本按层启用比例裁决', () => {
  const policy = { ...DEFAULT_LEDGER_POLICY, quorum: DEFAULT_QUORUM_RULE }
  // @spec SMV-QUORUM-001
  it('贡献者层：一人 ⇒ pending（不在结论里，单列）；两人一致 ⇒ present 带 quorum；一人反对只算挑战', () => {
    const one = resolveWorkTagsWithPending([asrt(c1, 'add', 'ADHD', '2026-01-01')], policy)
    expect(one.tags).toEqual([])
    expect(one.pending).toHaveLength(1)
    expect(one.pending[0]).toMatchObject({ tag_key: 'adhd', quorum: { n: 1, add: 1 } })
    const two = resolveWorkTags([asrt(c1, 'add', 'ADHD', '2026-01-01'), asrt(c2, 'add', 'ADHD', '2026-01-02'), asrt(c3, 'remove', 'ADHD', '2026-01-03')], policy)
    expect(two).toHaveLength(1)
    expect(two[0]).toMatchObject({ state: 'present', decided_by: 'contributor', support: { contributor: { add: 2, remove: 1 } }, quorum: { n: 2, challenged: true, challengers: 1 } })
  })
  // @spec SMV-QUORUM-006
  it('编辑层照旧：一致即生效、分歧即争议，不带 quorum；编辑压过贡献者的比例结论', () => {
    const r = resolveWorkTags([asrt(c1, 'add', 'ADHD', '2026-01-01'), asrt(c2, 'add', 'ADHD', '2026-01-02'), asrt(ed, 'remove', 'ADHD', '2026-01-03')], policy)
    expect(r[0]).toMatchObject({ state: 'absent', decided_by: 'editor' })
    expect(r[0]!.quorum).toBeUndefined()
  })
  // @spec SMV-QUORUM-009
  it('不设 quorum ⇒ 与 0.5.0 逐字相同（同级一致 present，分歧 disputed）', () => {
    const base = [asrt(c1, 'add', 'ADHD', '2026-01-01'), asrt(c2, 'remove', 'ADHD', '2026-01-02')]
    expect(resolveWorkTags(base)[0]).toMatchObject({ state: 'disputed', decided_by: 'contributor' })
    expect('quorum' in resolveWorkTags(base)[0]!).toBe(false)
    expect(resolveWorkTags([asrt(c1, 'add', 'ADHD', '2026-01-01')])[0]!.state).toBe('present')
  })
  it('经审核的立场仍优先于比例', () => {
    const r = resolveWorkTags([asrt(c1, 'add', 'ADHD', '2026-01-01'), asrt(c2, 'add', 'ADHD', '2026-01-02'), asrt(c3, 'remove', 'ADHD', '2026-01-03', 'req-1')], policy)
    expect(r[0]).toMatchObject({ state: 'absent', request_id: 'req-1' })
  })
})
