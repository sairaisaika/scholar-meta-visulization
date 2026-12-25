/**
 * 研究框架的邻居：四组芯片、三圈列表与逐槽说明、地图、缺数字的队列。
 * 分组不合并任何数字，这一句永远显示。
 */
import type { EvidenceFrameNeighborhood, EvidenceFrameRing, EvidenceFrameSlot, EvidenceFrameTerm, EvidenceFrameValue } from '../types'
import { EVIDENCE_STUDY_DESIGNS, EVIDENCE_FRAME_RINGS } from '../types'
import { formatMessage, getMessages } from '../messages'
import type { PresentOptions, Ctx } from './context'
import { context } from './context'

export interface FrameChipView { label: string; source: EvidenceFrameValue['source']; source_text: string }
export interface FrameNeighborView {
  work_id: string
  title: string | null
  year: number | null
  primary_text: string
  /** 只列双方都知道的槽：「干预 / 暴露：一样（Methylphenidate）」 */
  slot_texts: string[]
  /** 不知道的槽（有一边没有）：「对照、结局」 */
  unknown_text: string | null
  shared_text: string | null
}
export interface FrameNeighborhoodView {
  /** 四组内容标签（研究对象、干预 / 暴露、对照、结局），每组的芯片注明来源 */
  groups: Array<{ slot: Exclude<EvidenceFrameSlot, 'design'>; title: string; chips: FrameChipView[] }>
  /** 没分进任何组的标签 */
  other: FrameChipView[]
  design_text: string
  counts_text: string
  rings: Array<{ ring: EvidenceFrameRing; label: string; help: string; items: FrameNeighborView[] }>
  truncated_text: string | null
  map: { title: string; empty_text: string | null; interventions: string[]; outcomes: string[]; cells: number[][] }
  queue_text: string
  caveat_texts: string[]
  /** 永远显示：分组不合并任何数字 */
  note_text: string
}

/** 研究框架的文案：宿主的词典没有这几节（自己实现整份词典、还没补）时回落到引擎自带的同语言文案 */
function frameMessages(c: Ctx) {
  const d = getMessages(c.locale)
  const pick = <T>(own: T | undefined, fallback: T | undefined): T => (own ?? fallback) as T
  return {
    slot: pick(c.m.frameSlot, d.frameSlot), ring: pick(c.m.frameRing, d.frameRing), match: pick(c.m.frameMatch, d.frameMatch),
    designMatch: pick(c.m.frameDesignMatch, d.frameDesignMatch), caveat: pick(c.m.frameCaveat, d.frameCaveat),
    t: (k: FrameTextKey): string => c.m.text[k] ?? d.text[k] ?? '',
  }
}
type FrameTextKey = 'frame_source_model' | 'frame_source_community' | 'frame_counts' | 'frame_truncated' | 'frame_slot_line' | 'frame_via'
  | 'frame_primary_yes' | 'frame_primary_no' | 'frame_primary_unknown' | 'frame_queue' | 'frame_queue_none' | 'frame_map_empty' | 'frame_map_title' | 'frame_not_pooled'

/** 研究框架的邻居 → 页面要的视图：四组芯片、三圈列表与逐槽说明、地图、缺数字的队列、提示。 */
export function presentFrameNeighborhood(nb: EvidenceFrameNeighborhood, opts: PresentOptions = {}): FrameNeighborhoodView {
  const c = context(opts)
  const f = frameMessages(c)
  const term = (t: EvidenceFrameTerm) => t.labels?.[c.locale] ?? t.label
  const chip = (v: EvidenceFrameValue): FrameChipView => ({ label: v.label, source: v.source, source_text: v.source === 'model' ? f.t('frame_source_model') : f.t('frame_source_community') })
  const primaryText = (p: boolean | null) => (p === true ? f.t('frame_primary_yes') : p === false ? f.t('frame_primary_no') : f.t('frame_primary_unknown'))
  const line = (slot: string, match: string) => formatMessage(f.t('frame_slot_line'), { slot, match })
  const design = nb.seed.design
    ? line(f.slot.design, c.m.studyDesign[design_(nb.seed.design.value)]) + formatMessage(f.t('frame_via'), { via: nb.seed.design.source === 'model' ? f.t('frame_source_model') : f.t('frame_source_community') })
    : line(f.slot.design, primaryText(nb.seed.primary))
  const rings = EVIDENCE_FRAME_RINGS.map((ring) => ({
    ring, label: f.ring[ring].label, help: f.ring[ring].help,
    items: nb.neighbors.filter((x) => x.ring === ring).map((x): FrameNeighborView => {
      const known = x.slots.filter((s) => s.match !== 'unknown')
      const unknown = x.slots.filter((s) => s.match === 'unknown').map((s) => f.slot[s.slot])
      return {
        work_id: x.work_id, title: x.title, year: x.year, primary_text: primaryText(x.primary),
        slot_texts: known.map((s) => line(f.slot[s.slot], s.slot === 'design' ? f.designMatch[s.match] : f.match[s.match])
          + (s.via.length > 0 ? formatMessage(f.t('frame_via'), { via: s.via.map(term).join(c.m.text.list_sep) }) : '')),
        unknown_text: unknown.length > 0 ? line(f.match.unknown, unknown.join(c.m.text.list_sep)) : null,
        shared_text: x.shared_tags.length > 0 ? x.shared_tags.join(c.m.text.list_sep) : null,
      }
    }),
  }))
  // 地图的行列按本页语言的名字排序（契约里按缺省名排），格子跟着换
  const order = (ts: readonly EvidenceFrameTerm[]) => ts.map((t, i) => [term(t), i] as const).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]))
  const rowOrder = order(nb.map.interventions)
  const colOrder = order(nb.map.outcomes)
  return {
    groups: (['subject', 'intervention', 'comparison', 'outcome'] as const).map((slot) => ({ slot, title: f.slot[slot], chips: nb.seed.slots[slot].map(chip) })),
    other: nb.seed.other.map(chip),
    design_text: design,
    counts_text: formatMessage(f.t('frame_counts'), { core: c.int(nb.counts.core), near: c.int(nb.counts.near), related: c.int(nb.counts.related) }),
    rings,
    truncated_text: nb.truncated > 0 ? formatMessage(f.t('frame_truncated'), { n: c.int(nb.truncated) }) : null,
    map: {
      title: f.t('frame_map_title'), empty_text: nb.map.interventions.length === 0 || nb.map.outcomes.length === 0 ? f.t('frame_map_empty') : null,
      interventions: rowOrder.map(([l]) => l), outcomes: colOrder.map(([l]) => l),
      cells: rowOrder.map(([, i]) => colOrder.map(([, j]) => nb.map.cells[i]?.[j] ?? 0)),
    },
    queue_text: nb.queue.length > 0 ? formatMessage(f.t('frame_queue'), { n: c.int(nb.queue.length) }) : f.t('frame_queue_none'),
    caveat_texts: nb.caveats.map((k) => f.caveat[k]),
    note_text: f.t('frame_not_pooled'),
  }
}

const design_ = (v: string): (typeof EVIDENCE_STUDY_DESIGNS)[number] => ((EVIDENCE_STUDY_DESIGNS as readonly string[]).includes(v) ? v as (typeof EVIDENCE_STUDY_DESIGNS)[number] : 'other')
