/**
 * 标签绑定：读者看到的状态、给编辑看的候选与待办队列。
 */
import type { EvidenceBindingQueueItem, EvidenceBindingSuggestion, EvidenceExternalMatch, EvidenceTagBinding } from '../types'
import type { BindingBadge } from '../messages'
import { formatMessage, getMessages } from '../messages'
import type { PresentOptions, CaveatView, Ctx } from './context'
import { context } from './context'

export interface BindingView {
  badge: BindingBadge
  text: string
  /** 外部层状态的一句话 */
  status_text: string | null
  /** 机器绑定时必须印的限定 */
  caveat: CaveatView | null
}

export function bindingBadge(binding: EvidenceTagBinding | null | undefined): BindingBadge {
  if (!binding) return 'none'
  if (binding.kind === 'curated') return 'curated'
  if (binding.kind === 'rejected') return 'rejected'
  return binding.confidence === 'exact' ? 'machine_exact' : 'machine_first_hit'
}

/**
 * 外部层状态的那一句（绑定卡与图谱提示共用）。两种情况不用 `external[match]` 的原句：
 * 绑定着一个主题、外部文献库却查不到它（`no_match`）——说「没有对应的主题」与绑定卡上的主题名自相矛盾；
 * 图上有社区记录——「下面只有站内文章」不成立。宿主自带的词典没有这几句时用引擎自带的同语言说法。
 */
export function externalStatusText(match: EvidenceExternalMatch, binding: EvidenceTagBinding | null | undefined, hasCommunity: boolean, c: Ctx): string {
  const own = getMessages(c.locale).text
  const say = (key: 'external_binding_gone' | 'external_binding_gone_community' | 'external_no_match_community' | 'external_unavailable_community') =>
    c.m.text[key] ?? own[key] ?? c.m.external[match]
  if (match === 'no_match' && binding?.topic_id && binding.kind !== 'rejected') {
    return say(hasCommunity ? 'external_binding_gone_community' : 'external_binding_gone')
  }
  if (hasCommunity && match === 'no_match') return say('external_no_match_community')
  if (hasCommunity && match === 'unavailable') return say('external_unavailable_community')
  return c.m.external[match]
}

export function presentBinding(binding: EvidenceTagBinding | null | undefined, externalMatch?: EvidenceExternalMatch, opts: PresentOptions = {}): BindingView {
  const c = context(opts)
  const badge = bindingBadge(binding)
  return {
    badge,
    text: formatMessage(c.m.binding[badge], { topic: binding?.topic_name ?? '' }),
    status_text: externalMatch ? externalStatusText(externalMatch, binding, false, c) : null,
    caveat: badge === 'machine_exact' || badge === 'machine_first_hit' ? { key: 'machine_binding', text: c.m.caveat.machine_binding } : null,
  }
}

export interface BindingSuggestionView {
  topic_id: string
  display_name: string
  name_text: string
  rank_text: string | null
  cited_text: string | null
  works_count_text: string | null
}

/** 给编辑看的绑定候选（两路证据分开写，不合成一个分数）。 */
export function presentBindingSuggestions(suggestions: readonly EvidenceBindingSuggestion[], opts: PresentOptions = {}): BindingSuggestionView[] {
  const c = context(opts)
  return suggestions.map((s) => ({
    topic_id: s.topic_id,
    display_name: s.display_name,
    name_text: s.name_match === 'exact' ? c.m.text.name_exact : s.name_match === 'contains' ? c.m.text.name_contains : c.m.text.name_none,
    rank_text: s.rank === null ? null : formatMessage(c.m.text.autocomplete_rank, { rank: s.rank + 1 }),
    cited_text: s.cited
      ? formatMessage(c.m.text.cited_evidence, {
        works: c.int(s.cited.works), in_topic: c.int(s.cited.in_topic), share: c.pct(s.cited.share),
        ci_low: c.pct(s.cited.ci_low), ci_high: c.pct(s.cited.ci_high),
      })
      : null,
    works_count_text: s.works_count === null ? null : c.int(s.works_count),
  }))
}

export interface BindingQueueRowView {
  tag_key: string
  label: string
  articles: number
  articles_text: string
  /** 读者现在看到的是什么：机器绑定（同名 / 第一条）还是没有绑定 */
  badge: BindingBadge
  status_text: string
  candidate_text: string | null
}

/** 编辑的待办队列 → 一行一个标签：多少篇文章、读者现在看到什么、机器给的候选。 */
export function presentBindingQueue(items: readonly EvidenceBindingQueueItem[], opts: PresentOptions = {}): BindingQueueRowView[] {
  const c = context(opts)
  return items.map((it) => ({
    tag_key: it.tag_key,
    label: it.label,
    articles: it.articles,
    articles_text: formatMessage(c.m.text.queue_articles, { n: c.int(it.articles) }),
    badge: bindingBadge(it.binding),
    status_text: externalStatusText(it.external_match, it.binding, false, c),
    candidate_text: it.candidate ? formatMessage(c.m.text.queue_candidate, { topic: it.candidate.display_name }) : null,
  }))
}
