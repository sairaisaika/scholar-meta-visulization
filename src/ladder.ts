/**
 * 证据视图阶梯——**「手上有什么数据，决定能诚实画什么图」的唯一判据**。
 * ─────────────────────────────────────────────────────────────────────────────
 * 这是整个研究图谱的脊梁，也是它与「再写一个图表组件」的区别：视图不是 UI 选项，是数据能力的函数。
 * 加一种新图 = 往 `EVIDENCE_VIEWS` 加一行（声明它**要求**什么），不改任何判断分支。
 *
 * 阶梯出处（逐条对应，不是凭印象）：
 *   · forest ——「点估计 + 方差/CI」才配叫森林图（Cochrane Handbook v6.5 ch.10.10）；
 *   · estimates ——「只有点估计、没有方差」⇒ 中位数/IQR 点线图、**不画菱形**（ch.12.2.1.1）；
 *   · albatross ——「方向 + 精确 P + 总样本量」（ch.12.2.1.2；Harrison et al. 2017）。0.2.0 起真的要求精确 p（`effect.p_value`）；
 *   · direction ——「只有方向」⇒ harvest plot（Ogilvie 2008）/ effect direction plot（Thomson 2013）；
 *   · gap_map —— 什么定量都没有 ⇒ 只诚实回答「有没有研究、多少、什么设计」（Campbell EGM 指南）。
 *
 * ⚠️ **按「显著/不显著」投票计数不构成任何一级**。Cochrane 12.2.2.1 判定它无效：
 * 「underpowered studies that do not rule out clinically important effects are counted as not showing benefit」，
 * 且「as the number of studies increases, the power of conventional vote counting tends to zero」。
 * 所以站内 `self_reported_claim` 只能当**标注**（作者自报的结果类型），不能当统计合成——
 * 只有它时落 `gap_map` 级，降级原因是 `no_direction`。任何「显著/不显著」对比条都是这种投票计数，别当合成用。
 *
 * 纯函数、无 IO、无 React —— 服务端、浏览器、移动端都可以原样吃这一份。
 *
 * 【汇总菱形】`assessPooling` 只回答「能不能画」，`poolEvidence` 在能画时把数也算出来。数值判据与计算在 pooling.ts（不看来源，
 * 合成表也用它）；这里只多一道闸：图里有社区抄录的数字就不合，以合成表为准。
 * 能不能画的判据按 Cochrane 10.10.2 逐条：同一度量、同一结局方向（数值大＝好还是坏一致）、研究设计一致（ch.24：随机与非随机一般不合并）、
 * 每项都有方差、至少 5 项（10.10.4.3）。**判据里不出现任何文献计量字段**（测试钉着）。
 */

import type {
  EvidenceDowngradeReason,
  EvidenceLadderGap,
  EvidencePooling,
  EvidenceRecord,
  EvidenceViewDecision,
  EvidenceViewKind,
} from './types'
import { EVIDENCE_VIEW_LADDER } from './types'
import { assessNumbers, hasEffect, hasVariance, MIN_STUDIES_FOR_POOLING, poolNumbers } from './pooling'

export { MIN_STUDIES_FOR_POOLING }

/** 一级视图的声明：它要求每条记录具备什么、至少要几条才画。 */
export interface EvidenceViewSpec {
  kind: EvidenceViewKind
  /** 该记录能不能进这张图 */
  accepts: (r: EvidenceRecord) => boolean
  /** 少于这个数就别画（画出来的图比没有更误导） */
  minRecords: number
  /** 没到这一级时对外说的原因 */
  downgradeReason: EvidenceDowngradeReason
}

const hasDirection = (r: EvidenceRecord): boolean =>
  r.direction === 'favours' || r.direction === 'against' || r.direction === 'unclear'
const hasN = (r: EvidenceRecord): boolean => !!r.effect && r.effect.n != null && r.effect.n > 0
const hasExactP = (r: EvidenceRecord): boolean =>
  !!r.effect && typeof r.effect.p_value === 'number' && r.effect.p_value > 0 && r.effect.p_value <= 1

/**
 * 视图注册表——**加一种图就加一行**。顺序即阶梯顺序（强 → 弱），与契约里的
 * `EVIDENCE_VIEW_LADDER` 逐字同（有测试钉着两者不许漂）。
 */
export const EVIDENCE_VIEWS: readonly EvidenceViewSpec[] = [
  { kind: 'forest', accepts: hasVariance, minRecords: 1, downgradeReason: 'no_variance' },
  { kind: 'estimates', accepts: hasEffect, minRecords: 1, downgradeReason: 'no_effect_sizes' },
  // albatross 要「方向 + 精确 P + 总样本量」（Harrison 2017：用 p 与 N 反推效应量的量级）。
  // 站内文章申报了精确 p（`effect.p_value`）与样本量时自动生效；外部源恒不带，永远选不中。
  { kind: 'albatross', accepts: (r) => hasDirection(r) && hasN(r) && hasExactP(r), minRecords: 2, downgradeReason: 'no_p_or_n' },
  { kind: 'direction', accepts: hasDirection, minRecords: 1, downgradeReason: 'no_direction' },
  { kind: 'gap_map', accepts: () => true, minRecords: 0, downgradeReason: 'too_few' },
]

/**
 * 选出手上数据支持的**最高**一级视图，并说明为什么不是更高的那一级。
 * 「为什么不是更高」取的是**紧邻上一级**的降级原因——这是给读者看的，不是给日志看的。
 */
export function pickEvidenceView(records: readonly EvidenceRecord[]): EvidenceViewDecision {
  const total = records.length
  for (let i = 0; i < EVIDENCE_VIEWS.length; i++) {
    const spec = EVIDENCE_VIEWS[i]
    const usable = records.filter(spec.accepts).length
    if (usable >= spec.minRecords && (spec.kind === 'gap_map' || usable > 0)) {
      return {
        kind: spec.kind,
        usable,
        total,
        downgrade_reason: i === 0 ? null : EVIDENCE_VIEWS[i - 1].downgradeReason,
      }
    }
  }
  // 兜底不可达（gap_map 恒接受），但不写 throw：读图不该因为判据兜底而整页崩
  return { kind: 'gap_map', usable: 0, total, downgrade_reason: 'too_few' }
}

/**
 * 能不能画汇总菱形。默认**不能**——这是刻意的：
 * Cochrane 10.10.2 要求同一效应量、同一对比、同一结局方向才允许汇总；10.10.4.3 建议预测区间需研究数 ≥5。
 * 我们手上是「作者自愿申报 + 外部元数据」，对比口径不受控，所以即便度量一致也只在**度量同一 ∧ 有方差 ∧ ≥5 条**时才放行。
 *
 * 图里有社区抄录的数字时一律不放行（`community_numbers`）：这里不知道它们是不是同一结局、是否审核过、是否互相独立，
 * 能不能合以合成表（`buildSynthesisTable`）为准。也不剔掉那几条再算——少了几条要让人看见。
 * 只替换原本的「可以」与「项数不够」；尺子不同、方向不明这些照旧先报。
 */
export function assessPooling(records: readonly EvidenceRecord[]): EvidencePooling {
  return withCommunityGate(records, assessNumbers(records))
}

/** 能汇总时连数一起算（`EvidencePooling.estimate`），有偏倚风险高的研究时再附敏感性分析；判据与 `assessPooling` 相同。 */
export function poolEvidence(records: readonly EvidenceRecord[]): EvidencePooling {
  return withCommunityGate(records, poolNumbers(records))
}

function withCommunityGate(records: readonly EvidenceRecord[], decision: EvidencePooling): EvidencePooling {
  if (decision.reason !== 'ok' && decision.reason !== 'too_few_studies') return decision
  if (!records.some((r) => r.source === 'community' && hasEffect(r))) return decision
  return { allowed: false, reason: 'community_numbers', studies: decision.studies, ...('estimate' in decision ? { estimate: null } : {}) }
}

/** 视图阶梯与契约常量同源自查（给测试用，也给未来加视图的人一个即时反馈）。 */
export function viewLadderMatchesContract(): boolean {
  return EVIDENCE_VIEWS.map((v) => v.kind).join(',') === EVIDENCE_VIEW_LADDER.join(',')
}

// ── 到下一级还差什么（0.6.0）────────────────────────────────────────────────────────
// 给标注者看的钩子：不改判据，只把 `EVIDENCE_VIEWS` 各级「要求什么」反过来数——「再有几条带哪个字段的记录就能到上一级」。

type LadderField = EvidenceLadderGap['missing'][number]['field']

/** 各级要求的字段，按提示里说的先后排；一条记录缺哪几个就记哪几个（不只记第一个） */
const REQUIRED_FIELDS: Record<Exclude<EvidenceViewKind, 'gap_map'>, ReadonlyArray<readonly [LadderField, (r: EvidenceRecord) => boolean]>> = {
  direction: [['direction', hasDirection]],
  albatross: [['direction', hasDirection], ['n', hasN], ['p_value', hasExactP]],
  estimates: [['value', hasEffect]],
  forest: [['value', hasEffect], ['ci', hasVariance]],
}

/**
 * 当前这批记录能画到哪一级、加上一条草稿能到哪一级、到再上一级还差什么；汇总那一句另算
 * （数值这边的判定与到 5 项还差几项，不看来源——分面闸、独立性、审核不在这里，页面要另外说）。
 *
 * `missing` 怎么读：上一级还差 need 条够格的记录，算法挑**缺得最少的那几条现有记录**去补（不够的算新加的空白记录），
 * 再按上一级要求的字段逐个数这几条里有几条缺它。所以每一项的 `count` 是「这几条里要补这一样的有几条」，
 * 几项说的是同一批记录——几样要落在同一条上，各项的条数不能相加，也不是随便哪条记录补上就行
 * （例：一条三样齐全、一条只有人数和 p ⇒ `[{ direction, 1 }]`，方向要补在后一条上，另加一条只有方向的到不了）。
 * 这样补是最少的补法。形状里没有写是哪几条记录；给人看的句子（`presentLadderGap`）把这一点写明。
 */
export function describeLadderGap(records: readonly EvidenceRecord[], draft?: EvidenceRecord | null): EvidenceLadderGap {
  const current = pickEvidenceView(records).kind
  const withDraft = draft ? [...records, draft] : records
  const reached = draft ? pickEvidenceView(withDraft).kind : null
  const from = reached ?? current
  const i = EVIDENCE_VIEW_LADDER.indexOf(from)
  const next = i > 0 ? EVIDENCE_VIEW_LADDER[i - 1] : null
  const missing: EvidenceLadderGap['missing'] = []
  if (next) {
    const spec = EVIDENCE_VIEWS.find((v) => v.kind === next)!
    const usable = withDraft.filter(spec.accepts).length
    const need = Math.max(spec.minRecords, 1) - usable
    if (need > 0) {
      // 还差 need 条够格的记录：先用离这一级最近的现有记录（缺的字段最少的），不够的算新加的记录（要求的字段都缺）。
      // 逐个字段数这 need 条里有几条缺它——照着补齐就到，要求的字段一个不漏。
      const required = REQUIRED_FIELDS[next as Exclude<EvidenceViewKind, 'gap_map'>]
      const lacking = withDraft
        .map((r) => required.filter(([, has]) => !has(r)).map(([f]) => f))
        .filter((fields) => fields.length > 0)
        .sort((a, b) => a.length - b.length)
        .slice(0, need)
      while (lacking.length < need) lacking.push(required.map(([f]) => f))
      for (const [field] of required) {
        const count = lacking.filter((fields) => fields.includes(field)).length
        if (count > 0) missing.push({ field, count })
      }
    }
  }
  const pooling = withDraft.some(hasEffect) ? assessNumbers(withDraft) : null // 不看来源：下一步还要确认什么，由提示的文案说
  return {
    current,
    with_draft: reached,
    next,
    missing,
    pooling: pooling ? { allowed: pooling.allowed, reason: pooling.reason, studies: pooling.studies, need: Math.max(0, MIN_STUDIES_FOR_POOLING - pooling.studies) } : null,
  }
}
