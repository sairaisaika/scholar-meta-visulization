/**
 * 模板句的一片——下钻与作品清单上的句子：往里一层、作者与来源、能不能免费读、被引、这批作品还挂着什么。
 * 中文在上、英文紧跟在下；句子在整本词典里的先后次序由 ../builtin.ts 按片拼回，片内的次序就是这里写的次序。
 */
import type { LocalizedText } from '../catalog'

type WorksTextKey =
  | 'siblings_partial' | 'children_title' | 'children_partial' | 'children_unavailable' | 'children_none' | 'children_no_tags' | 'node_works'
  | 'authors_more' | 'work_read_onsite' | 'work_free' | 'work_not_free' | 'work_access_unknown' | 'venue_with_type' | 'venue_oa'
  | 'work_cites' | 'work_cited_by' | 'work_citations' | 'facet_count' | 'facet_sample' | 'facet_onsite' | 'facet_more'
export const worksText: LocalizedText<WorksTextKey> = {
  zh: {
    siblings_partial: '同级只列出了一部分，其余这次没取到。',
    children_title: '再细分一层：{level}（{n} 个）',
    children_partial: '只列出了其中 {n} 个，其余这次没取到。',
    children_unavailable: '再细分的那一层这次没取到，稍后再试。',
    children_none: '这一层往里没有更细的分类。',
    children_no_tags: '还没有站内标签由编辑绑到这个主题。',
    node_works: '{n} 篇',
    authors_more: '{list} 等',
    work_read_onsite: '在{source}阅读',
    work_free: '可免费阅读',
    work_not_free: '没有已知的免费版本',
    work_access_unknown: '不清楚有没有免费版本',
    venue_with_type: '{name}（{type}）',
    venue_oa: '全刊开放获取',
    work_cites: '引用了这里的 {n} 篇',
    work_cited_by: '被这里的 {n} 篇引用',
    work_citations: '被引 {n} 次',
    facet_count: '{count} / {total} 篇',
    facet_sample: '在被引最多的 {n} 篇外部作品里',
    facet_onsite: '在 {n} 篇站内文章里',
    facet_more: '另有 {n} 个',
  },
  en: {
    siblings_partial: 'The list of items at this level is incomplete; the rest could not be retrieved this time.',
    children_title: 'One level more detailed: {level} ({n})',
    children_partial: 'The list is incomplete ({n} shown); the rest could not be retrieved this time.',
    children_unavailable: 'Could not retrieve the next level this time; try again later.',
    children_none: 'There is no finer level below this one.',
    children_no_tags: 'No on-site tags have been bound to this topic by an editor yet.',
    node_works: 'Works: {n}',
    authors_more: '{list} et al.',
    work_read_onsite: 'Read on {source}',
    work_free: 'Free to read',
    work_not_free: 'No known free version',
    work_access_unknown: 'Free access unknown',
    venue_with_type: '{name} ({type})',
    venue_oa: 'fully open access',
    work_cites: 'Cites {n} of the works listed here',
    work_cited_by: 'Cited by {n} of the works listed here',
    work_citations: 'Citations: {n}',
    facet_count: '{count} of {total}',
    facet_sample: 'Counted in the most-cited external works ({n})',
    facet_onsite: 'Counted in on-site articles ({n})',
    facet_more: '{n} more',
  },
}
