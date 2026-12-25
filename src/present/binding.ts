/**
 * 标签绑定：读者看到的状态、给编辑看的候选与待办队列。
 */
import type { EvidenceBindingQueueItem, EvidenceBindingSuggestion, EvidenceExternalMatch, EvidenceTagBinding } from '../types'
import type { BindingBadge } from '../messages'
import { formatMessage } from '../messages'
import type { PresentOptions, CaveatView } from './context'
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

export function presentBinding(binding: EvidenceTagBinding | null | undefined, externalMatch?: EvidenceExternalMatch, opts: PresentOptions = {}): BindingView {
  const c = context(opts)
  const badge = bindingBadge(binding)
  return {
    badge,
    text: formatMessage(c.m.binding[badge], { topic: binding?.topic_name ?? '' }),
    status_text: externalMatch ? c.m.external[externalMatch] : null,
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
    status_text: c.m.external[it.external_match],
    candidate_text: it.candidate ? formatMessage(c.m.text.queue_candidate, { topic: it.candidate.display_name }) : null,
  }))
}
