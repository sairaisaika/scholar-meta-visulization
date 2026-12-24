/**
 * 模板句的一片——绑定建议与待绑队列上的句子：引用证据、名称相似度、候选主题。
 * 中文在上、英文紧跟在下；句子在整本词典里的先后次序由 ../builtin.ts 按片拼回，片内的次序就是这里写的次序。
 */
import type { LocalizedText } from '../catalog'

type BindingTextKey =
  | 'cited_evidence' | 'autocomplete_rank' | 'name_exact' | 'name_contains' | 'name_none' | 'provisional' | 'undeclared_design'
  | 'queue_articles' | 'queue_candidate'
export const bindingText: LocalizedText<BindingTextKey> = {
  zh: {
    cited_evidence: '引用证据：带这个标签的文章引用的 {works} 篇文献里，{in_topic} 篇的主主题是它（{share}，95% 区间 {ci_low}–{ci_high}）',
    autocomplete_rank: '名称搜索第 {rank} 位',
    name_exact: '名称相同',
    name_contains: '名称部分相同',
    name_none: '名称不同',
    provisional: '暂定',
    undeclared_design: '{n} 篇没有申报研究设计',
    queue_articles: '{n} 篇文章',
    queue_candidate: '候选主题：{topic}',
  },
  en: {
    cited_evidence: 'Citation evidence: of {works} works cited by articles with this tag, {in_topic} have this as their primary topic ({share}, 95% interval {ci_low}–{ci_high})',
    autocomplete_rank: 'Name search rank {rank}',
    name_exact: 'Same name',
    name_contains: 'Partly the same name',
    name_none: 'Different name',
    provisional: 'provisional',
    undeclared_design: 'Articles with no declared study design: {n}',
    queue_articles: 'Articles: {n}',
    queue_candidate: 'Candidate topic: {topic}',
  },
}
