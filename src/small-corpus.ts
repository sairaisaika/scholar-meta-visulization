/**
 * 「记录太少」这一条图注限定：少于多少条算太少、该不该印，只在这里判。站内计数、共现图与研究图谱的视图都调它。
 * 不管别的限定，也不管比例能不能印（那是 `stats.ts` 的 `shareReliability`）。门槛的名字 `SMALL_CORPUS` 仍由 `onsite.ts` 转出，本文件不直接进入口。
 */
import type { EvidenceCaveat } from './types'
import { MIN_N_FOR_SHARE } from './stats'

/** 站内记录少于这个数时，所有站内图都印 `small_corpus`（与比例门槛同一个数）。 */
export const SMALL_CORPUS = MIN_N_FOR_SHARE

/** 记录数少于门槛 ⇒ 回这一条限定；否则回空表。0 条也算少——图上一条记录都没有时要不要印，由调用方定。 */
export const smallCorpusCaveat = (n: number): EvidenceCaveat[] => (n < SMALL_CORPUS ? ['small_corpus'] : [])
