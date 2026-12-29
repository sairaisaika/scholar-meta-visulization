/**
 * 视图的共用底座：语言与词典（`Ctx`）、数字与日期怎么写、图注限定与出处脚注怎么变成一句话。
 * 每个界面的文件都引这里，这里不回头引它们；`Intl` 对象的缓存只此一处。
 */
import type { EvidenceCaveat, EvidencePoolingReason, EvidenceProvenance } from '../types'
import type { EvidenceMessageCatalog } from '../messages'
import { formatMessage, getMessages } from '../messages'

export interface PresentOptions {
  /** BCP 47 语言标签：决定数字格式、国家 / 语言名（Intl.DisplayNames）与内置词典（zh* → 中文，其余英文） */
  locale?: string
  /** 宿主自己的词典（覆盖内置词典） */
  messages?: EvidenceMessageCatalog
}

export interface Ctx {
  locale: string
  m: EvidenceMessageCatalog
  int: (n: number) => string
  pct: (x: number) => string
  num: (x: number) => string
  /** 固定小数位（一句话里的几个数位数一致） */
  fixed: (x: number, decimals: number) => string
}

// Intl 对象构造很贵：按语言与选项缓存（语言来自宿主代码，个数有限；超过上限整个清掉，防止被塞爆）
const INTL_CACHE_MAX = 64
const numberFormats = new Map<string, Intl.NumberFormat>()
/** 没有 Intl 的运行环境（关掉 Intl 的 Hermes 等）用的最小格式化：整数、一位小数的百分比、三位有效数字、固定小数位。 */
const plainFormat = (o: Intl.NumberFormatOptions) => ({
  format: (n: number) => (o.style === 'percent' ? `${(n * 100).toFixed(1).replace(/\.0$/, '')}%`
    : o.maximumSignificantDigits ? String(Number(n.toPrecision(o.maximumSignificantDigits)))
      : o.minimumFractionDigits !== undefined ? n.toFixed(o.minimumFractionDigits) : String(Math.round(n))),
}) as Intl.NumberFormat
const numberFormat = (locale: string, o: Intl.NumberFormatOptions): Intl.NumberFormat => {
  const k = `${locale}|${JSON.stringify(o)}`
  let f = numberFormats.get(k)
  if (!f) {
    if (typeof Intl === 'undefined' || typeof Intl.NumberFormat !== 'function') f = plainFormat(o)
    else { try { f = new Intl.NumberFormat(locale, o) } catch { f = new Intl.NumberFormat('en', o) } }
    if (numberFormats.size >= INTL_CACHE_MAX) numberFormats.clear()
    numberFormats.set(k, f)
  }
  return f
}

/** 负号用真正的减号（U+2212），不用连字符：连字符在区间「a 至 -b」里容易读成破折号，屏幕阅读器也不读成「负」。 */
const minus = (s: string) => s.replace(/-/g, '\u2212')

export function context(o: PresentOptions = {}): Ctx {
  const locale = o.locale ?? 'en'
  const int = numberFormat(locale, { maximumFractionDigits: 0 })
  const pct = numberFormat(locale, { style: 'percent', maximumFractionDigits: 1 })
  const num = numberFormat(locale, { maximumSignificantDigits: 3 })
  return {
    locale, m: o.messages ?? getMessages(locale), int: (n) => int.format(n), pct: (x) => minus(pct.format(x)), num: (x) => minus(num.format(x)),
    fixed: (x, d) => minus(numberFormat(locale, { minimumFractionDigits: d, maximumFractionDigits: d }).format(x)),
  }
}

export const isoDate = (s: string) => (/^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : s)

const displayNames = new Map<string, Intl.DisplayNames | null>()
export function displayName(locale: string, type: 'region' | 'language', code: string): string | null {
  const k = `${locale}|${type}`
  let dn = displayNames.get(k)
  if (dn === undefined) {
    try { dn = new Intl.DisplayNames([locale], { type, fallback: 'none' }) } catch { dn = null }
    if (displayNames.size >= INTL_CACHE_MAX) displayNames.clear()
    displayNames.set(k, dn)
  }
  if (!dn) return null
  try { return dn.of(code) ?? null } catch { return null }
}

/** 不能合起来算的理由。宿主自带的词典没有这一条（引擎后来加的）⇒ 用引擎自带的同语言说法；都没有 ⇒ 印代码，不印空白。 */
export function poolingText(c: Ctx, reason: EvidencePoolingReason): string {
  const own: unknown = c.m.pooling[reason]
  return typeof own === 'string' ? own : labelOf(getMessages(c.locale).pooling, reason)
}

export interface CaveatView { key: EvidenceCaveat; text: string }
export const caveatViews = (keys: readonly EvidenceCaveat[], c: Ctx): CaveatView[] =>
  [...new Set(keys)].map((key) => ({ key, text: c.m.caveat[key] }))

/** 一条出处脚注。 */
export function formatProvenance(p: EvidenceProvenance, opts: PresentOptions = {}): string {
  const c = context(opts)
  return formatMessage(c.m.text.footnote, { source: p.source_label, license: p.license, date: isoDate(p.retrieved_at) })
}

/**
 * 词典里查一个代码的说法；不认识的（新版平台的代码、宿主自己拼的值）印代码原文，不印空白。
 * 只认词典自己的键：`constructor` 这类对象自带的名字也算不认识。
 */
export const labelOf = (dict: Readonly<Record<string, string>>, code: string): string =>
  (Object.prototype.hasOwnProperty.call(dict, code) ? dict[code]! : String(code))

export const joinList = (items: readonly string[], c: Ctx) => items.join(c.locale.startsWith('zh') ? '、' : ', ')
