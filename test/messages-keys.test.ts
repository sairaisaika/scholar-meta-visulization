/**
 * 中英两本词典的键集合相同：哪一本多一个键、少一个键，读者就有一种语言看不到那句话（或看到代码原文）。
 * 大多数节的键由类型检查守着；这里连类型写成 `Record<string, string>` 的那几节与可选的模板句也查。
 * 文字与键序不钉：改一句文案不用重录快照。拆词典文件时要确认一个字没变，用 `node scripts/compare-surface.mjs <提交>`。
 */
import { EVIDENCE_MESSAGES } from '../src/messages'

/** 一本词典的全部键，写成「节.键」；空节写成「节」，不是文字也不是对象的写成「节.键（类型）」 */
const keysOf = (v: unknown, path = ''): string[] => {
  if (typeof v === 'string') return [path]
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return [`${path}（${Array.isArray(v) ? 'array' : typeof v}）`]
  const entries = Object.entries(v)
  return entries.length === 0 ? [path] : entries.flatMap(([k, x]) => keysOf(x, path ? `${path}.${k}` : k))
}
/** 两本里只有一本有的键 */
const difference = (messages: Record<'zh' | 'en', unknown>) => {
  const [zh, en] = [new Set(keysOf(messages.zh)), new Set(keysOf(messages.en))]
  return { onlyZh: [...zh].filter((k) => !en.has(k)), onlyEn: [...en].filter((k) => !zh.has(k)) }
}

describe('词典的键', () => {
  it('只有中英两本；每本都有几百句，而且全是文字', () => {
    expect(Object.keys(EVIDENCE_MESSAGES).sort()).toEqual(['en', 'zh'])
    expect(keysOf(EVIDENCE_MESSAGES.zh).length).toBeGreaterThan(500)
    expect([...keysOf(EVIDENCE_MESSAGES.zh), ...keysOf(EVIDENCE_MESSAGES.en)].filter((k) => k.endsWith('）'))).toEqual([])
  })

  // @spec SMV-READABILITY-002
  it('两种语言的键集合相同', () => {
    expect(difference(EVIDENCE_MESSAGES)).toEqual({ onlyZh: [], onlyEn: [] })
  })

  // @spec SMV-READABILITY-002
  it.each<[string, Record<'zh' | 'en', unknown>, { onlyZh: string[]; onlyEn: string[] }]>([
    ['英文少一句', { zh: { a: { x: '甲', y: '乙' } }, en: { a: { x: 'A' } } }, { onlyZh: ['a.y'], onlyEn: [] }],
    ['中文少一整节', { zh: {}, en: { b: { x: 'A' } } }, { onlyZh: [''], onlyEn: ['b.x'] }],
    ['键名写岔了', { zh: { a: { colour: '色' } }, en: { a: { color: 'C' } } }, { onlyZh: ['a.colour'], onlyEn: ['a.color'] }],
  ])('%s：点出是哪一个键、只在哪一本里', (_name, messages, expected) => {
    expect(difference(messages)).toEqual(expected)
  })

  // @spec SMV-READABILITY-002
  it('文字改了、键换了先后都不算', () => {
    expect(difference({ zh: { a: '甲', b: '乙' }, en: { b: 'B', a: 'A' } })).toEqual({ onlyZh: [], onlyEn: [] })
  })
})
