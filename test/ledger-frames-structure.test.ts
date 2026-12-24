/**
 * 标签账本与研究框架拆开之后在结构上的承诺：
 *   ① 账本规则那个文件只有同步的纯函数，不引存储；存储那个文件的每个操作是顶层函数，第一个参数是写明类型的上下文；
 *   ② 分圈的规则只写在 `ringOf` 里，整池提速用的倒排索引不参与定圈；概念词表与设计写法表各自成一个文件，不回头引研究框架。
 * 「整池一次对齐与逐篇对齐逐字相同」在 `test/frames.test.ts`。
 */
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import ts from 'typescript'
import * as entry from '../src/index'

const src = join(resolve(__dirname, '..'), 'src')
const parse = (file: string) => ts.createSourceFile(file, readFileSync(join(src, file), 'utf8'), ts.ScriptTarget.Latest, true)
const importsOf = (sf: ts.SourceFile) => sf.statements
  .filter((s): s is ts.ImportDeclaration | ts.ExportDeclaration => ts.isImportDeclaration(s) || ts.isExportDeclaration(s))
  .flatMap((s) => (s.moduleSpecifier && ts.isStringLiteral(s.moduleSpecifier) ? [s.moduleSpecifier.text] : []))
const functionsOf = (sf: ts.SourceFile) => new Map(sf.statements.filter(ts.isFunctionDeclaration).map((f) => [f.name?.text ?? '', f]))
/** 一个节点里满足条件的后代（含自己） */
const within = <T extends ts.Node>(node: ts.Node, is: (n: ts.Node) => n is T): T[] => {
  const out: T[] = []
  const visit = (n: ts.Node) => { if (is(n)) out.push(n); ts.forEachChild(n, visit) }
  visit(node)
  return out
}
const callsIn = (node: ts.Node) => within(node, ts.isCallExpression).flatMap((c) => (ts.isIdentifier(c.expression) ? [c.expression.text] : []))

// @spec SMV-READABILITY-021
describe('标签账本：规则与存储各在一个文件里', () => {
  it('规则那个文件里没有异步的东西，也不引存储；存储引规则', () => {
    const rules = parse('ledger.ts')
    const isAsync = (n: ts.Node): n is ts.Node => n.kind === ts.SyntaxKind.AsyncKeyword || n.kind === ts.SyntaxKind.AwaitExpression
      || (ts.isIdentifier(n) && n.text === 'Promise')
    expect(within(rules, isAsync)).toEqual([])
    expect(importsOf(rules)).not.toContain('./ledger-store')
    expect(importsOf(parse('ledger-store.ts'))).toContain('./ledger')
  })

  it('门面的读、写、申请都是顶层函数，第一个参数是上下文；门面自己不碰存储', () => {
    const functions = functionsOf(parse('ledger-store.ts'))
    const operations = ['workTags', 'tagsForWorks', 'openRequests', 'writeAssertions', 'requestChange', 'decideRequest', 'withdrawRequest']
    const facade = functions.get('createTagLedger')!
    for (const name of operations) {
      expect([name, functions.get(name)?.parameters[0]?.type?.getText()]).toEqual([name, 'LedgerContext'])
      expect(callsIn(facade)).toContain(name)
    }
    expect(within(facade, ts.isPropertyAccessExpression).filter((p) => p.name.text === 'store')).toEqual([])
  })
})

// @spec SMV-READABILITY-021
describe('研究框架：定圈的规则与提速的办法分开', () => {
  const RINGS = ['core', 'near', 'related']
  const sf = parse('frames.ts')
  const functions = functionsOf(sf)
  /** 函数里 return 出去的圈名 */
  const ringsReturned = (fn: ts.Node) => within(fn, ts.isReturnStatement).flatMap((r) => within(r, ts.isStringLiteral)).map((l) => l.text).filter((t) => RINGS.includes(t))

  it('一篇作品进哪一圈只在 ringOf 里定：别的地方不写圈名「核心」「相近」', () => {
    expect([...new Set(ringsReturned(functions.get('ringOf')!))].sort()).toEqual(RINGS)
    const elsewhere = within(sf, ts.isStringLiteral).filter((l) => l.text === 'core' || l.text === 'near')
      .filter((l) => l.getStart() < functions.get('ringOf')!.getStart() || l.getEnd() > functions.get('ringOf')!.getEnd())
    expect(elsewhere).toEqual([])
  })

  it('倒排索引与整池那个函数不定圈，只交候选；逐个种子对齐的函数不认得倒排', () => {
    for (const name of ['slotKeysOf', 'buildPostings', 'alignStudyFramePool']) expect(callsIn(functions.get(name)!)).not.toContain('ringOf')
    expect(callsIn(functions.get('alignStudyFramePool')!)).toEqual(expect.arrayContaining(['buildPostings', 'alignSeed']))
    for (const name of ['alignSeed', 'neighborOf', 'ringOf']) expect(callsIn(functions.get(name)!)).not.toContain('buildPostings')
  })

  it('概念词表与设计写法表各自成一个文件，不回头引研究框架；内部的几样不从入口导出', () => {
    expect(importsOf(parse('frames-vocabulary.ts'))).toEqual(['./types', './types', './tags'])
    expect(importsOf(parse('frames-design.ts'))).toEqual(['./types'])
    expect(Object.keys(entry)).toEqual(expect.arrayContaining(['CONCEPT_HIERARCHY_ISSUES', 'checkConceptHierarchy', 'createTagLedger', 'createMemoryTagLedgerStore']))
    for (const name of ['indexConcepts', 'lineage', 'termOf', 'TITLE_DESIGNS', 'SECONDARY_TITLE']) expect(Object.keys(entry)).not.toContain(name)
  })
})
