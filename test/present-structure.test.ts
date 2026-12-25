/**
 * 消费端按界面拆开之后在结构上的承诺：
 *   ① `src/present.ts` 只做逐名转出，每个视图的类型与函数在同一个界面文件里；
 *   ② 底座不回头引界面文件；`Intl` 对象的缓存只在底座里有一处；
 *   ③ 有自己模板句文件的界面，视图文件与它同名；
 *   ④ 每个公开的视图函数都有测试直接调用。
 * 「不成环」与「门面里没有别的语句」由结构闸查（`test/structure-gate.test.ts`）。
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import ts from 'typescript'

const repo = resolve(__dirname, '..')
const parse = (file: string) => ts.createSourceFile(file, readFileSync(join(repo, file), 'utf8'), ts.ScriptTarget.Latest, true)
const namesIn = (dir: string) => readdirSync(join(repo, dir)).filter((f) => f.endsWith('.ts')).map((f) => f.replace(/\.ts$/, '')).sort()
const SURFACES = namesIn('src/present').filter((f) => f !== 'context')
const importsOf = (sf: ts.SourceFile) => sf.statements.filter(ts.isImportDeclaration).map((s) => (s.moduleSpecifier as ts.StringLiteral).text)

/** 门面转出的名字 → 它在哪个文件 */
const exportedFrom = new Map(parse('src/present.ts').statements.filter(ts.isExportDeclaration).flatMap((s) => {
  const from = (s.moduleSpecifier as ts.StringLiteral).text
  return (s.exportClause as ts.NamedExports).elements.map((e) => [e.name.text, from] as const)
}))

/** 一个文件里导出的视图函数，与它们的签名里点到的 `…View` 类型 */
const viewFunctions = (surface: string) => parse(`src/present/${surface}.ts`).statements.filter(ts.isFunctionDeclaration)
  .filter((f) => exportedFrom.has(f.name!.text))
  .map((f) => ({ name: f.name!.text, returns: f.type?.getText().match(/\b[A-Z]\w*(?:View|Summary|Item)\b/g) ?? [] }))

/** 测试里直接调用过的函数名 */
const calledInTests = (() => {
  const out = new Set<string>()
  for (const file of namesIn('test')) {
    const visit = (n: ts.Node) => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) out.add(n.expression.text)
      ts.forEachChild(n, visit)
    }
    visit(parse(`test/${file}.ts`))
  }
  return out
})()

// @spec SMV-READABILITY-022
describe('视图按界面分文件', () => {
  it('每个界面文件都从门面转出去，函数返回的视图类型与它在同一个文件里', () => {
    for (const surface of SURFACES) {
      const functions = viewFunctions(surface)
      expect([surface, functions.length > 0]).toEqual([surface, true])
      for (const { name, returns } of functions) {
        for (const type of returns) expect([name, type, exportedFrom.get(type)]).toEqual([name, type, `./present/${surface}`])
      }
    }
  })

  it('底座只引词典与契约，不引界面文件；Intl 对象只在底座里造', () => {
    expect([...new Set(importsOf(parse('src/present/context.ts')))].sort()).toEqual(['../messages', '../types'])
    for (const surface of SURFACES) {
      expect([surface, /\bnew Intl\b/.test(readFileSync(join(repo, `src/present/${surface}.ts`), 'utf8'))]).toEqual([surface, false])
      expect(importsOf(parse(`src/present/${surface}.ts`))).not.toContain('../present')
    }
  })

  it('有自己模板句文件的界面，视图文件与它同名', () => {
    // 几类界面共用的几份：总览与格子的图注、通用的连接写法、阶梯那几句（用在 view 里，那里还有图种菜单与汇总）
    const shared = ['caption', 'common', 'ladder']
    expect(namesIn('src/messages/text').filter((t) => !shared.includes(t) && !SURFACES.includes(t))).toEqual([])
  })

  it('每个公开的视图函数都有测试直接调用', () => {
    const functions = SURFACES.flatMap(viewFunctions).map((f) => f.name)
    expect(functions.length).toBeGreaterThan(30)
    expect(functions.filter((f) => !calledInTests.has(f))).toEqual([])
  })
})
