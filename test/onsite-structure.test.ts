/**
 * 站内入库拆开之后在结构上的承诺：
 *   ① 每个字段一个检查函数，先后写在一张顺序表里：写了没放进表的、互相调用的，失败；
 *   ② 多收一个字段只用往里加，别的字段的检查函数不动——真的在内存里加一个字段、跑起来看；
 *   ③ `src/onsite.ts` 只做逐名转出，输入形状、验形、计数各在自己的文件里，验形与计数互不引用。
 */
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import ts from 'typescript'
import { intakeArticle } from '../src/onsite'
import { FIELD_CHECKS } from '../src/onsite-intake'

const src = join(resolve(__dirname, '..'), 'src')
const sourceOf = (file: string) => readFileSync(join(src, file), 'utf8')
const parse = (file: string, text = sourceOf(file)) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)

/** 顶层常量：名字 → 声明 */
const constants = (sf: ts.SourceFile) => new Map(sf.statements.filter(ts.isVariableStatement)
  .flatMap((s) => [...s.declarationList.declarations]).map((d) => [d.name.getText(sf), d] as const))
/** 写成字段检查的函数（标了 `FieldCheck` 类型的顶层常量），按文件里的先后 */
const declaredChecks = (sf: ts.SourceFile) => [...constants(sf)].filter(([, d]) => d.type?.getText(sf) === 'FieldCheck').map(([name]) => name)
/** 顺序表里的名字，按表里的先后 */
const tableRows = (sf: ts.SourceFile): string[] => {
  const table = constants(sf).get('FIELD_CHECKS')?.initializer
  if (!table || !ts.isArrayLiteralExpression(table)) throw new Error('FIELD_CHECKS 要直接写成数组')
  return table.elements.map((e) => e.getText(sf))
}
const callsIn = (node: ts.Node): string[] => {
  const out: string[] = []
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) out.push(n.expression.text)
    ts.forEachChild(n, visit)
  }
  visit(node)
  return out
}

/** 假想要多收的字段：`language`，只认两个字母的代码。五处都是往里加，没有改掉一个字。 */
const withLanguage = (row: { after: string } | null): string => {
  let text = sourceOf('onsite-intake.ts')
  const insertAfter = (anchor: string, added: string) => {
    expect(text.split(anchor)).toHaveLength(2)
    text = text.replace(anchor, () => `${anchor}${added}`)
  }
  insertAfter('export interface IntakeDraft {\n', '  language: string | null\n')
  insertAfter('const emptyDraft = (): IntakeDraft => ({\n', '  language: null,\n')
  insertAfter("export type FieldCheck = (a: Record<string, unknown>, draft: IntakeDraft, opts: OnsiteIntakeOptions) => void\n", `
const checkLanguage: FieldCheck = (a, draft) => {
  if (typeof a.language === 'string' && /^[a-z]{2}$/.test(a.language)) draft.language = a.language
  else draft.issues.push({ code: 'unknown_language', field: 'language', action: 'field_cleared' } as never)
}
`)
  if (row) insertAfter(`\n  ${row.after},\n`, '  checkLanguage,\n')
  insertAfter('    tags: draft.tags,\n', '    language: draft.language,\n')
  return text
}
/** 把改过的验形文件编译成模块跑起来；它引的别的文件都用仓里原样的 */
const load = (text: string): { intakeArticle: typeof intakeArticle } => {
  const js = ts.transpileModule(text, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
  const mod = { exports: {} as { intakeArticle: typeof intakeArticle } }
  new Function('require', 'module', 'exports', js)((id: string) => require(join(src, id)), mod, mod.exports)
  return mod.exports
}

const OPTS = { retrieved_at: '2026-09-29T00:00:00.000Z', requireReview: true, maxYear: 2027 }
const GOOD = {
  id: 'a1', title: 'T', year: 2020, url: 'https://example.org/a', doi: '10.1000/abc', tags: ['adhd'], authors: ['A'], study_design: 'rct',
  publication_type: 'article', claim: 'significant', direction: 'favours', reviewed_at: '2026-01-01T00:00:00Z',
  effect: { metric: 'smd', value: -0.3, ci_low: -0.5, ci_high: -0.1, n: 100, p_value: 0.01, higher_is_better: false },
  risk_of_bias: { tool: 'rob2', overall: 'low', source: 'review team' }, references: [{ doi: '10.1000/r1', functions: ['confirms'] }],
}
const BAD = {
  id: 'a1', title: 'T', year: 'abc', url: 'javascript:alert(1)', doi: 'nope', tags: [42], study_design: 'nope', claim: 'nope', direction: 'nope',
  effect: { metric: 'smd', value: 'abc', n: -1 }, risk_of_bias: 'low', references: [{ doi: '10.1000/r1', functions: ['zzz'] }],
}

// @spec SMV-READABILITY-019
describe('宿主文章多收一个字段：只加，不改别的字段的检查函数', () => {
  it('每个检查函数都在顺序表里，恰好一行，表里没有别的；文件里的先后与表一致', () => {
    const sf = parse('onsite-intake.ts')
    expect(tableRows(sf).length).toBeGreaterThan(0)
    expect(declaredChecks(sf)).toEqual(tableRows(sf))
    expect(FIELD_CHECKS.map((f) => f.name)).toEqual(tableRows(sf))
  })

  it('写好了检查函数却没放进顺序表：上面那条查得出来', () => {
    const forgot = parse('onsite-intake.ts', withLanguage(null))
    expect(declaredChecks(forgot).filter((name) => !tableRows(forgot).includes(name))).toEqual(['checkLanguage'])
  })

  it('检查函数之间不互相调；主函数不点名调任何一个，只照表走', () => {
    const sf = parse('onsite-intake.ts')
    const checks = declaredChecks(sf)
    for (const name of checks) expect(callsIn(constants(sf).get(name)!).filter((called) => checks.includes(called))).toEqual([])
    const main = sf.statements.filter(ts.isFunctionDeclaration).find((f) => f.name?.text === 'intakeArticle')!
    expect(callsIn(main).filter((called) => checks.includes(called))).toEqual([])
    expect(main.getText(sf)).toContain('of FIELD_CHECKS')
  })

  it('真的加一个字段：值进了记录，原有字段的结果与问题清单不变', () => {
    const grown = load(withLanguage({ after: 'checkDoi' }))
    const before = intakeArticle(GOOD, OPTS)
    const after = grown.intakeArticle({ ...GOOD, language: 'en' }, OPTS)
    expect(before.issues).toEqual([])
    expect(after).toEqual({ ...before, record: { ...before.record, language: 'en' } })
  })

  it.each([['checkYear', 1], ['checkDoi', 3], ['checkReferences', -1]] as const)('新字段的问题排在它那一行的位置：放在 %s 后面', (after, at) => {
    const old = intakeArticle(BAD, OPTS).issues
    expect(old.length).toBeGreaterThan(10)
    const issues = load(withLanguage({ after })).intakeArticle({ ...BAD, language: 'english' }, OPTS).issues
    const index = at === -1 ? old.length : at
    expect(issues[index]).toEqual({ code: 'unknown_language', field: 'language', action: 'field_cleared' })
    expect(issues.filter((_, i) => i !== index)).toEqual(old)
  })
})

describe('站内层的几件事各在一个文件里', () => {
  const PARTS = ['onsite-article.ts', 'onsite-counts.ts', 'onsite-intake.ts']
  const importsOf = (file: string) => parse(file).statements
    .filter((s): s is ts.ImportDeclaration | ts.ExportDeclaration => ts.isImportDeclaration(s) || ts.isExportDeclaration(s))
    .map((s) => (s.moduleSpecifier && ts.isStringLiteral(s.moduleSpecifier) ? s.moduleSpecifier.text : ''))

  // @spec SMV-READABILITY-008
  it('onsite.ts 里只有逐名转出', () => {
    const statements = parse('onsite.ts').statements
    expect(statements.length).toBeGreaterThan(0)
    for (const s of statements) {
      expect(ts.isExportDeclaration(s) && !!s.moduleSpecifier && !!s.exportClause && ts.isNamedExports(s.exportClause)).toBe(true)
    }
    expect([...new Set(importsOf('onsite.ts'))].filter((m) => m.startsWith('./onsite-')).sort()).toEqual(PARTS.map((f) => `./${f.replace(/\.ts$/, '')}`))
  })

  it('三个文件都不回头引 onsite.ts；验形与计数互不引用，共用的只有输入形状；输入形状只引契约', () => {
    for (const file of PARTS) expect(importsOf(file)).not.toContain('./onsite')
    const siblings = (file: string) => importsOf(file).filter((m) => m.startsWith('./onsite-'))
    expect(siblings('onsite-intake.ts')).toEqual(['./onsite-article'])
    expect(siblings('onsite-counts.ts')).toEqual(['./onsite-article'])
    expect(importsOf('onsite-article.ts')).toEqual(['./types'])
  })
})
