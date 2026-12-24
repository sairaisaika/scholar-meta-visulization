/**
 * 模板句的一片——打标签质量报告上的句子：精确率与召回率、覆盖、逐标签、一致性。
 * 中文在上、英文紧跟在下；句子在整本词典里的先后次序由 ../builtin.ts 按片拼回，片内的次序就是这里写的次序。
 */
import type { LocalizedText } from '../catalog'

type QualityTextKey = 'quality_none' | 'quality_summary' | 'quality_coverage' | 'quality_macro' | 'quality_tag' | 'quality_agreement' | 'quality_kappa'
export const qualityText: LocalizedText<QualityTextKey> = {
  zh: {
    quality_none: '还没有标准答案，算不出质量。',
    quality_summary: '精确率 {precision} · 召回率 {recall} · F1 {f1}（命中 {tp}，多给 {fp}，漏掉 {fn}）',
    quality_coverage: '标准答案 {gold} 篇，其中 {covered} 篇有建议（{coverage}）',
    quality_macro: '按标签平均的 F1：{f1}',
    quality_tag: '{label}：精确率 {precision} · 召回率 {recall} · F1 {f1}（标准答案里 {support} 篇）',
    quality_agreement: '{n} 对里 {agreed} 对一致（{agreement}）',
    quality_kappa: '扣掉碰巧一致后的 κ：{kappa}',
  },
  en: {
    quality_none: 'No reference labels yet, so quality cannot be computed.',
    quality_summary: 'Precision {precision} · recall {recall} · F1 {f1} ({tp} correct, {fp} extra, {fn} missed)',
    quality_coverage: '{gold} works have reference labels; {covered} of them have suggestions ({coverage})',
    quality_macro: 'F1 averaged over tags: {f1}',
    quality_tag: '{label}: precision {precision} · recall {recall} · F1 {f1} ({support} works in the reference)',
    quality_agreement: '{agreed} of {n} pairs agree ({agreement})',
    quality_kappa: 'κ after removing chance agreement: {kappa}',
  },
}
