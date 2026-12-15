import { alignStudyFrames, checkConceptHierarchy, getMessages, presentFrameNeighborhood, studyFrameFromCommunity, studyFrameOf } from '../src'
import type { EvidenceCommunityWork, EvidenceConcept, EvidenceStudyFrame } from '../src'

const concept = (id: string, facet: EvidenceConcept['facet'], en: string, broader: string[] = [], aliases: string[] = []): EvidenceConcept => ({
  id, facet, label: { en, zh: en }, aliases, broader, status: 'active',
})
// 干预：哌甲酯、安非他明 › 兴奋剂 › 药物治疗；托莫西汀 › 非兴奋剂 › 药物治疗；认知行为治疗另一枝
const CONCEPTS: EvidenceConcept[] = [
  concept('c:intervention/pharmacotherapy', 'intervention', 'Pharmacotherapy'),
  concept('c:intervention/stimulants', 'intervention', 'Stimulants', ['c:intervention/pharmacotherapy']),
  concept('c:intervention/non-stimulants', 'intervention', 'Non-stimulants', ['c:intervention/pharmacotherapy']),
  concept('c:intervention/methylphenidate', 'intervention', 'Methylphenidate', ['c:intervention/stimulants'], ['MPH', 'Ritalin']),
  concept('c:intervention/amphetamine', 'intervention', 'Amphetamine', ['c:intervention/stimulants']),
  concept('c:intervention/atomoxetine', 'intervention', 'Atomoxetine', ['c:intervention/non-stimulants']),
  concept('c:intervention/cbt', 'intervention', 'Cognitive behavioral therapy'),
  concept('c:comparison/placebo', 'comparison', 'Placebo'),
  concept('c:population/children', 'population', 'Children'),
  concept('c:population/adults', 'population', 'Adults'),
  concept('c:population/adhd', 'population', 'ADHD'),
  concept('c:outcome/mental-health-symptoms', 'outcome', 'Mental health symptoms'),
  concept('c:outcome/adhd-symptoms', 'outcome', 'ADHD symptoms', ['c:outcome/mental-health-symptoms'], ['ADHD-RS']),
  concept('c:outcome/anxiety-symptoms', 'outcome', 'Anxiety symptoms', ['c:outcome/mental-health-symptoms']),
  concept('c:timepoint/8-weeks', 'timepoint', '8 weeks'),
]

const frame = (work_id: string, tags: string[], extra: Partial<Parameters<typeof studyFrameOf>[0]> = {}) =>
  studyFrameOf({ work_id, tags: tags.map((label) => ({ label, source: 'model' as const })), year: 2020, ...extra }, CONCEPTS)

// 对照实验里那篇：一篇讲多种药的综述；模型从标签推出了「横断面研究」，但它的出版物形态是综述
const SEED = frame('doi:seed', ['ADHD', 'Children', 'Methylphenidate', 'Atomoxetine', 'ADHD symptoms', 'Cross-sectional study', 'Rating scales'], { publication_type: 'review', title: 'Pharmacological options for ADHD in children' })
const POOL: EvidenceStudyFrame[] = [
  frame('doi:a', ['ADHD', 'Children', 'MPH', 'Placebo', 'ADHD-RS', 'Randomized controlled trial'], { year: 2019 }), // 同药同人群同结局 ⇒ 核心
  frame('doi:a2', ['ADHD', 'Children', 'Methylphenidate', 'ADHD symptoms', 'Randomized controlled trial'], { year: 2018, rows: 2 }), // 核心，已有数字
  frame('doi:b', ['ADHD', 'Children', 'Amphetamine', 'ADHD symptoms', 'Randomized controlled trial'], { year: 2021 }), // 同类药 ⇒ 相近
  frame('doi:c', ['ADHD', 'Children', 'Cognitive behavioral therapy', 'ADHD symptoms', 'Randomized controlled trial']), // 干预不同 ⇒ 相关
  frame('doi:e', ['ADHD', 'Adults', 'Methylphenidate', 'ADHD symptoms', 'Randomized controlled trial']), // 成人：研究对象对不上，不能进核心
  frame('doi:d', ['Autism', 'Genetics']), // 无关
  frame('doi:s', ['ADHD', 'Children', 'Methylphenidate', 'Atomoxetine', 'Systematic review'], { year: 2022 }), // 另一篇综述，没写结局 ⇒ 相近（核心要结局也一样）
]

describe('研究框架：标签经概念词表分组', () => {
  it('标签按概念的分面进槽；词表外的进「其他」；模型从标签推出的原始研究设计遇到综述时不用', () => {
    expect(SEED.slots.intervention.map((v) => v.concept_id)).toEqual(['c:intervention/methylphenidate', 'c:intervention/atomoxetine'])
    expect(SEED.slots.subject.map((v) => v.label)).toEqual(['ADHD', 'Children'])
    expect(SEED.slots.outcome.map((v) => v.concept_id)).toEqual(['c:outcome/adhd-symptoms'])
    expect(SEED.other.map((v) => v.label)).toEqual(['Rating scales'])
    expect([SEED.design, SEED.primary]).toEqual([null, false])
    // 别名也能解析；设计词只用来推设计，不当内容标签
    const a = POOL[0]!
    expect([a.slots.intervention[0]!.concept_id, a.slots.comparison[0]!.concept_id, a.design, a.primary, a.other]).toEqual(['c:intervention/methylphenidate', 'c:comparison/placebo', { value: 'rct', source: 'model' }, true, []])
  })

  it('社区的标签优先于同键的模型建议；时间点概念不进论文层', () => {
    const f = studyFrameOf({ work_id: 'w', tags: [{ label: 'Methylphenidate', source: 'model' }, { label: 'methylphenidate', source: 'community' }, { label: '8 weeks', source: 'community' }] }, CONCEPTS)
    expect(f.slots.intervention).toEqual([{ key: 'methylphenidate', label: 'methylphenidate', concept_id: 'c:intervention/methylphenidate', source: 'community' }])
    expect(f.other.map((v) => v.label)).toEqual(['8 weeks'])
  })

  it('从社区导出的作品：只用成立的标签与已裁决的设计；模型建议另给', () => {
    const tag = (label: string, state: 'present' | 'absent' | 'disputed') => ({ tag_key: label.toLowerCase(), label, state, decided_by: 'contributor', support: {}, last_changed: '2026-01-01T00:00:00Z' }) as EvidenceCommunityWork['tags'][number]
    const work = {
      work_id: 'doi:w', aliases: [], card: { title: 'T', year: 2024, publication_type: 'article', topics: [{ id: 'openalex:T1', display_name: 'x' }] },
      tags: [tag('Methylphenidate', 'present'), tag('Adults', 'absent'), tag('Placebo', 'disputed')],
      pending: [], rows: [{}, {}], unsure: 0, updated_at: '2026-01-01T00:00:00Z',
      facets: { design: { value: 'rct', decision: { state: 'accepted' }, locators: [] } },
    } as unknown as EvidenceCommunityWork
    const f = studyFrameFromCommunity(work, CONCEPTS, { suggestions: [{ label: 'Children' }] })
    expect([f.slots.intervention.map((v) => v.source), f.slots.subject.map((v) => [v.label, v.source]), f.slots.comparison, f.design, f.rows, f.topic_ids])
      .toEqual([['community'], [['Children', 'model']], [], { value: 'rct', source: 'community' }, 2, ['openalex:T1']])
    // 社区判了「没有」的概念，模型写成「vs X」也挡住（0.6.13）
    const rejectedPlacebo = { ...work, tags: [tag('Placebo', 'absent')] } as unknown as EvidenceCommunityWork
    expect(studyFrameFromCommunity(rejectedPlacebo, CONCEPTS, { suggestions: [{ label: 'vs Placebo' }, { label: 'vs Methylphenidate' }] }).slots.comparison.map((v) => v.concept_id))
      .toEqual(['c:intervention/methylphenidate'])
  })
})

describe('研究框架：三圈对齐', () => {
  const nb = alignStudyFrames(SEED, POOL, CONCEPTS, { maxShare: 1, minSharedTags: 1 })
  const ring = (id: string) => nb.neighbors.find((x) => x.work_id === id)?.ring ?? null
  const slot = (id: string, s: string) => nb.neighbors.find((x) => x.work_id === id)!.slots.find((x) => x.slot === s)!

  // @spec SMV-FRAME-001
  it('同药同人群同结局 ⇒ 核心；同类药、或结局不知道 ⇒ 相近；干预不同或人群不同 ⇒ 相关；无关的不出现', () => {
    // 种子是综述：同药同人群同结局的试验因设计不同档进相近（0.6.7），不进核心
    expect([ring('doi:a'), ring('doi:a2'), ring('doi:s'), ring('doi:b'), ring('doi:c'), ring('doi:e'), ring('doi:d')]).toEqual(['near', 'near', 'near', 'near', 'related', 'related', null])
    expect(nb.counts).toEqual({ core: 0, near: 4, related: 2 })
  })

  // @spec SMV-FRAME-009
  it('逐槽说明对到哪一级：同类药对到「兴奋剂」；种子没写对照 ⇒ 不知道；成人试验的研究对象只对上 ADHD', () => {
    expect([slot('doi:b', 'intervention').match, slot('doi:b', 'intervention').via.map((t) => t.label)]).toEqual(['broader', ['Pharmacotherapy', 'Stimulants']])
    expect(slot('doi:a', 'comparison').match).toBe('unknown')
    expect([slot('doi:a', 'intervention').match, slot('doi:a', 'intervention').via.map((t) => t.key)]).toEqual(['exact', ['c:intervention/methylphenidate']])
    // 研究对象是限定条件：ADHD 一样、但儿童对成人 ⇒ 不一样；干预、结局都一样也进不了核心
    expect([slot('doi:e', 'subject').match, slot('doi:e', 'intervention').match, slot('doi:e', 'outcome').match]).toEqual(['none', 'exact', 'exact'])
    // 设计只报告：综述对试验 ⇒ none，但不影响圈
    expect([slot('doi:a', 'design').match, slot('doi:s', 'design').match]).toEqual(['none', 'broader']) // 综述对综述：同为二次研究
  })

  it('排序：核心在前；同圈里对上的槽多的在前、再按年份新到旧', () => {
    expect(nb.neighbors.map((x) => x.work_id)).toEqual(['doi:a', 'doi:a2', 'doi:s', 'doi:b', 'doi:c', 'doi:e']) // s 没写结局，对上的槽少一个
  })

  it('证据地图只数核心与相近圈里的原始研究（种子是综述，不算）；队列是核心圈里没有数字的原始研究', () => {
    // MPH 与 Methylphenidate 是同一个概念，并成一行
    expect([nb.map.interventions.map((t) => t.key), nb.map.outcomes.map((t) => t.key), nb.map.cells, nb.map.studies]).toEqual([['c:intervention/amphetamine', 'c:intervention/methylphenidate'], ['c:outcome/adhd-symptoms'], [[1], [2]], 3])
    expect(nb.queue).toEqual(['doi:a'])
    expect(nb.caveats).toEqual(['model_only', 'seed_is_secondary'])
  })

  it('人人都有的主题与标签不算共享；池的顺序不影响结果', () => {
    const strict = alignStudyFrames(SEED, POOL, CONCEPTS, { minPoolForShare: 1 })
    // ADHD、Children、ADHD symptoms 都超过 20%：不算共享；0.6.11 起对齐时也拿掉，干预又不同的 c 干脆不再是邻居
    expect(strict.neighbors.find((x) => x.work_id === 'doi:c')?.shared_tags ?? []).toEqual([])
    expect(alignStudyFrames(SEED, [...POOL].reverse(), CONCEPTS, { maxShare: 1, minSharedTags: 1 })).toEqual(nb)
  })

  it('limit 截断要报出来；没有词表时如实提示', () => {
    const cut = alignStudyFrames(SEED, POOL, CONCEPTS, { limit: 2, maxShare: 1, minSharedTags: 1 })
    expect([cut.neighbors.length, cut.truncated, cut.counts.near]).toEqual([2, 4, 4])
    const none = alignStudyFrames(frame('x', ['ADHD']), POOL, [])
    expect(none.caveats).toEqual(expect.arrayContaining(['no_concepts', 'few_slots']))
  })
})

describe('研究框架：视图', () => {
  const nb = alignStudyFrames(SEED, POOL, CONCEPTS, { maxShare: 1, minSharedTags: 1 })
  it('中文：四组芯片注明来源、三圈、逐槽说明、队列与「不合并数字」', () => {
    const v = presentFrameNeighborhood(nb, { locale: 'zh' })
    expect(v.groups.map((g) => [g.title, g.chips.map((c) => c.label)])).toEqual([['研究对象', ['ADHD', 'Children']], ['干预 / 暴露', ['Methylphenidate', 'Atomoxetine']], ['对照', []], ['结局', ['ADHD symptoms']]])
    expect(v.groups[1]!.chips[0]!.source_text).toBe('模型建议 · 不计票')
    expect(v.design_text).toBe('研究设计：综述 / meta 分析')
    expect(v.counts_text).toBe('核心 0 篇 · 相近 4 篇 · 相关 2 篇')
    const b = v.rings[1]!.items.find((i) => i.work_id === 'doi:b')!
    expect([v.rings[1]!.label, b.slot_texts[1], b.unknown_text]).toEqual(['相近', '干预 / 暴露：同一个上位（Pharmacotherapy、Stimulants）', '有一边不知道：对照'])
    expect(v.queue_text).toContain('1 篇原始研究还没抄出数字')
    expect(v.note_text).toContain('不把数字合起来')
  })
  it('地图与对齐说明里的概念名按语言挑', () => {
    const zhConcepts = CONCEPTS.map((c) => (c.id === 'c:intervention/methylphenidate' ? { ...c, label: { en: 'Methylphenidate', zh: '哌甲酯' } } : c))
    const v = presentFrameNeighborhood(alignStudyFrames(SEED, POOL, zhConcepts, { maxShare: 1, minSharedTags: 1 }), { locale: 'zh' })
    expect(v.map.interventions).toEqual(['Amphetamine', '哌甲酯'])
    expect(v.rings[1]!.items.find((i) => i.work_id === 'doi:a')!.slot_texts).toContain('干预 / 暴露：一样（哌甲酯）')
  })
  it('英文：没有中文标点', () => {
    const v = presentFrameNeighborhood(nb, { locale: 'en' })
    const all = JSON.stringify([v.design_text, v.rings.flatMap((r) => r.items.flatMap((i) => [...i.slot_texts, i.unknown_text]))])
    expect(all).not.toMatch(/[：（）、]/)
    expect(v.design_text).toBe('Study design: Review / meta-analysis')
  })
})

describe('概念词表校验', () => {
  it('好词表没有问题', () => {
    expect(checkConceptHierarchy(CONCEPTS)).toEqual([])
  })
  // @spec SMV-FRAME-011
  it('未知上位、跨分面上位、环、超过 3 级、同一写法指向两个概念、重复 id 都报', () => {
    const bad: EvidenceConcept[] = [
      concept('c:intervention/a', 'intervention', 'A', ['c:intervention/missing']),
      concept('c:intervention/b', 'intervention', 'B', ['c:outcome/x']),
      concept('c:outcome/x', 'outcome', 'X'),
      concept('c:outcome/c1', 'outcome', 'C1', ['c:outcome/c2']), concept('c:outcome/c2', 'outcome', 'C2', ['c:outcome/c1']),
      concept('c:outcome/d0', 'outcome', 'D0'), concept('c:outcome/d1', 'outcome', 'D1', ['c:outcome/d0']), concept('c:outcome/d2', 'outcome', 'D2', ['c:outcome/d1']),
      concept('c:outcome/d3', 'outcome', 'D3', ['c:outcome/d2']), concept('c:outcome/d4', 'outcome', 'D4', ['c:outcome/d3']),
      concept('c:outcome/y', 'outcome', 'Y', [], ['X']),
      concept('c:outcome/x', 'outcome', 'X again'),
    ]
    expect(checkConceptHierarchy(bad).map((i) => [i.code, i.concept_id])).toEqual([
      ['ambiguous_alias', 'c:outcome/y'], ['cross_facet_broader', 'c:intervention/b'], ['cycle', 'c:outcome/c1'],
      ['duplicate_id', 'c:outcome/x'], ['too_deep', 'c:outcome/d4'], ['unknown_broader', 'c:intervention/a'],
    ])
  })
})

describe('研究框架：评审挑出的边界', () => {
  // @spec SMV-FRAME-003
  it('研究对象：同属一个上位的兄弟（儿童 / 成人）不算配上；上下位（ADHD / 成人 ADHD）算', () => {
    const withAge = [...CONCEPTS.filter((c) => c.facet !== 'population'),
      concept('c:population/age', 'population', 'Age group'),
      concept('c:population/children', 'population', 'Children', ['c:population/age']),
      concept('c:population/adults', 'population', 'Adults', ['c:population/age']),
      concept('c:population/adhd', 'population', 'ADHD'),
      concept('c:population/adult-adhd', 'population', 'Adult ADHD', ['c:population/adhd'])]
    const f = (id: string, tags: string[]) => studyFrameOf({ work_id: id, tags: tags.map((label) => ({ label, source: 'model' as const })) }, withAge)
    const seed = f('s', ['ADHD', 'Children', 'Methylphenidate', 'ADHD symptoms'])
    const nb = alignStudyFrames(seed, [f('adult', ['ADHD', 'Adults', 'Methylphenidate', 'ADHD symptoms']), f('sub', ['Adult ADHD', 'Methylphenidate', 'ADHD symptoms'])], withAge)
    const subj = (id: string) => nb.neighbors.find((x) => x.work_id === id)!.slots.find((s) => s.slot === 'subject')!.match
    expect([subj('adult'), nb.neighbors.find((x) => x.work_id === 'adult')!.ring]).toEqual(['none', 'related'])
    // 种子只写 ADHD（不限年龄）时，成人 ADHD 是它的下位 ⇒ 对到上位
    const general = alignStudyFrames(f('g', ['ADHD', 'Methylphenidate', 'ADHD symptoms']), [f('sub', ['Adult ADHD', 'Methylphenidate', 'ADHD symptoms'])], withAge)
    expect([general.neighbors[0]!.slots.find((s) => s.slot === 'subject')!.match, general.neighbors[0]!.ring]).toEqual(['broader', 'near'])
  })

  it('研究对象连上位一起比（0.6.13）：「儿童 + ADHD」对只写「成人 ADHD」（上位有成人）⇒ 不一样；学龄前儿童对儿童仍是上位，不升为一样', () => {
    const withAge = [...CONCEPTS.filter((c) => c.facet !== 'population'),
      concept('c:population/children', 'population', 'Children'),
      concept('c:population/preschool', 'population', 'Preschool children', ['c:population/children']),
      concept('c:population/adults', 'population', 'Adults'),
      concept('c:population/adhd', 'population', 'ADHD'),
      concept('c:population/adult-adhd', 'population', 'Adult ADHD', ['c:population/adhd', 'c:population/adults'])]
    const f = (id: string, tags: string[]) => studyFrameOf({ work_id: id, tags: tags.map((label) => ({ label, source: 'model' as const })) }, withAge)
    const subj = (seed: EvidenceStudyFrame, other: EvidenceStudyFrame) => alignStudyFrames(seed, [other], withAge).neighbors[0]!.slots.find((s) => s.slot === 'subject')!.match
    const kids = f('k', ['ADHD', 'Children', 'Methylphenidate', 'ADHD symptoms'])
    expect(subj(kids, f('a', ['Adult ADHD', 'Methylphenidate', 'ADHD symptoms']))).toBe('none')
    expect(subj(f('a', ['Adult ADHD', 'Methylphenidate', 'ADHD symptoms']), kids)).toBe('none')
    // 只写 ADHD 的一边不限年龄：仍对到上位
    expect(subj(f('g', ['ADHD', 'Methylphenidate']), f('a', ['Adult ADHD', 'Methylphenidate']))).toBe('broader')
    expect(subj(f('p', ['ADHD', 'Preschool children', 'Methylphenidate']), kids)).toBe('exact')
    expect(subj(f('p', ['Preschool children', 'Methylphenidate']), f('c', ['Children', 'Methylphenidate']))).toBe('broader')
  })

  // @spec SMV-FRAME-006
  it('核心要求对上的干预是两边的主角（0.6.13）：列了一串干预的综述只因其中一样对上，进相近；两种药里对上一种仍可核心', () => {
    const broad = frame('doi:broad', ['ADHD', 'Children', 'Methylphenidate', 'Cognitive behavioral therapy', 'Amphetamine', 'ADHD symptoms', 'Systematic review'])
    const cbtReview = frame('doi:cbt', ['ADHD', 'Children', 'Cognitive behavioral therapy', 'ADHD symptoms', 'Systematic review'])
    expect(alignStudyFrames(cbtReview, [broad], CONCEPTS).neighbors[0]!.ring).toBe('near')
    const two = frame('doi:two', ['ADHD', 'Children', 'Methylphenidate', 'Atomoxetine', 'ADHD symptoms', 'Randomized controlled trial'])
    expect(alignStudyFrames(two, [POOL[1]!], CONCEPTS).neighbors[0]!.ring).toBe('core')
    // 缺数字队列不受这条限制：泛泛综述照样「做同一件事」
    expect(alignStudyFrames(cbtReview, [broad], CONCEPTS).queue).toEqual([])
    const review = (id: string, tags: string[]) => frame(id, ['ADHD', 'Children', ...tags, 'ADHD symptoms', 'Systematic review'])
    const ring = (a: EvidenceStudyFrame, b: EvidenceStudyFrame) => alignStudyFrames(a, [b], CONCEPTS).neighbors[0]!.ring
    const mph = review('doi:m', ['Methylphenidate'])
    // 药与它的类一起标（哌甲酯 + 兴奋剂 + 药物治疗）：类不计入，仍是核心
    expect(ring(mph, review('doi:mc', ['Methylphenidate', 'Stimulants', 'Pharmacotherapy']))).toBe('core')
    // 同一概念的几个别名算一个：哌甲酯（MPH、Ritalin）+ 托莫西汀 是 1 / 2，核心；别名不能把 1 / 3 凑成多数
    expect(ring(mph, review('doi:ma', ['MPH', 'Ritalin', 'Atomoxetine']))).toBe('core')
    expect(ring(mph, review('doi:mb', ['MPH', 'Ritalin', 'Atomoxetine', 'Cognitive behavioral therapy']))).toBe('near')
    // 原始研究不受限制：三臂试验里哌甲酯那一臂照样是核心
    const trial = (id: string, tags: string[]) => frame(id, ['ADHD', 'Children', ...tags, 'ADHD symptoms', 'Randomized controlled trial'])
    expect(ring(trial('doi:t1', ['Methylphenidate']), trial('doi:t3', ['Methylphenidate', 'Atomoxetine', 'Cognitive behavioral therapy']))).toBe('core')
  })

  // @spec SMV-FRAME-010
  it('池里同一个作品键出现多次：只算一次，留结果行多的；池的顺序不影响结果', () => {
    const dupA = frame('doi:a', ['ADHD', 'Children', 'MPH', 'ADHD-RS'])
    const dupB = { ...dupA, rows: 3 }
    const one = alignStudyFrames(SEED, [dupA, dupB], CONCEPTS)
    expect([one.counts.core, one.neighbors.map((x) => x.rows), one.queue]).toEqual([1, [3], []])
    expect(alignStudyFrames(SEED, [dupB, dupA], CONCEPTS)).toEqual(one)
  })

  // @spec SMV-FRAME-012
  it.todo('整池一次对齐：每一篇的邻居与逐篇对齐逐字相同')

  it('调用方改了词表数组：索引重建，新概念能解析', () => {
    const list = [...CONCEPTS]
    expect(studyFrameOf({ work_id: 'w', tags: [{ label: 'Viloxazine', source: 'model' }] }, list).slots.intervention).toEqual([])
    list.push(concept('c:intervention/viloxazine', 'intervention', 'Viloxazine', ['c:intervention/non-stimulants']))
    expect(studyFrameOf({ work_id: 'w', tags: [{ label: 'Viloxazine', source: 'model' }] }, list).slots.intervention.map((v) => v.concept_id)).toEqual(['c:intervention/viloxazine'])
  })

  it('词表校验：同一个写法在两个分面里也算歧义（标签不带分面）', () => {
    const issues = checkConceptHierarchy([concept('c:population/anxiety', 'population', 'Anxiety'), concept('c:outcome/anxiety', 'outcome', 'Anxiety')])
    expect(issues.map((i) => i.code)).toEqual(['ambiguous_alias'])
  })

  it('小池子不按比例过滤共享标签（比例没有意义）', () => {
    const s = frame('s', ['Rating scales', 'Prevalence'], { topic_ids: ['T9'] })
    const o = frame('o', ['Rating scales', 'Prevalence'], { topic_ids: ['T9'] })
    expect(alignStudyFrames(s, [o], CONCEPTS).neighbors.map((x) => [x.ring, x.shared_tags])).toEqual([['related', ['prevalence', 'rating scales']]])
  })

  it('出版物形态写成 systematic-review 也算综述；limit 给 NaN 用缺省', () => {
    const r = frame('r', ['Methylphenidate', 'Cross-sectional study'], { publication_type: 'systematic-review' })
    expect([r.design, r.primary]).toEqual([null, false])
    expect(alignStudyFrames(SEED, POOL, CONCEPTS, { limit: Number.NaN }).truncated).toBe(0)
  })

  it('设计槽用自己的说法；宿主自己的词典缺研究框架这几节时回落到引擎文案', () => {
    const nb = alignStudyFrames(frame('t', ['Children', 'Methylphenidate', 'ADHD symptoms', 'Randomized controlled trial']), [frame('c', ['Children', 'Methylphenidate', 'ADHD symptoms', 'Cohort study'])], CONCEPTS)
    const v = presentFrameNeighborhood(nb, { locale: 'zh' })
    expect(v.rings[0]!.items[0]!.slot_texts).toContain('研究设计：同为原始研究，或同为综述')
    const base = getMessages('en')
    const own = { ...base, frameSlot: undefined, frameRing: undefined, frameMatch: undefined, frameDesignMatch: undefined, frameCaveat: undefined,
      text: Object.fromEntries(Object.entries(base.text).filter(([k]) => !k.startsWith('frame_'))) } as unknown as typeof base
    const fallback = presentFrameNeighborhood(nb, { locale: 'en', messages: own })
    expect([fallback.groups[0]!.title, fallback.counts_text]).toEqual(['Participants', 'Core 1 · Near 0 · Related 0'])
  })
})

describe('研究框架：真实数据暴露的两条', () => {
  it('同一个泛概念（词表里还有下位）只算同一个上位，不算一样', () => {
    const nb = alignStudyFrames(frame('p', ['Children', 'Pharmacotherapy', 'ADHD symptoms']), [frame('q', ['Children', 'Pharmacotherapy', 'Cognitive behavioral therapy', 'ADHD symptoms'])], CONCEPTS)
    const x = nb.neighbors[0]!
    expect([x.ring, x.slots.find((s) => s.slot === 'intervention')!.match]).toEqual(['near', 'broader'])
  })
  // @spec SMV-FRAME-002
  it('干预一样但结局不知道 ⇒ 不进核心（核心要量同一个结局）', () => {
    const nb = alignStudyFrames(frame('p', ['Children', 'Methylphenidate']), [frame('q', ['Children', 'Methylphenidate', 'ADHD symptoms'])], CONCEPTS)
    expect([nb.neighbors[0]!.ring, nb.counts.core]).toEqual(['near', 0])
  })
})

describe('0.6.6：只用来归类的概念', () => {
  it('两边都写了标成 grouping 的概念只算同一个上位，进不了核心', () => {
    const withGrouping = [...CONCEPTS, { ...concept('c:intervention/prenatal-exposure', 'intervention', 'Prenatal exposure'), grouping: true }]
    const f = (id: string) => studyFrameOf({ work_id: id, tags: ['Children', 'Prenatal exposure', 'ADHD symptoms'].map((label) => ({ label, source: 'model' as const })) }, withGrouping)
    const nb = alignStudyFrames(f('a'), [f('b')], withGrouping)
    expect([nb.neighbors[0]!.slots.find((s) => s.slot === 'intervention')!.match, nb.neighbors[0]!.ring]).toEqual(['broader', 'near'])
  })
})

describe('0.6.7：核心圈要求设计同档', () => {
  const f = (id: string, tags: string[], extra: Partial<Parameters<typeof studyFrameOf>[0]> = {}) => frame(id, ['Children', 'Methylphenidate', 'ADHD symptoms', ...tags], extra)
  // @spec SMV-FRAME-007, SMV-FRAME-001
  it('试验对试验 ⇒ 核心；试验对综述 ⇒ 相近；设计不知道 ⇒ 不拦', () => {
    const nb = alignStudyFrames(f('t', ['Randomized controlled trial']), [f('t2', ['Randomized controlled trial']), f('c', ['Cohort study']), f('r', ['Systematic review']), f('u', [])], CONCEPTS)
    const ring = (id: string) => nb.neighbors.find((x) => x.work_id === id)!.ring
    expect([ring('t2'), ring('c'), ring('r'), ring('u')]).toEqual(['core', 'core', 'near', 'core'])
  })
  // @spec SMV-FRAME-007
  it('种子是综述：内容上做同一件事的试验在相近圈，但照样进缺数字的队列', () => {
    const nb = alignStudyFrames(f('r', ['Systematic review']), [f('t', ['Randomized controlled trial']), f('t2', ['Randomized controlled trial'], { rows: 2 })], CONCEPTS)
    expect([nb.counts.core, nb.counts.near, nb.queue]).toEqual([0, 2, ['t']])
  })
})

describe('0.6.7：标题明说是综述 / meta 分析的算二次研究', () => {
  const p = (title: string) => studyFrameOf({ work_id: 'w', title, tags: [] }, CONCEPTS).primary
  it('综述、meta 分析、伞形 / 范围综述 ⇒ 不是原始研究；病历回顾与普通试验 ⇒ 看不出', () => {
    expect(['Exercise for ADHD: a systematic review and meta-analysis', 'A meta analysis of neurofeedback', 'Umbrella review of ADHD treatments', 'A review of the efficacy of atomoxetine', 'Review of reviews on stimulants', 'Scoping review: digital therapeutics'].map(p)).toEqual([false, false, false, false, false, false])
    // 「A randomized trial」从 0.6.9 起由标题推成随机对照试验（原始研究）
    expect(['A retrospective chart review of stimulant use', 'Medical records review of ADHD diagnoses', 'A randomized trial of methylphenidate', 'Peer relationships in children with ADHD'].map(p)).toEqual([null, null, true, null])
  })
})

describe('0.6.8：社区裁决不成立的标签压住模型建议', () => {
  // @spec SMV-FRAME-008
  it('社区说 absent 的标签，模型再建议也不进框架；成立的照常', () => {
    const tag = (label: string, state: 'present' | 'absent') => ({ tag_key: label.toLowerCase(), label, state, decided_by: 'contributor', support: {}, last_changed: '2026-01-01T00:00:00Z' }) as EvidenceCommunityWork['tags'][number]
    const work = { work_id: 'w', aliases: [], card: { title: 'T', year: 2024, publication_type: 'article', topics: [] }, tags: [tag('Methylphenidate', 'absent'), tag('Children', 'present')], pending: [], rows: [], unsure: 0, updated_at: '', facets: {} } as unknown as EvidenceCommunityWork
    const f = studyFrameFromCommunity(work, CONCEPTS, { suggestions: [{ label: 'Methylphenidate' }, { label: 'ADHD symptoms' }] })
    expect([f.slots.intervention, f.slots.subject.map((v) => v.source), f.slots.outcome.map((v) => v.label)]).toEqual([[], ['community'], ['ADHD symptoms']])
  })
})

describe('0.6.9：设计的推断——标题、MeSH 与只说明是原始研究的线索', () => {
  const f = (title: string, tags: string[] = [], publication_type: string | null = 'article') => studyFrameOf({ work_id: 'w', title, publication_type, tags: tags.map((label) => ({ label, source: 'model' as const })) }, CONCEPTS)
  it('标题里明确写出的设计', () => {
    expect([
      'A randomized controlled trial of methylphenidate', 'Double-blind placebo-controlled crossover study', 'A non-randomized pilot of exercise',
      'Quasi-experimental evaluation of a school program', 'A case-control study of prenatal smoking', 'Cross-sectional survey of teachers',
      'A qualitative interview study with parents', 'Mixed-methods evaluation', 'A case report of atomoxetine-induced Raynaud', 'ADHD in a Danish birth cohort',
    ].map((t) => f(t).design?.value)).toEqual(['rct', 'rct', 'non_randomised_controlled', 'non_randomised_controlled', 'case_control', 'cross_sectional', 'qualitative', 'mixed_methods', 'case_series', 'cohort'])
  })
  it('MeSH 的设计主题词与只说明是原始研究的线索；讲试验的主题词不推设计', () => {
    expect([f('X', ['Cohort Studies', 'Prospective Studies']).design?.value, f('X', ['Qualitative Research']).design?.value, f('X', ['Double-Blind Method']).design?.value]).toEqual(['cohort', 'qualitative', 'rct'])
    // 评审抽查后收紧：Cohort Studies 单独出现、Single-Blind Method 只算原始研究；标题有 baseline / prevalence 时不从「cohort」推队列
    expect([f('X', ['Cohort Studies']), f('X', ['Single-Blind Method']), f('Prevalence and comorbidity in the ABCD baseline cohort')].map((x) => [x.design, x.primary])).toEqual([[null, true], [null, true], [null, null]])
    expect([f('X', ['Longitudinal Studies']), f('Nationwide register-based study of stimulants'), f('An open-label trial')].map((x) => [x.design, x.primary])).toEqual([[null, true], [null, true], [null, true]])
    expect([f('X', ['Randomized Controlled Trials as Topic']).design, f('X', ['Randomized Controlled Trials as Topic']).primary]).toEqual([null, null])
  })
  it('综述不推原始研究设计；明确的设计词优先于标题；没有线索就是不知道', () => {
    expect([f('A systematic review of randomized trials').primary, f('A systematic review of randomized trials').design]).toEqual([false, null])
    expect(f('A randomized trial', ['Case-Control Studies']).design?.value).toBe('case_control')
    expect([f('Peer relationships in ADHD').design, f('Peer relationships in ADHD').primary]).toEqual([null, null])
  })
})

describe('0.6.10：读摘要的模型用的两个写法', () => {
  it('「Non-randomized controlled study」推非随机对照；「Original research」只算原始研究', () => {
    const f = (tag: string) => studyFrameOf({ work_id: 'w', title: 'X', tags: [{ label: tag, source: 'model' }] }, CONCEPTS)
    expect([f('Non-randomized controlled study').design?.value, f('Original research').design, f('Original research').primary]).toEqual(['non_randomised_controlled', null, true])
  })
})

describe('0.6.11：人人都有的概念不决定圈', () => {
  // 池子够大（≥ 20 篇）、每篇都有 ADHD：研究对象只共享 ADHD 时不算对上的一组
  const f = (id: string, tags: string[]) => frame(id, ['ADHD', ...tags])
  const filler = Array.from({ length: 22 }, (_, i) => f(`fill${i}`, [i % 2 ? 'Cognitive behavioral therapy' : 'Anxiety symptoms']))
  const seed = f('s', ['Methylphenidate', 'ADHD symptoms'])
  const nb = alignStudyFrames(seed, [...filler, f('same', ['Methylphenidate', 'ADHD symptoms']), f('class', ['Amphetamine']), f('kids', ['Children', 'Methylphenidate', 'ADHD symptoms'])], CONCEPTS)
  const x = (id: string) => nb.neighbors.find((n) => n.work_id === id)
  // @spec SMV-FRAME-004
  it('只共享 ADHD ⇒ 研究对象记为 common；同药同结局照样是核心', () => {
    expect([x('same')!.slots.find((s) => s.slot === 'subject')!.match, x('same')!.ring]).toEqual(['common', 'core'])
  })
  // @spec SMV-FRAME-004
  it('以前靠「研究对象一样 + 干预同类」就进相近的，现在不进', () => {
    expect(x('class')?.ring ?? null).not.toBe('near')
  })
  it('种子没写年龄、对方写了儿童：仍是共享 ADHD（不算对不上），核心不受影响', () => {
    expect([x('kids')!.slots.find((s) => s.slot === 'subject')!.match, x('kids')!.ring]).toEqual(['common', 'core'])
  })
  // @spec SMV-FRAME-003
  it('年龄段再常见也要比：儿童对成人照旧不一样，进不了核心（独立评审抓到的回归）', () => {
    // 池里儿童、成人都很常见（> 20%）
    const many = Array.from({ length: 24 }, (_, i) => f(`m${i}`, [i % 2 ? 'Children' : 'Adults', 'Cognitive behavioral therapy']))
    const kid = f('kid', ['Children', 'Methylphenidate', 'ADHD symptoms'])
    const r = alignStudyFrames(kid, [...many, f('adult', ['Adults', 'Methylphenidate', 'ADHD symptoms']), f('kid2', ['Children', 'Methylphenidate', 'ADHD symptoms'])], CONCEPTS)
    const g = (id: string) => r.neighbors.find((n) => n.work_id === id)
    expect([g('adult')!.slots.find((s) => s.slot === 'subject')!.match, g('adult')!.ring]).toEqual(['none', 'related'])
    // 同为儿童：「一样」靠的是常见的概念 ⇒ common，不算对上，但也不拦核心
    expect([g('kid2')!.slots.find((s) => s.slot === 'subject')!.match, g('kid2')!.ring]).toEqual(['common', 'core'])
  })
  it('视图写明「只共享人人都有的，不算」', () => {
    const v = presentFrameNeighborhood(nb, { locale: 'zh' })
    expect(v.rings[0]!.items.find((i) => i.work_id === 'same')!.slot_texts).toContain('研究对象：只共享人人都有的，不算（ADHD）')
  })
})

describe('0.6.12：「vs X」表示对照', () => {
  // @spec SMV-FRAME-005
  it('「vs Methylphenidate」进对照组，不进干预组；「vs placebo」照旧', () => {
    const f = studyFrameOf({ work_id: 'w', title: 'X', tags: ['Amphetamine', 'vs Methylphenidate', 'vs placebo'].map((label) => ({ label, source: 'model' as const })) }, CONCEPTS)
    expect([f.slots.intervention.map((v) => v.concept_id), f.slots.comparison.map((v) => [v.concept_id, v.label])]).toEqual([
      ['c:intervention/amphetamine'], [['c:intervention/methylphenidate', 'Methylphenidate'], ['c:comparison/placebo', 'placebo']],
    ])
  })
  // @spec SMV-FRAME-005
  it('以哌甲酯为对照的试验与以哌甲酯为干预的试验：干预组对不上，进不了核心', () => {
    const a = studyFrameOf({ work_id: 'a', title: 'X', tags: ['Children', 'Neurofeedback', 'vs Methylphenidate', 'ADHD symptoms'].map((label) => ({ label, source: 'model' as const })) }, CONCEPTS)
    const b = studyFrameOf({ work_id: 'b', title: 'Y', tags: ['Children', 'Methylphenidate', 'ADHD symptoms'].map((label) => ({ label, source: 'model' as const })) }, CONCEPTS)
    const nb = alignStudyFrames(b, [a], CONCEPTS)
    expect(nb.neighbors[0]?.ring ?? null).not.toBe('core')
  })
})
