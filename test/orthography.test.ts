/**
 * 特征测试（只钉现状，不带场景标记）：正字法折叠 `src/orthography.ts` 的直接测试——
 * 标签键归一（`normalizeTag`）与词表匹配共用的那一步。以前只经过那两处间接测到。
 */
import { foldOrthography, nfkc } from '../src/orthography'
import { normalizeTag } from '../src/tags'

describe('特征：foldOrthography', () => {
  it('各步按这个先后：NFKC → 换行类空白变空格 → 去不可见字符 → 去首尾空白 → 去开头的 # → 小写 → 分隔符折成一个空格', () => {
    expect(foldOrthography('ＡＤＨＤ')).toBe('adhd') // 全角
    expect(foldOrthography('ﬁne')).toBe('fine') // 连字
    expect(foldOrthography('sleep\thygiene\nnow\r\nok')).toBe('sleep hygiene now ok')
    expect(foldOrthography('sleep\u0085hygiene')).toBe('sleep hygiene') // NEL 是空白
    expect(foldOrthography('sl\u00adeep\u200b\u200d\ufeff')).toBe('sleep') // 软连字符、零宽、BOM
    expect(foldOrthography('a\u0000b\u0007c\u009fd')).toBe('abcd') // 其余控制字符直接删，不留空格
    expect(foldOrthography('a\u202eb\u2066c')).toBe('abc') // 方向控制符
    expect(foldOrthography('  ##Sleep  ')).toBe('sleep')
    expect(foldOrthography('Sleep_Hygiene--Now')).toBe('sleep hygiene now')
    expect(foldOrthography('a\u2010b\u2013c\u2014d\u2212e\ufe58f\ufe63g')).toBe('a b c d e f g') // 各种连字符、破折号、减号
    expect(foldOrthography('a - _ \u2014 b')).toBe('a b')
  })

  it('先后看得出来的几处：# 只去开头的（去完首尾空白以后的开头）；分隔符在两头的最后去掉', () => {
    expect(foldOrthography('#a#b')).toBe('a#b')
    expect(foldOrthography(' # a')).toBe('a')
    expect(foldOrthography('-#a')).toBe('#a') // 开头是连字符，# 不在开头，留着
    expect(foldOrthography('#-a-')).toBe('a')
    expect(foldOrthography('\u200b#a')).toBe('a') // 不可见字符先删，# 才到了开头
    expect(foldOrthography('＃a')).toBe('a') // 全角 # 先被 NFKC 变成 #
  })

  it('不限长度、不判空；标点不动；折一次与折两次可以不同（去 # 只做一遍）', () => {
    expect(foldOrthography('')).toBe('')
    expect(foldOrthography(' \t_- ')).toBe('')
    expect(foldOrthography(' \t_-# ')).toBe('#') // # 前面有分隔符，不算开头
    expect(foldOrthography('x'.repeat(5000))).toHaveLength(5000)
    expect(foldOrthography('C++ / R&D (v2.0)')).toBe('c++ / r&d (v2.0)')
    expect(foldOrthography('# #a')).toBe('#a')
    expect(foldOrthography(foldOrthography('# #a'))).toBe('a')
  })

  it('标签键就是它加上长度上限：1 到 100 个字符才是键', () => {
    for (const raw of ['ＡＤＨＤ', 'Sleep_Hygiene', '  ##Sleep  ', 'sl\u00adeep']) expect(normalizeTag(raw)).toBe(foldOrthography(raw))
    expect(normalizeTag('x'.repeat(100))).toBe('x'.repeat(100))
    expect(normalizeTag('x'.repeat(101))).toBeNull()
    expect(normalizeTag(' _ ')).toBeNull()
  })
})

describe('特征：nfkc', () => {
  it('有 normalize 就用；没有或抛了就原样返回（关掉 Intl 的运行环境）', () => {
    expect(nfkc('ＡＢ①')).toBe('AB1')
    const original = String.prototype.normalize
    try {
      ;(String.prototype as { normalize?: unknown }).normalize = undefined
      expect(nfkc('ＡＢ')).toBe('ＡＢ')
      expect(foldOrthography('ＡＢ c')).toBe('ａｂ c') // 少折叠全角，其余照做
      String.prototype.normalize = () => { throw new RangeError('no ICU') }
      expect(nfkc('ＡＢ')).toBe('ＡＢ')
    } finally {
      String.prototype.normalize = original
    }
    expect(nfkc('ＡＢ')).toBe('AB')
  })
})
