/**
 * 模板句的一片——研究框架（同一件事的研究分三圈）界面上的句子：来源、各圈篇数、槽的对齐、抄数队列、缺口图。
 * 中文在上、英文紧跟在下；句子在整本词典里的先后次序由 ../builtin.ts 按片拼回，片内的次序就是这里写的次序。
 */
import type { LocalizedText } from '../catalog'

type FrameTextKey =
  | 'frame_source_model' | 'frame_source_community' | 'frame_counts' | 'frame_truncated' | 'frame_slot_line' | 'frame_via'
  | 'frame_primary_yes' | 'frame_primary_no' | 'frame_primary_unknown' | 'frame_queue' | 'frame_queue_none' | 'frame_map_empty'
  | 'frame_map_title' | 'frame_not_pooled'
export const frameText: LocalizedText<FrameTextKey> = {
  zh: {
    frame_source_model: '模型建议 · 不计票',
    frame_source_community: '社区确认',
    frame_counts: '核心 {core} 篇 · 相近 {near} 篇 · 相关 {related} 篇',
    frame_truncated: '另有 {n} 篇没有列出',
    frame_slot_line: '{slot}：{match}',
    frame_via: '（{via}）',
    frame_primary_yes: '原始研究',
    frame_primary_no: '综述 / meta 分析',
    frame_primary_unknown: '设计未知',
    frame_queue: '核心组里有 {n} 篇原始研究还没抄出数字：想画森林图，下一步就是把它们的数字抄出来',
    frame_queue_none: '核心组里的原始研究都已经有数字了，或者还没有原始研究',
    frame_map_empty: '核心和相近组里，还没有哪篇原始研究同时标了「用了什么」和「量了什么」',
    frame_map_title: '用了什么 × 量了什么：每格是原始研究的篇数（只数篇数，不把数字合起来）',
    frame_not_pooled: '分组只告诉你哪些研究在做同一件事，不把数字合起来；森林图只用抄出来、核对过的数字',
  },
  en: {
    frame_source_model: 'Model suggestion · not a vote',
    frame_source_community: 'Community-confirmed',
    frame_counts: 'Core {core} · Near {near} · Related {related}',
    frame_truncated: 'Not listed: {n}',
    frame_slot_line: '{slot}: {match}',
    frame_via: ' ({via})',
    frame_primary_yes: 'Primary study',
    frame_primary_no: 'Review / meta-analysis',
    frame_primary_unknown: 'Design unknown',
    frame_queue: 'Primary studies in the core group with no numbers copied out yet: {n}. Copying them out is the next step towards a forest plot',
    frame_queue_none: 'Every primary study in the core group has numbers, or there are no primary studies yet',
    frame_map_empty: 'No primary study in the core or near groups is tagged with both what was tried and what was measured yet',
    frame_map_title: 'What was tried × what was measured: each cell counts primary studies (counts only, no numbers are combined)',
    frame_not_pooled: 'Grouping only tells you which studies do the same thing; no numbers are combined. Forest plots only use numbers that were copied out and checked',
  },
}
