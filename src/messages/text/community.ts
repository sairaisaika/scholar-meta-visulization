/**
 * 模板句的一片——社区标注界面上的句子：作品名片、比例裁决、复录、分面与结果行，以及并框结果的标题与变化。
 * 中文在上、英文紧跟在下；句子在整本词典里的先后次序由 ../builtin.ts 按片拼回，片内的次序就是这里写的次序。
 */
import type { LocalizedText } from '../catalog'

type CommunityTextKey =
  | 'card_meta' | 'card_type' | 'card_type_hint' | 'card_retracted' | 'card_cited' | 'card_topics' | 'card_keywords' | 'card_mesh'
  | 'community_decided' | 'community_quorum' | 'community_quorum_none' | 'community_challenged' | 'community_pending_hint'
  | 'community_verification' | 'community_re_extractions' | 'community_reasons' | 'facet_value' | 'row_summary' | 'row_no_effect'
export const communityText: LocalizedText<CommunityTextKey> = {
  zh: {
    card_meta: '{year} · {authors}',
    card_type: '文献类型：{type}',
    card_type_hint: '这是出版物形态，不是研究设计——是不是随机试验要读原文的方法部分。',
    card_retracted: '已撤稿：不进任何统计。',
    card_cited: '被引 {n} 次（衡量关注度，不是质量）',
    card_topics: '文献库分的主题：{list}',
    card_keywords: '文献库的关键词：{list}',
    card_mesh: 'MeSH 主题词：{list}',
    community_decided: '{state}，由{tier}定',
    community_quorum: '{add} 人说有、{remove} 人说没有（{n} 人计票）：支持 {share}，{confidence} 区间 {low}–{high}，门槛 {threshold}',
    community_quorum_none: '还没有人计票',
    community_challenged: '另有 {n} 人反对，人数未达计票门槛，已列入维护者队列',
    community_pending_hint: '你这条入库后先是「待定」：要再有人认可（数字要盲复录一致）或编辑确认，才计入统计。',
    community_verification: '核验：{verification}',
    community_re_extractions: '独立复录一致：{n} 人',
    community_reasons: '不认可的理由：{list}',
    facet_value: '{facet} ＝ {value}',
    row_summary: '{outcome} · {comparison} · {timepoint}：{metric} {value}{interval}{n}（{locator}）',
    row_no_effect: '{outcome} · {comparison} · {timepoint}：只有方向（{direction}），没有数值（{locator}）',
  },
  en: {
    card_meta: '{year} · {authors}',
    card_type: 'Publication type: {type}',
    card_type_hint: 'This is the publication type, not the study design — whether it is a randomised trial is in the methods section.',
    card_retracted: 'Retracted: excluded from all counts.',
    card_cited: 'Cited {n} times (a measure of attention, not quality)',
    card_topics: 'Index topics: {list}',
    card_keywords: 'Index keywords: {list}',
    card_mesh: 'MeSH headings: {list}',
    community_decided: '{state}, decided by {tier}',
    community_quorum: '{add} say present, {remove} say absent ({n} counted): support {share}, {confidence} interval {low}–{high}, threshold {threshold}',
    community_quorum_none: 'No votes counted yet',
    community_challenged: '{n} more objected but below the counting threshold; queued for maintainers',
    community_pending_hint: 'Your submission starts as “pending”: it is counted only after another person endorses it (numbers need a matching blind re-extraction) or an editor confirms it.',
    community_verification: 'Verification: {verification}',
    community_re_extractions: 'Independent re-extractions agreeing: {n}',
    community_reasons: 'Reasons for disputing: {list}',
    facet_value: '{facet} = {value}',
    row_summary: '{outcome} · {comparison} · {timepoint}: {metric} {value}{interval}{n} ({locator})',
    row_no_effect: '{outcome} · {comparison} · {timepoint}: direction only ({direction}), no numbers ({locator})',
  },
}

type ResultFrameTextKey = 'frame_title' | 'frame_count' | 'frame_blockers' | 'frame_none' | 'frame_new' | 'frame_changed' | 'frame_unchanged'
export const resultFrameText: LocalizedText<ResultFrameTextKey> = {
  zh: {
    frame_title: '{outcome} · {comparison} · {timepoint}（{design} · {metric}）',
    frame_count: '{works} 篇作品 · {studies} 项研究 · {records} 条结果',
    frame_blockers: '不能合起来算：{list}',
    frame_none: '还没有能并框的结果行。',
    frame_new: '新 frame：{title}——{view}',
    frame_changed: '{title}：{before} → {after}（{what}）',
    frame_unchanged: '{title}：不变（{view}）',
  },
  en: {
    frame_title: '{outcome} · {comparison} · {timepoint} ({design} · {metric})',
    frame_count: '{works} works · {studies} studies · {records} results',
    frame_blockers: 'Cannot combine: {list}',
    frame_none: 'No result rows share a frame yet.',
    frame_new: 'New frame: {title} — {view}',
    frame_changed: '{title}: {before} → {after} ({what})',
    frame_unchanged: '{title}: unchanged ({view})',
  },
}
