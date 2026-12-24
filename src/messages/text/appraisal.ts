/**
 * 模板句的一片——偏倚风险与证据确定性的句子：单项评定、汇总、敏感性分析、GRADE 评级。
 * 中文在上、英文紧跟在下；句子在整本词典里的先后次序由 ../builtin.ts 按片拼回，片内的次序就是这里写的次序。
 */
import type { LocalizedText } from '../catalog'

type AppraisalTextKey =
  | 'rob_record' | 'rob_not_assessed' | 'rob_source' | 'rob_summary' | 'rob_missing' | 'sensitivity' | 'pooled_short' | 'certainty'
  | 'certainty_down' | 'certainty_up' | 'certainty_unavailable'
export const appraisalText: LocalizedText<AppraisalTextKey> = {
  zh: {
    rob_record: '{tool}：{judgement}',
    rob_not_assessed: '未评估偏倚风险',
    rob_source: '评定：{source}',
    rob_summary: '偏倚风险（{tools}）：{parts}',
    rob_missing: '{n} 项没有评估',
    sensitivity: '去掉 {excluded} 项偏倚风险高的研究（做法上很可能有毛病）再算一遍（剩 {k} 项）：{result}',
    pooled_short: '平均效果 {estimate}（95% 置信区间 {ci_low} 到 {ci_high}）',
    certainty: '这个结论有多可靠（GRADE 证据确定性）：{level}——说的是「{outcome}」；评定：{source}',
    certainty_down: '因为{list}，调低了',
    certainty_up: '因为{list}，调高了',
    certainty_unavailable: '这次没取到证据确定性评级，稍后再试。',
  },
  en: {
    rob_record: '{tool}: {judgement}',
    rob_not_assessed: 'Risk of bias not assessed',
    rob_source: 'Assessed by {source}',
    rob_summary: 'Risk of bias ({tools}): {parts}',
    rob_missing: '{n} not assessed',
    sensitivity: 'Leaving out studies at high risk of bias (likely flaws in how they were done; {excluded} removed, {k} left): {result}',
    pooled_short: 'average effect {estimate} (95% CI {ci_low} to {ci_high})',
    certainty: 'How sure we can be (GRADE certainty of evidence): {level} for “{outcome}”; assessed by {source}',
    certainty_down: 'lowered because of {list}',
    certainty_up: 'raised because of {list}',
    certainty_unavailable: 'The certainty-of-evidence ratings could not be loaded this time; please try again later.',
  },
}
