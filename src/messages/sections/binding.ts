/**
 * 词典的一片——标签对应到外部主题：外部层这次的结果、绑定徽章。
 * 每一节中文在上、英文紧跟在下；整本词典里各节的先后次序不在这里定（见 ../builtin.ts）。
 */
import type { LocalizedSection } from '../catalog'

export const external: LocalizedSection<'external'> = {
  zh: {
    matched: '已对应到外部文献库的主题。',
    no_match: '外部文献库里没有与这个标签对应的主题，下面只有站内文章。',
    unavailable: '这次没能连上外部文献库，下面只有站内文章；稍后再试。',
    not_queried: '没有查询外部文献库（只对公开文章里出现过的标签查询，或者站点没有接外部源）。',
    needs_review: '外部文献库里有候选主题，但还没经编辑确认，暂不显示外部文献。',
  },
  en: {
    matched: 'Matched to a topic in the external literature database.',
    no_match: 'The external database has no topic for this tag; only on-site articles are shown.',
    unavailable: 'The external database could not be reached this time; only on-site articles are shown. Try again later.',
    not_queried: 'The external database was not queried (only tags that appear in public articles are queried, or no external source is configured).',
    needs_review: 'The external database has candidate topics, but an editor has not confirmed one yet, so no external works are shown.',
  },
}

export const binding: LocalizedSection<'binding'> = {
  zh: {
    curated: '编辑确认：对应主题「{topic}」',
    machine_exact: '自动匹配（名称相同）：「{topic}」',
    machine_first_hit: '自动匹配（未经人工确认）：「{topic}」',
    rejected: '编辑确认：这个标签没有对应的外部主题',
    none: '没有对应的外部主题',
  },
  en: {
    curated: 'Confirmed by an editor: topic "{topic}"',
    machine_exact: 'Matched automatically (same name): "{topic}"',
    machine_first_hit: 'Matched automatically (not reviewed): "{topic}"',
    rejected: 'Confirmed by an editor: this tag has no external topic',
    none: 'No external topic',
  },
}
