/**
 * 模板句的一片——引用关系上的句子：一条引用为什么引、图例、一篇文章在这一批里的位置。
 * 中文在上、英文紧跟在下；句子在整本词典里的先后次序由 ../builtin.ts 按片拼回，片内的次序就是这里写的次序。
 */
import type { LocalizedText } from '../catalog'

type CitationTextKey =
  | 'link_declared' | 'link_undeclared' | 'links_undeclared' | 'links_machine' | 'legend_count' | 'ctx_design' | 'ctx_type'
  | 'ctx_topics' | 'ctx_rank' | 'ctx_cites_title' | 'ctx_cited_by_title' | 'ctx_advances' | 'ctx_overlap' | 'ctx_advances_part'
  | 'ctx_none' | 'ctx_scope_note' | 'ctx_citations_note'
export const citationText: LocalizedText<CitationTextKey> = {
  zh: {
    link_declared: '《{from}》引用《{to}》：{purposes}（{declarer}）',
    link_undeclared: '《{from}》引用《{to}》，没有说明为什么引用。',
    links_undeclared: '{n} 条引用没有说明为什么引用（引擎不替作者猜）。',
    links_machine: '有 {n} 条引用的用途是机器判读的，未经人工核对。',
    legend_count: '{n} 条',
    ctx_design: '研究设计：{design}',
    ctx_type: '文献类型：{type}',
    ctx_topics: '它还涉及：{list}',
    ctx_rank: '被引 {n} 次，在这里列出的 {k} 篇外部作品里排第 {rank}',
    ctx_cites_title: '它引用的（它拿这些做了什么）',
    ctx_cited_by_title: '引用它的（它们拿它做了什么）',
    ctx_advances: '这里引用它的 {total} 篇里：{parts}。',
    ctx_overlap: '一篇可以兼有几种用途，所以各项加起来会多于篇数。',
    ctx_advances_part: '{n} 篇{phrase}',
    ctx_none: '这一批里没有和它有引用关系的作品。',
    ctx_scope_note: '只看这一批里的引用：不在这里的文章引用了它、或被它引用，都没有算进来。',
    ctx_citations_note: '被引次数衡量的是关注度，不是研究质量；它随时间累积，发表早的天然多。',
  },
  en: {
    link_declared: '“{from}” cites “{to}”: {purposes} ({declarer})',
    link_undeclared: '“{from}” cites “{to}”; no reason was given.',
    links_undeclared: 'Citations with no stated reason: {n} (the engine does not guess).',
    links_machine: 'Citations whose purpose was machine-classified, not checked by a person: {n}.',
    legend_count: '{n}',
    ctx_design: 'Study design: {design}',
    ctx_type: 'Type: {type}',
    ctx_topics: 'Also about: {list}',
    ctx_rank: 'Citations: {n}; rank {rank} of the {k} external works listed here',
    ctx_cites_title: 'What it cites, and how it uses them',
    ctx_cited_by_title: 'What cites it, and what they do with it',
    ctx_advances: 'Works here that cite it: {total}. What they do with it: {parts}.',
    ctx_overlap: 'One work can do several of these, so the counts can add up to more than the number of works.',
    ctx_advances_part: '{phrase} ({n})',
    ctx_none: 'No work in this batch cites it or is cited by it.',
    ctx_scope_note: 'Only citations within this batch are shown; links to works not listed here are not counted.',
    ctx_citations_note: 'Citation counts measure attention, not quality, and build up over time, so older works naturally have more.',
  },
}
