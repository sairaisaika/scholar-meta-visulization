/**
 * 词典的一片——社区标注：裁决状态、复录档、分面、断言种类、裁决问题、导出读取问题、阶梯差距里的字段名。
 * 每一节中文在上、英文紧跟在下；整本词典里各节的先后次序不在这里定（见 ../builtin.ts）。
 */
import type { LocalizedSection } from '../catalog'

export const communityState: LocalizedSection<'communityState'> = {
  zh: {
    confirmed: '有（编辑确认）', removed: '没有（编辑确认）', accepted: '有（社区认可）', rejected: '没有（社区否决）',
    disputed: '有争议（不计入，等审核）', pending: '待定（支持还不够，不计入）',
  },
  en: {
    confirmed: 'Present (editor confirmed)',
    removed: 'Absent (editor confirmed)',
    accepted: 'Present (community accepted)',
    rejected: 'Absent (community rejected)',
    disputed: 'Disputed (left out until reviewed)', pending: 'Pending (not enough support yet; left out)',
  },
}

export const verification: LocalizedSection<'verification'> = {
  zh: { single: '一人抄录', double: '两人独立一致', editor: '编辑核验' },
  en: { single: 'Single transcription', double: 'Two independent agree', editor: 'Editor verified' },
}

export const facet: LocalizedSection<'facet'> = {
  zh: { outcome: '结局', population: '人群', intervention: '干预', comparison: '比较', timepoint: '时点' },
  en: { outcome: 'Outcome', population: 'Population', intervention: 'Intervention', comparison: 'Comparison', timepoint: 'Timepoint' },
}

export const annotationKind: LocalizedSection<'annotationKind'> = {
  zh: { tag: '标签', facet: '分面', row: '结果行', review: '评议', binding: '主题绑定', independence: '独立性', appraisal: '偏倚评估' },
  en: { tag: 'Tag', facet: 'Facet', row: 'Result row', review: 'Review', binding: 'Topic binding', independence: 'Independence', appraisal: 'Risk of bias' },
}

export const communityIssue: LocalizedSection<'communityIssue'> = {
  zh: {
    missing_locator: '没写原文出处，先不计入', competing_value: '同一处有两个不同的数值，这一条先不计入', extraction_conflict: '有人抄出或提交的数值与这里的不一致',
    needs_re_extraction: '还差一次独立复录', insufficient_tier: '层级不够，不能做这种断言',
  },
  en: {
    missing_locator: 'No source location given; left out for now',
    competing_value: 'Two different values for the same slot; this one is left out',
    extraction_conflict: 'Someone extracted or submitted values that differ from these',
    needs_re_extraction: 'One independent re-extraction still needed', insufficient_tier: 'Tier too low for this kind of assertion',
  },
}

export const exportIssue: LocalizedSection<'exportIssue'> = {
  zh: {
    not_an_object: '不是对象', contract_mismatch: '契约版本对不上（只接受同一主次版本）', bad_manifest: '清单形状不对', bad_work: '作品条目形状不对',
    bad_state: '裁决状态认不出', abstract_not_allowed: '导出里不许带摘要', duplicate_work: '同一作品出现两次', too_many_works: '作品太多', bad_binding: '绑定形状不对', bad_concept: '概念形状不对',
  },
  en: {
    not_an_object: 'Not an object',
    contract_mismatch: 'Contract version mismatch (same major.minor required)',
    bad_manifest: 'Malformed manifest',
    bad_work: 'Malformed work entry',
    bad_state: 'Unknown decision state',
    abstract_not_allowed: 'Abstracts are not allowed in the export',
    duplicate_work: 'Work listed twice',
    too_many_works: 'Too many works',
    bad_binding: 'Malformed binding',
    bad_concept: 'Malformed concept',
  },
}

export const ladderField: LocalizedSection<'ladderField'> = {
  zh: { direction: '方向', n: '人数', p_value: '准确的 p 值', value: '效果的数字', ci: '范围（95% 区间）' },
  en: { direction: 'direction', n: 'number of people', p_value: 'exact p-value', value: 'effect number', ci: 'range (95% interval)' },
}
