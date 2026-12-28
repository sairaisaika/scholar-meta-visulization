/**
 * 社区模块几个文件共用的小件（内部模块，不从任何入口导出）：非空字符串与普通对象的判断、层级与核验档的先后、是不是真人、哪些裁决状态算「成立」。
 * 不管裁决、验形、端口、拉取与存储——那些各在自己的 community-*.ts 里；本文件不引它们任何一个，免得绕成环。
 */
import type { EvidenceAnnotation, EvidenceCommunityState, EvidenceTrustTier, EvidenceVerification } from './types'
import { EVIDENCE_TRUST_TIERS } from './types'

export const VERIFICATION_RANK: Record<EvidenceVerification, number> = { single: 0, double: 1, editor: 2 }
export const COUNTED: readonly EvidenceCommunityState[] = ['accepted', 'confirmed']
export const text = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0
export const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
/** 层级的名次：越高越小；认不得的排最后 */
export const tierRank = (t: EvidenceTrustTier) => { const i = EVIDENCE_TRUST_TIERS.indexOf(t); return i < 0 ? EVIDENCE_TRUST_TIERS.length : i }
export const isPerson = (a: EvidenceAnnotation) => a.by.kind === 'person'
