/**
 * 内置的中英两本词典：把 sections/ 与 text/ 里的各片按固定的次序拼成整本，并按语言标签挑一本。
 * 节与模板句的先后次序只在这里定（宿主可能照着键序排版，挪动时用 `scripts/compare-surface.mjs` 与上一个提交比）；文案本身不在这里。
 */
import type { EvidenceLocale, EvidenceMessageCatalog } from './catalog'
import { view, downgrade, pooling } from './sections/ladder'
import { chart, blocker } from './sections/charts'
import { caveat } from './sections/caveats'
import { external, binding } from './sections/binding'
import { dimension, denominator, reliability, scale, bucket, venueType, publicationTypeMeaning } from './sections/dimensions'
import { intake } from './sections/intake'
import { studyDesign, claim, direction, metric, studyDesignMeaning } from './sections/study'
import { setting, settingGroup, settingIssue, settingApply, settingUnit, pluginSecret } from './sections/settings'
import { trustTier, workTagState, requestStatus, ledgerRefusal, contributionIssue } from './sections/ledger'
import { rob, certainty } from './sections/appraisal'
import { citation } from './sections/citation'
import { communityState, verification, facet, annotationKind, communityIssue, exportIssue, ladderField } from './sections/community'
import { frameSlot, frameRing, frameMatch, frameDesignMatch, frameCaveat } from './sections/frames'
import { captionText, reviewGateText } from './text/caption'
import { bindingText } from './text/binding'
import { ledgerText } from './text/ledger'
import { appraisalText } from './text/appraisal'
import { separatorText } from './text/common'
import { worksText } from './text/works'
import { citationText } from './text/citation'
import { communityText, resultFrameText } from './text/community'
import { ladderCurrentText, ladderGapText } from './text/ladder'
import { frameText } from './text/frames'
import { qualityText } from './text/quality'

/** 拼一本：节按下面的次序，模板句按片的次序（片内的次序在各片自己的文件里）。 */
function assemble(locale: EvidenceLocale): EvidenceMessageCatalog {
  return {
    view: view[locale],
    downgrade: downgrade[locale],
    pooling: pooling[locale],
    chart: chart[locale],
    blocker: blocker[locale],
    caveat: caveat[locale],
    external: external[locale],
    binding: binding[locale],
    dimension: dimension[locale],
    denominator: denominator[locale],
    reliability: reliability[locale],
    intake: intake[locale],
    studyDesign: studyDesign[locale],
    claim: claim[locale],
    direction: direction[locale],
    metric: metric[locale],
    scale: scale[locale],
    bucket: bucket[locale],
    setting: setting[locale],
    settingGroup: settingGroup[locale],
    settingIssue: settingIssue[locale],
    settingApply: settingApply[locale],
    settingUnit: settingUnit[locale],
    trustTier: trustTier[locale],
    workTagState: workTagState[locale],
    requestStatus: requestStatus[locale],
    ledgerRefusal: ledgerRefusal[locale],
    contributionIssue: contributionIssue[locale],
    pluginSecret: pluginSecret[locale],
    rob: rob[locale],
    certainty: certainty[locale],
    venueType: venueType[locale],
    citation: citation[locale],
    studyDesignMeaning: studyDesignMeaning[locale],
    publicationTypeMeaning: publicationTypeMeaning[locale],
    communityState: communityState[locale],
    verification: verification[locale],
    facet: facet[locale],
    annotationKind: annotationKind[locale],
    communityIssue: communityIssue[locale],
    exportIssue: exportIssue[locale],
    ladderField: ladderField[locale],
    frameSlot: frameSlot[locale],
    frameRing: frameRing[locale],
    frameMatch: frameMatch[locale],
    frameDesignMatch: frameDesignMatch[locale],
    frameCaveat: frameCaveat[locale],
    text: {
      ...captionText[locale],
      ...bindingText[locale],
      ...ledgerText[locale],
      ...appraisalText[locale],
      ...separatorText[locale],
      ...worksText[locale],
      ...reviewGateText[locale],
      ...citationText[locale],
      ...communityText[locale],
      ...ladderCurrentText[locale],
      ...frameText[locale],
      ...ladderGapText[locale],
      ...resultFrameText[locale],
      ...qualityText[locale],
    },
  }
}

// 两次调用都标成「没有副作用」：产物是单文件，不标的话打包器不敢摇掉，接入方只引一个与词典无关的函数也会带上整本中英词典
// （`scripts/check-dist.mjs` 钉着这一条）。
const zh = /* @__PURE__ */ assemble('zh')
const en = /* @__PURE__ */ assemble('en')

export const EVIDENCE_MESSAGES: Record<EvidenceLocale, EvidenceMessageCatalog> = { zh, en }

/** 按 BCP 47 标签挑内置词典：`zh*` → 中文，其余 → 英文。 */
export function getMessages(locale?: string): EvidenceMessageCatalog {
  return typeof locale === 'string' && locale.toLowerCase().startsWith('zh') ? zh : en
}
