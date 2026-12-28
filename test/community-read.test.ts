/**
 * 特征测试（只钉现状，不带场景标记）：读社区导出时对不成形输入的处理——清单、作品、裁决、附带文件各自
 * 缺字段、多字段、类型不对时读回什么、报哪一条、路径怎么写、先后如何。走公开入口 `readCommunityExport`。
 * 要把读取这一段搬出去、把读作品的长函数拆开，先有这一份。几处看着不像本意的现状照样钉住（见各例的注）。
 */
import { readCommunityExport, DEFAULT_COMMUNITY_POLICY } from '../src/community'
import { EVIDENCE_CONTRACT_VERSION } from '../src/types'

const MIN = { contract: EVIDENCE_CONTRACT_VERSION, export_version: 1, license: 'CC0-1.0' }
const read = (manifest: unknown, shards: readonly unknown[] = [], extras: Parameters<typeof readCommunityExport>[2] = {}) => {
  const r = readCommunityExport(manifest, shards, extras)
  if (!r.ok) throw new Error(`not ok: ${JSON.stringify(r.issues)}`)
  return r
}
const W = 'doi:10.1000/w1'
const decision = (over: Record<string, unknown> = {}) => ({ subject: 'tag:adhd', kind: 'tag', state: 'accepted', ...over })
/** 读一篇作品：回读到的那一篇（或 null）与问题清单 */
const work = (raw: unknown) => {
  const r = read(MIN, [[raw]])
  return { work: r.value.works[0] ?? null, issues: r.issues }
}
const at = (suffix = '') => `shards[0][0]${suffix}`

describe('特征：清单 readManifest', () => {
  it('只有三样必填的：其余全是缺省值', () => {
    const r = read(MIN)
    expect(r.issues).toEqual([])
    expect(r.value).toEqual({
      manifest: {
        contract: EVIDENCE_CONTRACT_VERSION, export_version: 1, generated_at: '', source_commit: null, label: 'Community annotations', license: 'CC0-1.0', repository: '',
        policy: {
          quorum: { tier: 'contributor', threshold: 0.5, confidence: 0.8, min_independent: 2, min_disputers: 2 },
          row: { require_re_extraction: true, tolerance: { relative: 0.005, absolute: 0.005 } },
          min_tier: { binding: 'editor', independence: 'editor', appraisal: 'editor' },
          model_min_confidence: 0.5,
        },
        facet_vocab: {}, concepts_version: '', maintainers: [], shards: [],
        counts: { works: 0, assertions: 0, contributors: 0, accepted: 0, pending: 0, disputed: 0, frames: 0 },
      },
      works: [], bindings: [], concepts: [], frames: [],
    })
    expect(r.value.manifest.policy).toEqual(DEFAULT_COMMUNITY_POLICY)
  })

  it('整份填对：原样读回；清单里多出来的字段不带出来', () => {
    const policy = {
      quorum: { tier: 'editor', threshold: 0.6, confidence: 0.9, min_independent: 3, min_disputers: 1, extra: 1 },
      row: { require_re_extraction: false, tolerance: { relative: 0.01, absolute: 0.02 } },
      min_tier: { binding: 'maintainer', independence: 'contributor', appraisal: 'maintainer' },
      model_min_confidence: 0.7,
    }
    const m = read({
      ...MIN, generated_at: '2026-10-01T00:00:00Z', source_commit: 'abc123', label: '  My platform  ', repository: 'https://example.org/r', policy,
      facet_vocab: { design: { values: ['rct', 'cohort'], maps_to: 'study_type', locator_required: true, extra: 1 } }, concepts_version: '3', maintainers: ['gh:1'],
      shards: [{ path: 'works/a.jsonl', bytes: 10, sha256: 'ABC', works: 2, extra: 1 }],
      counts: { works: 2, assertions: 9, contributors: 3, accepted: 4, pending: 5, disputed: 6, frames: 7, extra: 8 },
      secret: 'do not pass through',
    }).value.manifest
    expect(m).toEqual({
      contract: EVIDENCE_CONTRACT_VERSION, export_version: 1, generated_at: '2026-10-01T00:00:00Z', source_commit: 'abc123', label: 'My platform', license: 'CC0-1.0', repository: 'https://example.org/r',
      policy: { ...policy, quorum: { tier: 'editor', threshold: 0.6, confidence: 0.9, min_independent: 3, min_disputers: 1 } },
      facet_vocab: { design: { values: ['rct', 'cohort'], maps_to: 'study_type', locator_required: true } }, concepts_version: '3', maintainers: ['gh:1'],
      shards: [{ path: 'works/a.jsonl', bytes: 10, sha256: 'ABC', works: 2 }], // 哈希原样（这里不转小写）
      counts: { works: 2, assertions: 9, contributors: 3, accepted: 4, pending: 5, disputed: 6, frames: 7 },
    })
  })

  it('每个可选字段类型都不对：逐个落回缺省值，不报问题', () => {
    const r = read({
      ...MIN, generated_at: 7, source_commit: ['x'], label: '   ', repository: null,
      policy: {
        quorum: { tier: 'boss', threshold: '0.6', confidence: NaN, min_independent: Infinity, min_disputers: null },
        row: { require_re_extraction: 'no', tolerance: { relative: '0.01', absolute: undefined } },
        min_tier: { binding: 'boss', independence: 7, appraisal: null },
        model_min_confidence: '0.7',
      },
      facet_vocab: { design: { values: ['rct', 7, '', '  '], maps_to: 'zzz', locator_required: 'yes' }, bad: 'x', novalues: { maps_to: 'study_type' }, list: ['rct'] },
      concepts_version: 3, maintainers: ['gh:1', 7, '  ', null],
      shards: ['x', null, { path: 7, bytes: '10', sha256: null, works: NaN }, ['y']],
      counts: { works: '2', assertions: null, contributors: NaN },
    })
    expect(r.issues).toEqual([])
    expect(r.value.manifest).toEqual({
      ...read(MIN).value.manifest,
      facet_vocab: { design: { values: ['rct'], maps_to: null, locator_required: false } },
      maintainers: ['gh:1'],
      shards: [{ path: '', bytes: 0, sha256: '', works: 0 }], // 不是对象的条目跳过；是对象但字段不对的留一条空的
    })
    // 上一层就不是对象：同样落回缺省值
    for (const policy of ['x', null, [], { quorum: 'x', row: 'x', min_tier: 'x' }, { row: { tolerance: 'x' } }]) {
      expect(read({ ...MIN, policy, facet_vocab: ['x'], maintainers: 'gh:1', shards: 'x', counts: [] }).value.manifest).toEqual(read(MIN).value.manifest)
    }
  })

  it('长度上限：显示名 100 字、维护者 100 个', () => {
    const m = read({ ...MIN, label: 'x'.repeat(150), maintainers: Array.from({ length: 150 }, (_, i) => `gh:${i}`) }).value.manifest
    expect(m.label).toBe('x'.repeat(100))
    expect(m.maintainers).toHaveLength(100)
  })

  it('整份不收的五种，按这个先后只报第一样；不收时不读分片', () => {
    const fail = (manifest: unknown) => readCommunityExport(manifest, [['not a work'], 'not a shard'], { bindings: ['x'] })
    const no = (code: string, path: string) => ({ ok: false, issues: [{ code, path }] })
    for (const m of [null, undefined, 'x', 7, [], [MIN]]) expect(fail(m)).toEqual(no('not_an_object', 'manifest'))
    for (const contract of [undefined, null, 7, '', '0.6', 'v0.6.0', '0.6.0-beta']) {
      expect(fail({ contract, export_version: 2, license: 'MIT' })).toEqual(no('bad_manifest', 'manifest.contract'))
    }
    expect(fail({ contract: '99.0.0', export_version: 2, license: 'MIT' })).toEqual(no('contract_mismatch', 'manifest.contract'))
    for (const export_version of [undefined, 2, '1', 0]) expect(fail({ ...MIN, export_version, license: 'MIT' })).toEqual(no('bad_manifest', 'manifest.export_version'))
    for (const license of [undefined, 'MIT', 'cc0-1.0', null]) expect(fail({ ...MIN, license })).toEqual(no('bad_manifest', 'manifest.license'))
    // 只比主、次版本：修订号不同照收，并且读回的是清单里写的那个
    const [major, minor] = EVIDENCE_CONTRACT_VERSION.split('.')
    expect(read({ ...MIN, contract: `${major}.${minor}.999` }).value.manifest.contract).toBe(`${major}.${minor}.999`)
    expect(fail({ ...MIN, contract: `${major}.${Number(minor) + 1}.0` })).toEqual(no('contract_mismatch', 'manifest.contract'))
  })
})

describe('特征：分片 readWorkShards', () => {
  it('分片可以是数组或 { works: [...] }；别的形状报一条并跳过；路径里是分片下标与片内下标', () => {
    const r = read(MIN, ['x', { works: [{ work_id: W }] }, null, { works: 'x' }, [{ work_id: 'doi:10.1000/w2' }, 7]])
    expect(r.value.works.map((w) => w.work_id)).toEqual([W, 'doi:10.1000/w2'])
    expect(r.issues).toEqual([
      { code: 'not_an_object', path: 'shards[0]' }, { code: 'not_an_object', path: 'shards[2]' }, { code: 'not_an_object', path: 'shards[3]' }, { code: 'bad_work', path: 'shards[4][1]' },
    ])
  })

  it('同一篇（作品键归一后相同）只留先读到的；读回的作品键是原样写法', () => {
    const r = read(MIN, [[{ work_id: 'doi:10.1000/W1', unsure: 1 }], [{ work_id: W, unsure: 2 }, { work_id: 'DOI:10.1000/w1' }]])
    expect(r.value.works).toHaveLength(1)
    expect(r.value.works[0]).toMatchObject({ work_id: 'doi:10.1000/W1', unsure: 1 })
    expect(r.issues).toEqual([{ code: 'duplicate_work', path: 'shards[1][0]' }, { code: 'bad_work', path: 'shards[1][1].work_id' }])
  })
})

describe('特征：作品 readWork', () => {
  it('只有作品键：其余全是空的', () => {
    expect(work({ work_id: W })).toEqual({ work: { work_id: W, aliases: [], card: null, tags: [], pending: [], facets: {}, rows: [], unsure: 0, updated_at: '' }, issues: [] })
  })

  it('整条不收的三种：不是对象 / 没有作品键、作品键认不出、名片没有标题', () => {
    for (const raw of [null, 'x', 7, [], {}, { work_id: '' }, { work_id: '  ' }, { work_id: 7 }]) expect(work(raw)).toEqual({ work: null, issues: [{ code: 'bad_work', path: at() }] })
    for (const id of ['isbn:1', 'nocolon', ':x', 'openalex:X1', 'openalex:w1', 'doi:nope', 'pmid:abc', 'pmid:1234567890']) {
      expect(work({ work_id: id })).toEqual({ work: null, issues: [{ code: 'bad_work', path: at('.work_id') }] })
    }
    for (const title of [undefined, '', '  ', 7, null]) {
      // 名片没标题就整篇不收，后面的标签、行再错也不报
      expect(work({ work_id: W, card: { title, abstract: 'x' }, tags: ['x'], rows: ['x'] })).toEqual({ work: null, issues: [{ code: 'bad_work', path: at('.card.title') }] })
    }
    for (const id of ['openalex:W1', 'pmid:123']) expect(work({ work_id: id }).work).toMatchObject({ work_id: id })
  })

  it('名片：不是对象 ⇒ 当没有；字段类型不对 ⇒ 逐个落回 null / 空；多出来的字段不带出来；摘要一律置空并报一条', () => {
    for (const card of [null, undefined, 'x', []]) expect(work({ work_id: W, card })).toMatchObject({ work: { card: null }, issues: [] })
    const blank = {
      id: null, doi: null, pmid: null, title: 'T', year: null, authors: [], venue: null, publication_type: null, topics: [], keywords: [], mesh: [], abstract: null, language: null,
      cited_by_count: null, is_open_access: null, oa_url: null, is_retracted: false,
    }
    expect(work({ work_id: W, card: { title: '  T  ' } })).toEqual({ work: expect.objectContaining({ card: blank }), issues: [] })
    const wrong = work({
      work_id: W,
      card: {
        title: 'T', id: 7, doi: ['x'], pmid: 123, year: '2020', authors: 'A', venue: { id: 'S1' }, publication_type: 7, topics: 'x', keywords: [1, 'k', ''], mesh: null, language: 0,
        cited_by_count: '5', is_open_access: 'yes', oa_url: 'ftp://example.org/x', is_retracted: 'true', abstract: '', extra: 'x',
      },
    })
    expect(wrong.work!.card).toEqual({ ...blank, keywords: ['k'] })
    expect(wrong.issues).toEqual([{ code: 'abstract_not_allowed', path: at('.card.abstract') }]) // 空串也算「带了摘要」
    const full = work({
      work_id: W,
      card: {
        id: 'openalex:W1', doi: '10.1000/w1', pmid: '123', title: 'T', year: 2020, authors: Array.from({ length: 25 }, (_, i) => `A${i}`),
        venue: { id: 'S1', name: 'J', type: 'journal', is_oa: false, issn_l: 7, publisher: 'P', extra: 1 }, publication_type: 'article',
        topics: [{ id: 'T1', display_name: 'ADHD', score: 0.9 }, { id: 'T2' }, 'x', ...Array.from({ length: 12 }, (_, i) => ({ id: `T1${i}`, display_name: `n${i}` }))],
        keywords: Array.from({ length: 25 }, (_, i) => `k${i}`), mesh: Array.from({ length: 55 }, (_, i) => `m${i}`), abstract: null, language: 'en',
        cited_by_count: 5, is_open_access: true, oa_url: 'HTTPS://example.org/x.pdf', is_retracted: true,
      },
    })
    expect(full.issues).toEqual([])
    expect(full.work!.card).toMatchObject({
      id: 'openalex:W1', doi: '10.1000/w1', pmid: '123', year: 2020, venue: { id: 'S1', name: 'J', type: 'journal', is_oa: false, issn_l: null, publisher: 'P' },
      publication_type: 'article', language: 'en', cited_by_count: 5, is_open_access: true, oa_url: 'HTTPS://example.org/x.pdf', is_retracted: true,
    })
    expect(work({ work_id: W, card: { title: 'T', venue: { id: 'S1', name: 'J', type: 7, is_oa: 'yes', issn_l: '1234-5678' } } }).work!.card!.venue).toEqual({ id: 'S1', name: 'J', type: null, is_oa: null, issn_l: '1234-5678', publisher: null })
    const c = full.work!.card!
    expect([c.authors.length, c.topics.length, c.keywords.length, c.mesh.length]).toEqual([20, 10, 20, 50])
    expect(c.topics[0]).toEqual({ id: 'T1', display_name: 'ADHD' })
    expect(c.topics[1]).toEqual({ id: 'T10', display_name: 'n0' })
  })

  // @spec SMV-HOST-020
  it('数值字段查范围：年份带小数、被引数为负当没有，不确定人数为负当 0，不报问题', () => {
    const r = work({ work_id: W, unsure: -3, card: { title: 'T', year: 2020.5, cited_by_count: -1 } })
    expect(r.issues).toEqual([])
    expect(r.work).toMatchObject({ unsure: 0, card: { year: null, cited_by_count: null } })
    expect(work({ work_id: W, unsure: '3' }).work!.unsure).toBe(0)
  })

  // @spec SMV-HOST-020
  it('标签：缺键 ⇒ 报 bad_work，状态或层级认不出 ⇒ 报 bad_state，那一条都跳过；其余字段落回缺省', () => {
    const r = work({
      work_id: W,
      tags: [
        'x', { state: 'present', decided_by: 'editor' }, { tag_key: 'a', state: 'maybe', decided_by: 'editor' }, { tag_key: 'a', state: 'present', decided_by: 'boss' }, { tag_key: 'a', state: 'present' },
        { tag_key: 'adhd', state: 'present', decided_by: 'editor' },
        { tag_key: 'sleep', label: 'Sleep', state: 'absent', decided_by: 'contributor', support: { contributor: { add: 0, remove: 2 } }, last_changed: '2026-10-01', request_id: 'req-1', quorum: { n: 2 }, extra: 1 },
        { tag_key: 'x', label: 7, state: 'disputed', decided_by: 'model', support: 'x', last_changed: 7, request_id: 7, quorum: 'x' },
      ],
    })
    expect(r.issues).toEqual([0, 1, 2, 3, 4].map((i) => ({ code: i < 2 ? 'bad_work' : 'bad_state', path: at(`.tags[${i}]`) })))
    expect(r.work!.tags).toEqual([
      { tag_key: 'adhd', label: 'adhd', state: 'present', decided_by: 'editor', support: {}, last_changed: '', request_id: null },
      {
        tag_key: 'sleep', label: 'Sleep', state: 'absent', decided_by: 'contributor', support: { contributor: { add: 0, remove: 2 } }, last_changed: '2026-10-01', request_id: 'req-1',
        quorum: { n: 2, add: 0, remove: 0, unsure: 0, challengers: 0, challenged: false, share: null, ci_low: null, ci_high: null, z: 0, threshold: 0.5, confidence: 0.8, min_independent: 2 },
      },
      { tag_key: 'x', label: 'x', state: 'disputed', decided_by: 'model', support: {}, last_changed: '', request_id: null },
    ])
    for (const tags of ['x', null, { 0: { tag_key: 'a' } }]) expect(work({ work_id: W, tags })).toMatchObject({ work: { tags: [] }, issues: [] })
  })

  it('待定、分面、结果行：条目不成形报 bad_work；条目成形但裁决不成形，报在裁决的路径上，条目一样跳过', () => {
    const input = { kind: 'row', context: { row_id: 'o1' }, effect: null, direction: null, extra: 'kept' }
    const r = work({
      work_id: W,
      pending: ['x', { decision: decision() }, { subject: 'tag:a' }, { subject: 'tag:b', decision: decision({ state: 'maybe' }) }, { subject: 'tag:c', decision: decision({ subject: 'tag:other' }), extra: 1 }],
      facets: { a: 'x', b: { decision: decision() }, c: { value: 'rct' }, d: { value: 'rct', decision: decision({ kind: '' }) }, design: { value: 'rct', decision: decision(), locators: ['Methods', 7, ''], extra: 1 }, e: { value: 'x', decision: decision(), locators: 'Methods' } },
      rows: [
        'x', { input, decision: decision() }, { row_id: 'o1', decision: decision() }, { row_id: 'o1', input: { ...input, kind: 'facet' }, decision: decision() }, { row_id: 'o1', input: { kind: 'row' }, decision: decision() },
        { row_id: 'o1', input }, { row_id: 'o1', input, decision: decision({ state: 7 }) },
        { row_id: 'o1', input, decision: decision(), concept_ids: { outcome: 'c:1', population: '', nope: 'c:2', timepoint: 7 }, extra: 1 },
        { row_id: 'o2', input, decision: decision(), concept_ids: { nope: 'c:2' } },
      ],
    })
    expect(r.issues).toEqual([
      { code: 'bad_work', path: at('.pending[0]') }, { code: 'bad_work', path: at('.pending[1]') },
      { code: 'bad_work', path: at('.pending[2].decision') }, { code: 'bad_state', path: at('.pending[3].decision.state') },
      { code: 'bad_work', path: at('.facets.a') }, { code: 'bad_work', path: at('.facets.b') },
      { code: 'bad_work', path: at('.facets.c.decision') }, { code: 'bad_work', path: at('.facets.d.decision') },
      { code: 'bad_work', path: at('.rows[0]') }, { code: 'bad_work', path: at('.rows[1]') }, { code: 'bad_work', path: at('.rows[2]') }, { code: 'bad_work', path: at('.rows[3]') }, { code: 'bad_work', path: at('.rows[4]') },
      { code: 'bad_work', path: at('.rows[5].decision') }, { code: 'bad_state', path: at('.rows[6].decision.state') },
    ])
    const w = r.work!
    // 待定条目的 subject 取条目自己的；裁决里的 subject 可以与它不同，不核对
    expect(w.pending.map((p) => [p.subject, p.decision.subject])).toEqual([['tag:c', 'tag:other']])
    expect(w.pending[0]).toEqual({ subject: 'tag:c', decision: expect.any(Object) })
    expect(Object.keys(w.facets)).toEqual(['design', 'e'])
    expect(w.facets.design).toEqual({ value: 'rct', decision: expect.any(Object), locators: ['Methods'] })
    expect(w.facets.e!.locators).toEqual([])
    expect(w.rows.map((x) => x.row_id)).toEqual(['o1', 'o2'])
    expect(w.rows[0]).toEqual({ row_id: 'o1', input, concept_ids: { outcome: 'c:1' }, decision: expect.any(Object) })
    expect('concept_ids' in w.rows[1]!).toBe(false)
    // 行的内容不验形、不拷贝：只查 kind 是 row、context 是对象，然后原样带出去
    expect(w.rows[0]!.input).toBe(input)
  })

  it('一篇里各样都错：问题的先后是 名片摘要 → 标签 → 待定 → 分面 → 结果行', () => {
    const r = work({ work_id: W, rows: ['x'], facets: { a: 'x' }, pending: ['x'], tags: ['x'], card: { title: 'T', abstract: 'text' }, aliases: ['openalex:W1', 7, '', ...Array.from({ length: 12 }, (_, i) => `pmid:${i}`)], updated_at: 7 })
    expect(r.issues).toEqual([
      { code: 'abstract_not_allowed', path: at('.card.abstract') }, { code: 'bad_work', path: at('.tags[0]') }, { code: 'bad_work', path: at('.pending[0]') },
      { code: 'bad_work', path: at('.facets.a') }, { code: 'bad_work', path: at('.rows[0]') },
    ])
    expect(r.work).toMatchObject({ tags: [], pending: [], facets: {}, rows: [], updated_at: '' })
    expect(r.work!.aliases).toHaveLength(10)
    expect(r.work!.aliases.slice(0, 2)).toEqual(['openalex:W1', 'pmid:0'])
  })
})

describe('特征：裁决 readDecision', () => {
  const read1 = (d: unknown) => {
    const r = work({ work_id: W, pending: [{ subject: 's', decision: d }] })
    return { decision: r.work!.pending[0]?.decision ?? null, issues: r.issues }
  }
  const P = at('.pending[0].decision')

  it('只有三样必填的：其余全是缺省值；作品键取所在作品的', () => {
    expect(read1(decision({ work_id: 'doi:10.1000/other' }))).toEqual({
      decision: {
        work_id: W, subject: 'tag:adhd', kind: 'tag', state: 'accepted', decided_by: 'contributor', support: {}, quorum: null, verification: null, re_extractions: 0, effective_id: null, value: null,
        issues: [], last_changed: '', reasons: [],
      },
      issues: [],
    })
  })

  it('不收的两种：不是对象 / 缺 subject / 缺 kind ⇒ bad_work；状态缺或认不出 ⇒ bad_state（路径带 .state）；两样都错只报前一样', () => {
    for (const d of [null, 'x', [], {}, decision({ subject: '' }), decision({ subject: 7 }), decision({ kind: undefined }), decision({ kind: ' ', state: 'maybe' })]) {
      expect(read1(d)).toEqual({ decision: null, issues: [{ code: 'bad_work', path: P }] })
    }
    for (const state of [undefined, '', 'maybe', 'ACCEPTED', 7]) expect(read1(decision({ state }))).toEqual({ decision: null, issues: [{ code: 'bad_state', path: `${P}.state` }] })
    for (const state of ['confirmed', 'removed', 'accepted', 'rejected', 'disputed', 'pending']) expect(read1(decision({ state })).decision!.state).toBe(state)
  })

  it('整份填对：原样读回；多出来的字段不带出来', () => {
    const quorum = { n: 3, add: 3, remove: 0, unsure: 1, challengers: 1, challenged: true, share: 1, ci_low: 0.6, ci_high: 1, z: 1.28, threshold: 0.5, confidence: 0.8, min_independent: 2 }
    const d = {
      subject: 'row:o1', kind: 'row', state: 'confirmed', decided_by: 'editor', support: { editor: { add: 1, remove: 0 } }, quorum: { ...quorum, extra: 1 }, verification: 'double', re_extractions: 2,
      effective_id: 'a1', value: 'v', issues: ['missing_locator'], alternatives: [{ value: 'rct', votes: 2, extra: 1 }],
      independence: { study_id: 'nct:1', dependence_id: 'nct:2', independence_verified: true, note: 'x' }, last_changed: '2026-10-01T00:00:00Z', reasons: ['r1'], extra: 1,
    }
    expect(read1(d).decision).toEqual({
      work_id: W, subject: 'row:o1', kind: 'row', state: 'confirmed', decided_by: 'editor', support: { editor: { add: 1, remove: 0 } }, quorum, verification: 'double', re_extractions: 2,
      effective_id: 'a1', value: 'v', issues: ['missing_locator'], alternatives: [{ value: 'rct', votes: 2 }],
      independence: { study_id: 'nct:1', dependence_id: 'nct:2', independence_verified: true }, last_changed: '2026-10-01T00:00:00Z', reasons: ['r1'],
    })
  })

  // @spec SMV-HOST-018
  it('可选字段类型不对：逐个落回缺省值，不报问题', () => {
    const r = read1(decision({
      decided_by: 'boss', support: ['x'], quorum: 'x', verification: 'triple', re_extractions: '2', effective_id: 7, value: 7, issues: 'missing_locator', alternatives: 'x', independence: 'x',
      last_changed: 7, reasons: 'r',
    }))
    expect(r.issues).toEqual([])
    expect(r.decision).toEqual(read1(decision()).decision)
    expect('alternatives' in r.decision!).toBe(false)
    expect('independence' in r.decision!).toBe(false)
    // 数组里的坏条目滤掉；理由最多 10 条；比例字段逐个落回缺省（share 与区间没有就是 null）
    const lists = read1(decision({
      issues: ['a', 7, '', 'missing_locator'], reasons: [...Array.from({ length: 12 }, (_, i) => `r${i}`), 7], alternatives: ['x', { value: 'rct', votes: '2' }, { votes: 1 }, { value: 7, votes: 3 }],
      independence: { study_id: 7, independence_verified: 'yes' }, quorum: { n: '3', challenged: 'yes', share: 'x', threshold: null },
    })).decision!
    expect(lists.issues).toEqual(['a', 'missing_locator']) // 问题代码不对词表，是字符串就收
    expect(lists.reasons).toEqual(Array.from({ length: 10 }, (_, i) => `r${i}`))
    expect(lists.quorum).toEqual({ n: 0, add: 0, remove: 0, unsure: 0, challengers: 0, challenged: false, share: null, ci_low: null, ci_high: null, z: 0, threshold: 0.5, confidence: 0.8, min_independent: 2 })
    // 备选值没写或不是字符串的不读回；独立性的编号没写读成空串，数字转成字符串
    expect(lists.alternatives).toEqual([{ value: 'rct', votes: 0 }])
    expect(lists.independence).toEqual({ study_id: '7', dependence_id: '', independence_verified: false })
  })

  // @spec SMV-HOST-018, SMV-HOST-019
  it('种类不对词表，照收；核验档只收词表里的三种，对象自带的名字读成没有', () => {
    // kind 只要是非空字符串就收
    expect(read1(decision({ kind: 'whatever' })).decision!.kind).toBe('whatever')
    for (const v of ['single', 'double', 'editor']) expect(read1(decision({ verification: v })).decision!.verification).toBe(v)
    expect(read1(decision({ verification: 'Single' })).decision!.verification).toBeNull()
    for (const v of ['constructor', 'toString', '__proto__']) expect([v, read1(decision({ verification: v })).decision!.verification]).toEqual([v, null])
  })
})

describe('特征：附带文件 readExtras', () => {
  // @spec SMV-HOST-021
  it('给了但不是数组 ⇒ 逐个点名；没给（undefined 或 null）⇒ 当没有、不报', () => {
    const none = { bindings: [], concepts: [], frames: [] }
    for (const x of [undefined, null]) expect(read(MIN, [], { bindings: x, concepts: x, frames: x })).toMatchObject({ value: none, issues: [] })
    for (const x of ['x', {}, { 0: {} }, 0, false, '']) {
      const r = read(MIN, [], { bindings: x, concepts: x, frames: x })
      expect(r.value).toMatchObject(none)
      expect(r.issues).toEqual(['bindings', 'concepts', 'frames'].map((path) => ({ code: 'not_an_object', path })))
    }
    expect(read(MIN, [], { bindings: {}, concepts: [] }).issues).toEqual([{ code: 'not_an_object', path: 'bindings' }])
  })

  it('绑定：缺键、种类认不出、机器绑定都不收', () => {
    const r = read(MIN, [], {
      bindings: [
        'x', { kind: 'curated' }, { tag_key: 'a', kind: 'nope' }, { tag_key: 'a', kind: 'machine', topic_id: 'T1' }, { tag_key: 'a' },
        { tag_key: 'adhd', kind: 'curated', topic_id: 'T1', topic_name: 'ADHD', confidence: 'exact', bound_at: '2026-10-01', bound_by: 'gh:9', note: 'ok', extra: 1 },
        { tag_key: 'sleep', kind: 'rejected', topic_id: 7, topic_name: null, bound_at: 7, bound_by: '', note: ' ' },
      ],
    })
    expect(r.issues).toEqual([0, 1, 2, 3, 4].map((i) => ({ code: 'bad_binding', path: `bindings[${i}]` })))
    expect(r.value.bindings).toEqual([
      { tag_key: 'adhd', topic_id: 'T1', topic_name: 'ADHD', kind: 'curated', confidence: null, bound_at: '2026-10-01', bound_by: 'gh:9', note: 'ok' }, // 置信度一律置空
      { tag_key: 'sleep', topic_id: null, topic_name: null, kind: 'rejected', confidence: null, bound_at: '', bound_by: null, note: null },
    ])
  })

  it('概念：缺 id、分面认不出、显示名不是对象都不收；其余字段落回缺省', () => {
    const r = read(MIN, [], {
      concepts: [
        7, { facet: 'outcome', label: {} }, { id: 'c:1', facet: 'design', label: {} }, { id: 'c:1', facet: 'outcome', label: 'x' }, { id: 'c:1', facet: 'outcome' },
        { id: 'c:min', facet: 'outcome', label: {} },
        {
          id: 'c:full', facet: 'population', label: { en: 'Adults', zh: '', n: 7 }, aliases: ['adult', 7, ''], broader: ['c:people', null], mappings: { mesh: 'D000328', bad: 7 }, grouping: true,
          default_kind: 'continuous', default_higher_is_better: false, status: 'deprecated', replaced_by: 'c:new', extra: 1,
        },
        { id: 'c:odd', facet: 'timepoint', label: { en: 'x' }, aliases: 'x', broader: 'x', mappings: 'x', grouping: 'yes', default_kind: 7, default_higher_is_better: 'no', status: 'whatever', replaced_by: 7 },
        { id: 'c:orphan', facet: 'comparison', label: {}, status: 'orphan' },
      ],
    })
    expect(r.issues).toEqual([0, 1, 2, 3, 4].map((i) => ({ code: 'bad_concept', path: `concepts[${i}]` })))
    const blank = { label: {}, aliases: [], broader: [], default_kind: null, default_higher_is_better: null, status: 'active', replaced_by: null }
    expect(r.value.concepts).toEqual([
      { id: 'c:min', facet: 'outcome', ...blank },
      {
        id: 'c:full', facet: 'population', label: { en: 'Adults' }, aliases: ['adult'], broader: ['c:people'], mappings: { mesh: 'D000328' }, grouping: true,
        default_kind: 'continuous', default_higher_is_better: false, status: 'deprecated', replaced_by: 'c:new',
      },
      { id: 'c:odd', facet: 'timepoint', ...blank, label: { en: 'x' } },
      { id: 'c:orphan', facet: 'comparison', ...blank, status: 'orphan' },
    ])
  })

  it('frame：缺键或没有记录清单的滤掉、不报；留下的原样带出去（不逐字段验形）', () => {
    const keep = { key: 'f1', record_ids: ['r1'], anything: 'else' }
    const r = read(MIN, [], { frames: ['x', { key: 'f0' }, { record_ids: [] }, { key: '', record_ids: [] }, keep] })
    expect(r.issues).toEqual([])
    expect(r.value.frames).toEqual([keep])
    expect(r.value.frames[0]).toBe(keep)
  })

  it('三处同时有问题：先后是 清单 → 分片（按下标）→ 绑定 → 概念', () => {
    const r = read(MIN, ['x', [7]], { concepts: [7], bindings: [7] })
    expect(r.issues).toEqual([
      { code: 'not_an_object', path: 'shards[0]' }, { code: 'bad_work', path: 'shards[1][0]' }, { code: 'bad_binding', path: 'bindings[0]' }, { code: 'bad_concept', path: 'concepts[0]' },
    ])
  })
})
