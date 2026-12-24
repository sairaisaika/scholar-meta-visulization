/**
 * 词典整串：中英两本词典的键、键序与每一句话钉在快照里。
 * 拆词典文件之前先有这一条——拆的过程中哪一句丢了、换了位置、改了字，这里会红。
 * 改文字是行为变化：确认是有意的再 `pnpm jest -u test/messages-order.test.ts`，并在 CHANGELOG 写明改了哪一句。
 */
import { EVIDENCE_MESSAGES } from '../src/messages'

// @spec SMV-READABILITY-002
describe('词典整串', () => {
  it('只有中英两本，顺序是先中后英', () => {
    expect(Object.keys(EVIDENCE_MESSAGES)).toEqual(['zh', 'en'])
  })
  it.each(['zh', 'en'] as const)('%s 的键、键序与文字', (locale) => {
    // 缩进一格只为差异好读；键序由 JSON.stringify 按对象自己的顺序印出来，所以换了位置也会红
    expect(JSON.stringify(EVIDENCE_MESSAGES[locale], null, 1)).toMatchSnapshot()
  })
  it('词典里只有字符串，没有印不出来的东西', () => {
    const odd: string[] = []
    const walk = (v: unknown, path: string) => {
      if (typeof v === 'string') return
      if (v !== null && typeof v === 'object' && !Array.isArray(v)) { for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`); return }
      odd.push(`${path}: ${typeof v}`)
    }
    walk(EVIDENCE_MESSAGES, 'messages')
    expect(odd).toEqual([])
  })
})
