/**
 * 模板句的一片——图注与研究图谱上的句子：出处脚注、查询、口径、够不够画、合并结果的整句、站内与社区记录的篇数、等审阅的篇数。
 * 中文在上、英文紧跟在下；句子在整本词典里的先后次序由 ../builtin.ts 按片拼回，片内的次序就是这里写的次序。
 */
import type { LocalizedText } from '../catalog'

type CaptionTextKey =
  | 'footnote' | 'query' | 'unknown' | 'usable' | 'multi_label_sum' | 'graph_threshold' | 'graph_collapsed' | 'pooled' | 'sample'
  | 'onsite_only' | 'onsite_count' | 'community_count' | 'onsite_only_community' | 'external_unavailable_community'
  | 'external_no_match_community' | 'external_binding_gone' | 'external_binding_gone_community' | 'scope_primary' | 'scope_topics' | 'scope_other'
export const captionText: LocalizedText<CaptionTextKey> = {
  zh: {
    footnote: '来源：{source}（{license}），取数于 {date}',
    query: '查询：{query}',
    unknown: '另有 {n} 篇这一项没有值，不算进总数',
    usable: '{total} 条记录里有 {usable} 条够画这种图',
    multi_label_sum: '一篇可以同时算进好几类，各类加起来会超过 {n}',
    graph_threshold: '只画出现至少 {min} 次的标签与共现（共 {records} 篇文章）',
    graph_collapsed: '另有 {tags} 个标签、{edges} 组共现低于门槛，没有画',
    pooled: '{k} 项研究合起来（随机效应模型），用{metric}算：平均效果 {estimate}（95% 置信区间 {ci_low} 到 {ci_high}，说明这个平均数估得有多准）；换一项新研究，真实效果大概在 {pi_low} 到 {pi_high} 之间（95% 预测区间）；各研究结果的差别里，不是碰巧造成的约占 I² = {i2}',
    sample: '外部文献只列了被引最多的 {n} 篇：示例，不代表全体',
    onsite_only: '只有站内文章，不是这个话题的全部研究。',
    onsite_count: '站内文章 {n} 篇',
    community_count: '社区标注的记录 {n} 篇',
    onsite_only_community: '只有站内文章和社区标注的记录，没有外部文献库的示例，不是这个话题的全部研究。',
    external_unavailable_community: '这次没能连上外部文献库，下面只有站内文章和社区标注的记录；稍后再试。',
    external_no_match_community: '外部文献库里没有与这个标签对应的主题，下面只有站内文章和社区标注的记录。',
    external_binding_gone: '这个标签绑定的主题在外部文献库里查不到了，等编辑改绑；下面只有站内文章。',
    external_binding_gone_community: '这个标签绑定的主题在外部文献库里查不到了，等编辑改绑；下面只有站内文章和社区标注的记录。',
    scope_primary: '口径：以它为主主题的作品，共 {total} 篇',
    scope_topics: '口径：沾到这个主题的作品，共 {total} 篇',
    scope_other: '换一个口径是 {n} 篇（百分比随口径变）',
  },
  en: {
    footnote: 'Source: {source} ({license}), retrieved {date}',
    query: 'Query: {query}',
    unknown: 'Works with no value here, not counted in the total: {n}',
    usable: '{usable} of {total} records have enough for this chart',
    multi_label_sum: 'A work can count in several groups, so the groups add up to more than {n}',
    graph_threshold: 'Only tags and co-occurrences seen at least {min} times are drawn (articles: {records})',
    graph_collapsed: 'Below the threshold and not drawn: tags {tags}, co-occurrences {edges}',
    pooled: '{k} studies combined with a random-effects model, measured as {metric}: average effect {estimate} (95% CI {ci_low} to {ci_high}: how precisely the average is estimated); for a new study, the real effect is probably between {pi_low} and {pi_high} (95% prediction interval); share of the differences between studies that is more than chance: I² = {i2}',
    sample: 'External works: only the most cited are shown ({n}), a sample, not the whole',
    onsite_only: 'On-site articles only; this is not all research on the topic.',
    onsite_count: 'On-site articles: {n}',
    community_count: 'Community-annotated records: {n}',
    onsite_only_community: 'On-site articles and community-annotated records only, with no sample from the external database; this is not all research on the topic.',
    external_unavailable_community: 'The external database could not be reached this time; only on-site articles and community-annotated records are shown. Try again later.',
    external_no_match_community: 'The external database has no topic for this tag; only on-site articles and community-annotated records are shown.',
    external_binding_gone:
      'The topic this tag is bound to cannot be found in the external database; an editor needs to rebind it. Only on-site articles are shown.',
    external_binding_gone_community:
      'The topic this tag is bound to cannot be found in the external database; an editor needs to rebind it. '
      + 'Only on-site articles and community-annotated records are shown.',
    scope_primary: 'Scope: works with this as their primary topic, {total} in total',
    scope_topics: 'Scope: works tagged with this topic at all, {total} in total',
    scope_other: 'Works in the other scope: {n} (percentages depend on the scope)',
  },
}

type ReviewGateTextKey = 'onsite_pending'
export const reviewGateText: LocalizedText<ReviewGateTextKey> = {
  zh: {
    onsite_pending: '另有 {n} 篇站内文章在等审阅，审阅之后才计入。',
  },
  en: {
    onsite_pending: 'On-site articles waiting for review, not counted yet: {n}',
  },
}
