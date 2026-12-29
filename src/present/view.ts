/**
 * 图种菜单、视图阶梯与「到下一级还差什么」：能画到哪一级、为什么不是更高一级、汇总的那一句。
 */
import type {
  EvidenceChartAvailability, EvidenceChartBlocker, EvidenceChartKind, EvidencePooling, EvidenceViewDecision, EvidenceViewKind,
  EvidenceLadderGap,
} from '../types'
import { effectDecimals } from '../effect-traits'
import { formatMessage } from '../messages'
import type { PresentOptions, Ctx } from './context'
import { context, labelOf, poolingText } from './context'

export interface ChartMenuItem {
  kind: EvidenceChartKind
  label: string
  available: boolean
  blocker: EvidenceChartBlocker | null
  /** 画不了时的一句说明（菜单里灰着显示） */
  reason: string | null
}

/** 图种可用性 → 菜单项（画不了的不藏，灰着并写明差什么）。 */
export function presentChartMenu(availability: readonly EvidenceChartAvailability[], opts: PresentOptions = {}): ChartMenuItem[] {
  const c = context(opts)
  return availability.map((a) => ({
    kind: a.kind, label: c.m.chart[a.kind], available: a.available, blocker: a.blocker, reason: a.blocker ? c.m.blocker[a.blocker] : null,
  }))
}

// ── 视图阶梯 ─────────────────────────────────────────────────────────────────

export interface ViewSummary {
  kind: EvidenceViewKind
  title: string
  usable_text: string
  /** 为什么不是更高一级；已是最高级为 null */
  why_not_higher: string | null
  pooling_allowed: boolean
  pooling_text: string | null
  /** 汇总估计的一句话（有汇总时） */
  estimate_text: string | null
  /** 去掉偏倚风险高的研究之后的那一句（敏感性分析；主分析能汇总、且有高风险研究时才有） */
  sensitivity_text: string | null
}

function pooledText(c: Ctx, e: NonNullable<EvidencePooling['estimate']>): string {
  const d = effectDecimals(e.metric, e.ci_low, e.ci_high)
  const f = (x: number) => c.fixed(x, d)
  return formatMessage(c.m.text.pooled, {
    metric: labelOf(c.m.metric, e.metric), k: c.int(e.k), estimate: f(e.estimate), ci_low: f(e.ci_low), ci_high: f(e.ci_high),
    pi_low: f(e.pi_low), pi_high: f(e.pi_high), i2: c.pct(e.i2),
  })
}

/** 敏感性分析那一句：去掉了几项、剩几项、结果（能汇总给数，与主分析同一个小数位；不能汇总给理由）。 */
function sensitivityText(c: Ctx, pooling: EvidencePooling): string | null {
  const s = pooling.allowed ? pooling.sensitivity ?? null : null
  if (!s || s.excluded <= 0) return null
  const main = pooling.estimate ?? null
  let result = poolingText(c, s.reason)
  if (s.allowed && s.estimate) {
    const d = main ? effectDecimals(main.metric, main.ci_low, main.ci_high) : effectDecimals(s.estimate.metric, s.estimate.ci_low, s.estimate.ci_high)
    result = formatMessage(c.m.text.pooled_short, { estimate: c.fixed(s.estimate.estimate, d), ci_low: c.fixed(s.estimate.ci_low, d), ci_high: c.fixed(s.estimate.ci_high, d) })
  }
  return formatMessage(c.m.text.sensitivity, { excluded: c.int(s.excluded), k: c.int(Math.max(0, pooling.studies - s.excluded)), result })
}

export function presentView(decision: EvidenceViewDecision, pooling?: EvidencePooling | null, opts: PresentOptions = {}): ViewSummary {
  const c = context(opts)
  const e = pooling?.estimate ?? null
  return {
    kind: decision.kind,
    title: c.m.view[decision.kind],
    usable_text: formatMessage(c.m.text.usable, { usable: c.int(decision.usable), total: c.int(decision.total) }),
    why_not_higher: decision.downgrade_reason ? c.m.downgrade[decision.downgrade_reason] : null,
    pooling_allowed: !!pooling?.allowed,
    pooling_text: pooling ? poolingText(c, pooling.reason) : null,
    estimate_text: e ? pooledText(c, e) : null,
    sensitivity_text: pooling ? sensitivityText(c, pooling) : null,
  }
}

export interface LadderGapView {
  current_text: string
  with_draft_text: string | null
  /** 「再往上一级是…：还差 n 条带方向的记录」；已是最高级时是那一句 */
  next_text: string
  pooling_text: string | null
}

/** 图种的短名：词典里图种名字冒号前的半段。 */
export const viewShortName = (c: Ctx, kind: keyof Ctx['m']['view']) => c.m.view[kind].split(/[：:]/)[0]!

/** 「到下一级还差什么」的人话（给标注页的预览）。 */
export function presentLadderGap(gap: EvidenceLadderGap, current: { usable: number; total: number } | null, opts: PresentOptions = {}): LadderGapView {
  const c = context(opts)
  const next = gap.next
    ? `${formatMessage(c.m.text.ladder_next, { view: viewShortName(c, gap.next) })}${gap.missing.map((m) => formatMessage(c.m.text.ladder_missing, { count: c.int(m.count), field: c.m.ladderField[m.field] })).join(c.m.text.list_sep) || '—'}`
    : c.m.text.ladder_top
  const pooling = gap.pooling
    ? gap.pooling.allowed ? formatMessage(c.m.text.ladder_pooling_ok, { studies: c.int(gap.pooling.studies) })
      : gap.pooling.reason === 'too_few_studies' ? formatMessage(c.m.text.ladder_pooling_need, { need: c.int(gap.pooling.need), studies: c.int(gap.pooling.studies) })
      : formatMessage(c.m.text.ladder_pooling_blocked, { reason: poolingText(c, gap.pooling.reason) })
    : null
  return {
    current_text: formatMessage(c.m.text.ladder_current, { view: viewShortName(c, gap.current), usable: current ? c.int(current.usable) : '—', total: current ? c.int(current.total) : '—' }),
    with_draft_text: gap.with_draft ? formatMessage(c.m.text.ladder_with_draft, { view: viewShortName(c, gap.with_draft) }) : null,
    next_text: next,
    pooling_text: pooling,
  }
}
