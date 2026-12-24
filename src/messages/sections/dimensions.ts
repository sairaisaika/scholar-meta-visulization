/**
 * 词典的一片——计数的维度：维度名、百分比的分母、比例可不可信、层级名、封闭词表的桶名、发表来源类型、出版物形态的白话。
 * 每一节中文在上、英文紧跟在下；整本词典里各节的先后次序不在这里定（见 ../builtin.ts）。
 */
import type { LocalizedSection } from '../catalog'

const PUBLICATION_TYPES_ZH: Record<string, string> = {
  article: '论文', review: '综述', preprint: '预印本', 'book-chapter': '书章', book: '专著', dissertation: '学位论文',
  dataset: '数据集', editorial: '社论', letter: '通信', erratum: '勘误', paratext: '附文', report: '报告', other: '其他',
  'peer-review': '同行评议意见', standard: '标准', 'reference-entry': '参考条目', 'supplementary-materials': '补充材料',
  commentary: '评论',
}
const PUBLICATION_TYPES_EN: Record<string, string> = {
  article: 'Article', review: 'Review', preprint: 'Preprint', 'book-chapter': 'Book chapter', book: 'Book', dissertation: 'Dissertation',
  dataset: 'Dataset', editorial: 'Editorial', letter: 'Letter', erratum: 'Erratum', paratext: 'Paratext', report: 'Report', other: 'Other',
  'peer-review': 'Peer review', standard: 'Standard', 'reference-entry': 'Reference entry', 'supplementary-materials': 'Supplementary materials',
  commentary: 'Commentary',
}

// 出版物形态的白话：只写常见的几种，外部源的新形态没有说明（不猜）
const PUBLICATION_TYPE_MEANINGS_ZH: Record<string, string> = {
  article: '正式发表的文章。文献库不记录它用的是什么研究设计（试验、调查还是访谈），要看原文的方法部分。',
  review: '综述：把已有研究汇总起来看，不是新做的研究；适合先了解全貌。',
  preprint: '预印本：还没有经过同行评审，正式发表前结论可能改动。',
  'book-chapter': '书中的一章：篇幅长、讨论面广，评审方式因出版社而异。',
  book: '专著：篇幅长、讨论面广，评审方式因出版社而异。',
  dissertation: '学位论文：博士或硕士研究的完整报告，通常没有经过期刊的同行评审。',
  dataset: '数据集：研究数据本身，别的研究可以拿去再用。',
  editorial: '社论：期刊编辑的观点文章，不是研究。',
  letter: '通信：简短的评论或短报告，常常是回应别的文章。',
  erratum: '勘误：更正已发表文章里的错误。',
  report: '报告：机构或项目发布的文件，通常不经过期刊的同行评审。',
  'peer-review': '同行评议意见：审稿人对一篇稿件的评审意见。',
  commentary: '评论：对别的研究或话题的看法，不是新的研究。',
}
const PUBLICATION_TYPE_MEANINGS_EN: Record<string, string> = {
  article: 'A formally published article. The index does not record its study design (trial, survey, interviews…); see its methods section.',
  review: 'A review: it pulls together existing research rather than reporting a new study, so it is a good way to see the overall picture.',
  preprint: 'A preprint: not yet peer reviewed, and its findings may change before formal publication.',
  'book-chapter': 'A book chapter: longer and broader; how it was reviewed depends on the publisher.',
  book: 'A book: longer and broader; how it was reviewed depends on the publisher.',
  dissertation: 'A dissertation: the full report of a doctoral or master’s project, usually not peer reviewed by a journal.',
  dataset: 'A dataset: the research data itself, which other studies can reuse.',
  editorial: 'An editorial: an opinion piece by the journal’s editors, not a study.',
  letter: 'A letter: a short comment or brief report, often responding to another article.',
  erratum: 'An erratum: a correction to a published article.',
  report: 'A report issued by an organisation or project, usually not peer reviewed by a journal.',
  'peer-review': 'A peer-review report: a reviewer’s comments on a manuscript.',
  commentary: 'A commentary: a view on other research or a topic, not a new study.',
}

export const dimension: LocalizedSection<'dimension'> = {
  zh: {
    publication_year: '发表年份', institution_type: '机构部门', global_south: '全球南方', country: '国家 / 地区', language: '语言',
    oa_status: '开放获取状态', publication_type: '出版物形态', retracted: '撤稿', subfield: '学科（子领域）',
    study_type: '研究设计', tag: '标签', self_reported_claim: '作者自报结果类型',
  },
  en: {
    publication_year: 'Publication year', institution_type: 'Institution type', global_south: 'Global South', country: 'Country / region',
    language: 'Language', oa_status: 'Open-access status', publication_type: 'Publication type', retracted: 'Retraction',
    subfield: 'Subfield', study_type: 'Study design', tag: 'Tag', self_reported_claim: 'Self-reported result type',
  },
}

export const denominator: LocalizedSection<'denominator'> = {
  zh: {
    works_in_scope: '百分比按范围内全部 {n} 篇算',
    works_with_value: '百分比按这一项有值的 {n} 篇算',
    works_with_identified_institution: '百分比按至少认得出一个机构的 {n} 篇算',
    works_with_country: '百分比按至少知道一个机构国家的 {n} 篇算',
  },
  en: {
    works_in_scope: 'Percentages are out of all {n} works in scope',
    works_with_value: 'Percentages are out of the {n} works that have a value here',
    works_with_identified_institution: 'Percentages are out of the {n} works with at least one known institution',
    works_with_country: 'Percentages are out of the {n} works with at least one known institution country',
  },
}

export const reliability: LocalizedSection<'reliability'> = {
  zh: {
    ok: '篇数够了。',
    insufficient_n: '不到 30 篇，只给篇数，不给百分比。',
    wide_interval: '篇数偏少，这个百分比不太准（95% 区间从低到高跨了 30 个百分点以上）。',
  },
  en: {
    ok: 'Enough works.',
    insufficient_n: 'Fewer than 30 works: counts only, no percentages.',
    wide_interval: 'Few works: this percentage could be well off (the range is 30 points or wider).',
  },
}

export const scale: LocalizedSection<'scale'> = {
  zh: { tag: '标签', topic: '主题', subfield: '子领域', field: '领域', domain: '大类' },
  en: { tag: 'Tag', topic: 'Topic', subfield: 'Subfield', field: 'Field', domain: 'Domain' },
}

export const bucket: LocalizedSection<'bucket'> = {
  zh: {
    institution_type: {
      education: '教育机构', healthcare: '医疗机构', company: '企业', archive: '档案机构', nonprofit: '非营利组织',
      government: '政府机构', facility: '研究设施', funder: '资助机构', other: '其他',
    },
    oa_status: { gold: '金色 OA', diamond: '钻石 OA', green: '绿色 OA', hybrid: '混合 OA', bronze: '铜色 OA', closed: '非开放获取' },
    publication_type: PUBLICATION_TYPES_ZH,
    global_south: { true: '全球南方', false: '非全球南方' },
    retracted: { true: '已撤稿', false: '未撤稿' },
  },
  en: {
    institution_type: {
      education: 'Education', healthcare: 'Healthcare', company: 'Company', archive: 'Archive', nonprofit: 'Nonprofit',
      government: 'Government', facility: 'Facility', funder: 'Funder', other: 'Other',
    },
    oa_status: { gold: 'Gold OA', diamond: 'Diamond OA', green: 'Green OA', hybrid: 'Hybrid OA', bronze: 'Bronze OA', closed: 'Closed' },
    publication_type: PUBLICATION_TYPES_EN,
    global_south: { true: 'Global South', false: 'Not Global South' },
    retracted: { true: 'Retracted', false: 'Not retracted' },
  },
}

export const venueType: LocalizedSection<'venueType'> = {
  zh: {
    journal: '期刊', repository: '知识库 / 预印本库', conference: '会议', 'ebook platform': '电子书平台', 'book series': '丛书',
    metadata: '元数据库', other: '其他',
  },
  en: {
    journal: 'journal', repository: 'repository', conference: 'conference', 'ebook platform': 'e-book platform', 'book series': 'book series',
    metadata: 'metadata', other: 'other',
  },
}

export const publicationTypeMeaning: LocalizedSection<'publicationTypeMeaning'> = {
  zh: PUBLICATION_TYPE_MEANINGS_ZH,
  en: PUBLICATION_TYPE_MEANINGS_EN,
}
