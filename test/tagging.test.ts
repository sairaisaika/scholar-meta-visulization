/**
 * 打标签的模型：
 *   ① 参考实现（词表匹配）：关键词 > 外部主题 > 标题 > 摘要；拉丁文按词边界、中文按子串；别名由人维护；
 *   ② runTagger 替任何模型验形：归一、夹置信度、同标签取最高、词表外丢掉、门槛、上限；模型抛错或回 null ⇒ null；
 *   ⑦ 作品 id 归一与交换包：同一篇论文只有一个键；包是不可信输入，用收包方的词表，从不抛错。
 * 账本的用例（③ 裁决、④ 写入闸、⑤ 修改申请、⑥ 账本门面、⑧ 结论用到统计上）在 `test/ledger.test.ts`。
 */
import { buildTagContribution, createVocabularyTagger, normalizeWorkId, runTagger, validateTagContribution } from '../src/tagging'
import type { EvidenceTagger } from '../src/tagging'
import { createTagLedger, createMemoryTagLedgerStore } from '../src/ledger-store'
import { presentContributionIssues } from '../src/present'
import { EVIDENCE_CONTRACT_VERSION } from '../src/types'

describe('① 词表匹配', () => {
  const tagger = createVocabularyTagger({ entries: [
    { tag: 'ADHD', aliases: ['attention deficit hyperactivity disorder', '注意力缺陷'] },
    { tag: 'Sleep', aliases: ['insomnia'] },
    { tag: 'Anxiety' },
  ] })
  // @spec SMV-TAGGER-001
  it('按字段给置信度；整词匹配（adhd 不匹配 adhdx）；中文按子串', async () => {
    const out = await tagger.tag({
      work_id: 'openalex:W1', title: 'Insomnia in adults with attention-deficit/hyperactivity disorder',
      abstract: 'We studied adhdx markers.', keywords: ['注意力缺陷多动障碍'],
    })
    expect(out).toEqual([
      { tag: 'ADHD', confidence: 0.9, rationale: 'matched "注意力缺陷" in keywords' },
      { tag: 'Sleep', confidence: 0.7, rationale: 'matched "insomnia" in title' },
    ])
    expect(tagger.vocabulary).toEqual(['ADHD', 'Sleep', 'Anxiety'])
  })
  // @spec SMV-TAGGER-003
  it('长标题照样参与匹配（正文不受标签的 100 字符上限限制）', async () => {
    const title = `A randomised, double-blind, placebo-controlled, multicentre trial of a twelve-week behavioural programme ${'with extended follow-up '.repeat(3)}for insomnia in adolescents`
    expect(title.length).toBeGreaterThan(150)
    expect(await tagger.tag({ work_id: 'openalex:W2', title })).toEqual([{ tag: 'Sleep', confidence: 0.7, rationale: 'matched "insomnia" in title' }])
    // 摘要通常上千字符：以前整段被丢掉，现在照样匹配（命中在末尾也算）
    const abstract = `${'Background and methods are described at length here. '.repeat(40)}Anxiety was a secondary outcome.`
    expect(abstract.length).toBeGreaterThan(2000)
    expect(await tagger.tag({ work_id: 'openalex:W3', title: 'Untitled', abstract })).toEqual([{ tag: 'Anxiety', confidence: 0.5, rationale: 'matched "anxiety" in abstract' }])
  })
  it('换行、制表符是分隔；全角标点先折成半角；超长正文在词边界截断', async () => {
    const t = createVocabularyTagger({ entries: [{ tag: 'Insomnia' }, { tag: 'Anxiety' }, { tag: 'ADHD' }] })
    const tags = async (title: string, abstract: string | null = null) => ((await t.tag({ work_id: 'x:1', title, abstract })) ?? []).map((x) => x.tag).sort()
    expect(await tags('therapy for\ninsomnia\nin adults')).toEqual(['Insomnia'])
    expect(await tags('Outcome\tanxiety\tscore')).toEqual(['Anxiety'])
    expect(await tags('x', 'Background:\r\nADHD is common.\r\nMethods: …')).toEqual(['ADHD'])
    for (const title of ['结论：ADHD．', '［ADHD］ in adults', 'What about ADHD…', '＂ADHD＂ revisited', '〈ADHD〉与「Insomnia」'])
      expect(await tags(title)).toEqual(expect.arrayContaining(['ADHD']))
    // 20 万字符处正好切在一个词中间：那半个词不算命中；完整的词照样命中
    const filler = 'lorem '.repeat(33_333) // 199 998 个字符
    expect(await tags('x', `${filler}adhdology and more`)).toEqual([])
    expect(await tags('x', `insomnia ${filler}`)).toEqual(['Insomnia'])
  })

  it('斜杠当分隔：正文里的 a/b 与词条里的 a b 等价，反过来也一样', async () => {
    expect(await tagger.tag({ work_id: 'openalex:W4', title: 'Attention-deficit/hyperactivity disorder in adults' }))
      .toEqual([{ tag: 'ADHD', confidence: 0.7, rationale: 'matched "attention deficit hyperactivity disorder" in title' }])
    expect(await tagger.tag({ work_id: 'openalex:W5', title: 'ADHD/ASD comorbidity' }))
      .toEqual([{ tag: 'ADHD', confidence: 0.7, rationale: 'matched "adhd" in title' }])
    expect(await tagger.tag({ work_id: 'openalex:W5', title: 'Comorbidity', keywords: ['ＡＤＨＤ／ＡＳＤ'] }))
      .toEqual([{ tag: 'ADHD', confidence: 0.9, rationale: 'matched "adhd" in keywords' }])
    const slashed = createVocabularyTagger({ entries: [{ tag: 'Sleep/wake disorders', aliases: ['sleep-wake disorder'] }, { tag: 'COVID-19', aliases: ['SARS-CoV-2'] }] })
    expect(await slashed.tag({ work_id: 'openalex:W6', title: 'Sleep wake disorders after SARS‐CoV‐2 infection' })).toEqual([
      { tag: 'Sleep/wake disorders', confidence: 0.7, rationale: 'matched "sleep wake disorders" in title' },
      { tag: 'COVID-19', confidence: 0.7, rationale: 'matched "sars cov 2" in title' },
    ])
    // 整词规则不因分隔变宽：adhdx/asd 里没有 adhd
    expect(await tagger.tag({ work_id: 'openalex:W7', title: 'adhdx/asd markers' })).toEqual([])
  })
  it('全角、连字符、中日韩子串照旧', async () => {
    expect(await tagger.tag({ work_id: 'openalex:W8', title: 'Ｉｎｓｏｍｎｉａ and ＡＤＨＤ: a cohort' })).toEqual([
      { tag: 'ADHD', confidence: 0.7, rationale: 'matched "adhd" in title' },
      { tag: 'Sleep', confidence: 0.7, rationale: 'matched "insomnia" in title' },
    ])
    expect(await tagger.tag({ work_id: 'openalex:W9', title: 'Attention_deficit hyperactivity–disorder (review)' }))
      .toEqual([{ tag: 'ADHD', confidence: 0.7, rationale: 'matched "attention deficit hyperactivity disorder" in title' }])
    expect(await tagger.tag({ work_id: 'openalex:W10', title: '成人注意力缺陷多动障碍的睡眠问题' }))
      .toEqual([{ tag: 'ADHD', confidence: 0.7, rationale: 'matched "注意力缺陷" in title' }])
  })
  it('输出过 runTagger 后标签键不变（匹配用归一不进标签键）', async () => {
    const slashed = createVocabularyTagger({ entries: [{ tag: 'Sleep/wake disorders' }] })
    const r = (await runTagger(slashed, { work_id: 'openalex:W11', title: 'Sleep wake disorders' }))!
    expect(r.suggestions).toEqual([{ tag_key: 'sleep/wake disorders', label: 'Sleep/wake disorders', confidence: 0.7, rationale: 'matched "sleep wake disorders" in title' }])
    expect(r.dropped).toEqual({ invalid: 0, out_of_vocabulary: 0, below_threshold: 0, over_limit: 0 })
  })
})

describe('② runTagger', () => {
  const fake = (out: unknown, vocabulary: string[] | null = null): EvidenceTagger =>
    ({ id: 'm', version: '1', vocabulary, tag: async () => out as never })
  it('归一、夹置信度、同标签取最高、词表外丢掉、门槛、上限', async () => {
    const r = (await runTagger(fake([
      { tag: 'ADHD', confidence: 0.4 }, { tag: '#adhd', confidence: 0.8, rationale: '  r  ' }, { tag: '', confidence: 1 }, { tag: 'Invented', confidence: 0.99 },
      { tag: 'Sleep', confidence: 1.7 }, { tag: 'Diet', confidence: 0.1 },
    ], ['ADHD', 'Sleep', 'Diet']), { work_id: 'x', title: 't' }, { minConfidence: 0.2, maxTags: 1 }))!
    expect(r.suggestions).toEqual([{ tag_key: 'sleep', label: 'Sleep', confidence: 1, rationale: null }])
    expect(r.dropped).toEqual({ invalid: 1, out_of_vocabulary: 1, below_threshold: 1, over_limit: 1 })
    expect(r.tagger).toEqual({ id: 'm', version: '1' })
  })
  // @spec SMV-TAGGER-004
  it('模型失败 ⇒ null（不是「没有标签」）', async () => {
    expect(await runTagger(fake(null), { work_id: 'x', title: 't' })).toBeNull()
    expect(await runTagger({ ...fake([]), tag: async () => { throw new Error('rate limited') } }, { work_id: 'x', title: 't' })).toBeNull()
    expect((await runTagger(fake([]), { work_id: 'x', title: 't' }))!.suggestions).toEqual([])
  })
})

describe('⑦ 作品 id 与交换包', () => {
  it('normalizeWorkId', () => {
    expect(normalizeWorkId('https://openalex.org/w123')).toBe('openalex:W123')
    expect(normalizeWorkId('https://api.openalex.org/works/W9')).toBe('openalex:W9')
    expect(normalizeWorkId('openalex:w42')).toBe('openalex:W42')
    expect(normalizeWorkId('10.1000/ABC')).toBe('doi:10.1000/abc')
    expect(normalizeWorkId('doi: 10.1000/abc')).toBe('doi:10.1000/abc')
    expect(normalizeWorkId('onsite:42')).toBe('onsite:42')
    expect(normalizeWorkId('OnSite:my-post')).toBe('onsite:my-post')
    for (const bad of ['', 'W123', 'openalex:A1', 'doi:not-a-doi', 'https://example.com/x', 'onsite:', 'on site:1', 'onsite:a b', 42, null]) {
      expect([bad, normalizeWorkId(bad)]).toEqual([bad, null])
    }
  })
  // @spec SMV-TAGGER-005
  it('贡献方打包 → 收包方验形（用自己的词表），往返一致', async () => {
    const tagger = createVocabularyTagger({ entries: [{ tag: 'ADHD' }, { tag: 'Sleep' }] })
    const run = (await runTagger(tagger, { work_id: 'openalex:W1', title: 'ADHD and sleep' }))!
    const empty = (await runTagger(tagger, { work_id: 'openalex:W2', title: 'Nothing here' }))!
    const pkg = buildTagContribution(tagger, [{ work_id: 'openalex:W1', suggestions: run.suggestions }, { work_id: 'openalex:W2', suggestions: empty.suggestions }])
    expect(pkg).toEqual({
      contract: EVIDENCE_CONTRACT_VERSION, tagger: { id: 'vocabulary', version: '1' },
      items: [{ work_id: 'openalex:W1', tags: [{ tag: 'ADHD', confidence: 0.7, rationale: 'matched "adhd" in title' }, { tag: 'Sleep', confidence: 0.7, rationale: 'matched "sleep" in title' }] }],
    })
    const v = validateTagContribution(JSON.parse(JSON.stringify(pkg)), { vocabulary: ['Sleep'] })
    expect(v.tagger).toEqual({ id: 'vocabulary', version: '1' })
    expect(v.items).toEqual([{ work_id: 'openalex:W1', suggestions: [{ tag_key: 'sleep', label: 'Sleep', confidence: 0.7, rationale: 'matched "sleep" in title' }] }])
    expect(v.dropped.out_of_vocabulary).toBe(1)
    expect(v.issues).toEqual([])
  })
  // @spec SMV-TAGGER-006
  it('不可信输入：整包不成形、没写模型、超量、坏 id、重复、没有可收的标签——逐条报出，从不抛错', () => {
    for (const bad of [null, 'x', [], 42]) expect(validateTagContribution(bad).issues).toEqual([{ code: 'not_an_object', index: null }])
    expect(validateTagContribution({ tagger: { id: 'm' }, items: [] }).issues).toEqual([{ code: 'bad_tagger', index: null }])
    expect(validateTagContribution({ tagger: { id: 'bad id', version: '1' }, items: [] }).issues).toEqual([{ code: 'bad_tagger', index: null }])
    expect(validateTagContribution({ tagger: { id: 'm', version: '1' }, items: 'x' }).issues).toEqual([{ code: 'not_an_object', index: null }])
    const v = validateTagContribution({
      tagger: { id: 'alice/my-llm', version: '2026-09' },
      items: [
        { work_id: 'doi:10.1000/a', tags: [{ tag: 'Sleep', confidence: 0.9 }] },
        { work_id: 'https://doi.org/10.1000/A', tags: [{ tag: 'Sleep', confidence: 0.9 }] },
        { work_id: 'nonsense', tags: [{ tag: 'Sleep', confidence: 0.9 }] },
        { work_id: 'onsite:7', tags: [{ tag: '', confidence: 1 }, { tag: 'Diet', confidence: 0.1 }, 'junk'] },
        null,
        { work_id: 'onsite:8', tags: [{ tag: 'Diet', confidence: 0.5 }] },
      ],
    }, { minConfidence: 0.3, maxItems: 5 })
    expect(v.items.map((i) => i.work_id)).toEqual(['doi:10.1000/a'])
    expect(v.issues).toEqual([
      { code: 'too_many_items', index: null }, { code: 'duplicate_work', index: 1 }, { code: 'bad_work_id', index: 2 },
      { code: 'no_valid_tags', index: 3 }, { code: 'bad_work_id', index: 4 },
    ])
    expect(v.dropped).toEqual({ invalid: 2, out_of_vocabulary: 0, below_threshold: 1, over_limit: 0 })
    expect(presentContributionIssues(v.issues, { locale: 'zh' })[1].text).toBe('同一篇论文在包里出现了两次，后一条没有收。')
  })
  // @spec SMV-TAGGER-007
  it('收包后写进账本：层级由收包方定，模型 id 加上贡献者前缀', async () => {
    const ledger = createTagLedger({ store: createMemoryTagLedgerStore() })
    const v = validateTagContribution({ tagger: { id: 'my-llm', version: '3' }, items: [{ work_id: 'onsite:9', tags: [{ tag: 'Sleep', confidence: 0.8 }] }] })
    for (const item of v.items) await ledger.submitSuggestions(item.work_id, item.suggestions, { id: `alice/${v.tagger!.id}`, version: v.tagger!.version })
    const [tag] = await ledger.workTags('onsite:9')
    expect(tag).toMatchObject({ tag_key: 'sleep', state: 'present', decided_by: 'model' })
  })
})

describe('0.6.6：词表匹配不认被否定的命中', () => {
  const t = createVocabularyTagger({ entries: [{ tag: 'Pharmacotherapy', aliases: ['pharmacological treatment', 'medication'] }, { tag: 'Stimulants', aliases: ['stimulant'] }, { tag: 'ADHD' }] })
  const tags = async (doc: Partial<Parameters<typeof t.tag>[0]>) => ((await t.tag({ work_id: "w", title: "", ...doc })) ?? []).map((s) => s.tag)
  // @spec SMV-TAGGER-002
  it('前一个词是 non / not / no / without，或后一个词是 naive / naïve：不算', async () => {
    expect(await tags({ title: 'Non-pharmacological treatment of ADHD' })).toEqual(['ADHD'])
    expect(await tags({ title: 'Stimulant-naive children with ADHD' })).toEqual(['ADHD'])
    expect(await tags({ title: 'Stimulant-naïve adults' })).toEqual([])
    expect(await tags({ title: 'Outcomes without medication' })).toEqual([])
  })
  // @spec SMV-TAGGER-002
  it('前一个词紧挨着 not / no：不算（大小写、连字符一样）；隔了一个词就照常算', async () => {
    expect(await tags({ title: 'Children not medication treated' })).toEqual([])
    expect(await tags({ title: 'No medication was given to controls' })).toEqual([])
    expect(await tags({ title: 'Outcomes in no-stimulant arms' })).toEqual([])
    expect(await tags({ title: 'NOT ADHD but anxiety' })).toEqual([])
    expect(await tags({ title: 'Not only stimulant but also exercise' })).toEqual(['Stimulants'])
    expect(await tags({ title: 'No medication versus medication' })).toEqual(['Pharmacotherapy'])
  })
  it('「with and / or without X」不算否定；free 不当否定（gluten-free diet 讲的正是饮食）', async () => {
    expect(await tags({ title: 'Children with and without ADHD' })).toEqual(['ADHD'])
    expect(await tags({ title: 'Exercise with or without stimulant medication' })).toEqual(['Pharmacotherapy', 'Stimulants'])
    const diet = createVocabularyTagger({ entries: [{ tag: 'Gluten' }, { tag: 'Relapse' }] })
    expect(((await diet.tag({ work_id: 'w', title: 'Gluten-free diet and relapse-free survival' })) ?? []).map((s) => s.tag)).toEqual(['Gluten', 'Relapse'])
  })
  // @spec SMV-TAGGER-002
  it('同一段里还有一处没被否定的命中，照常算；更远的否定不认', async () => {
    expect(await tags({ title: 'Non-pharmacological treatment versus pharmacological treatment' })).toEqual(['Pharmacotherapy'])
    expect(await tags({ title: 'Children not treated with any medication' })).toEqual(['Pharmacotherapy'])
    expect(await tags({ keywords: ['stimulant'] })).toEqual(['Stimulants'])
  })
})
