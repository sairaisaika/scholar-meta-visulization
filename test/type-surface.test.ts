/**
 * 类型面：五个入口导出的每个名字（值与类型都算）钉在快照里。
 * `test/api-surface.test.ts` 只看得见运行时的值；类型名多一个少一个、函数的参数或返回类型变了、接口成员的类型变了、
 * 联合多了少了成员、常量表丢了 `as const`，要靠这里。
 * 一行＝名字 + 它展开一层之后的样子（函数印完整签名，对象类型印「成员: 类型」，联合印成员），按结构印：
 * interface 换成等价的对象类型别名、function 换成等价的箭头函数、联合成员换次序、声明换文件，都不该让它红。
 * 规则写在 `scripts/compare-surface.mjs`（搬文件时也用它比两个提交），这里只取它印出来的结果。
 * 快照变了＝公开接口变了：确认是有意的再 `pnpm jest -u test/type-surface.test.ts`，并在 CHANGELOG 写明。
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const repo = resolve(__dirname, '..')
const printed = spawnSync(process.execPath, [join(repo, 'scripts', 'compare-surface.mjs'), '--print'], { encoding: 'utf8', maxBuffer: 1 << 26 })
const surface = (printed.status === 0 ? JSON.parse(printed.stdout) : {}) as Record<string, string[]>

// @spec SMV-READABILITY-001
describe('类型面', () => {
  it('五个入口都读到了，而且与 package.json 的 exports 一致', () => {
    expect(printed.stderr).toBe('')
    const pkg = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')) as { name: string; exports: Record<string, string> }
    expect(Object.keys(surface)).toEqual(Object.keys(pkg.exports).map((k) => (k === '.' ? pkg.name : `${pkg.name}/${k.slice(2)}`)))
    expect(Object.keys(surface)).toHaveLength(5)
  })
  it.each(['scholar-meta', 'scholar-meta/openalex', 'scholar-meta/service', 'scholar-meta/http', 'scholar-meta/client'])('%s 导出的名字（值与类型）', (entry) => {
    const lines = surface[entry] ?? []
    expect(lines.length).toBeGreaterThan(0)
    // 每个名字都认得出种类；认不出的会印成「?」
    expect(lines.filter((l) => l.endsWith(': ?'))).toEqual([])
    expect(lines.join('\n')).toMatchSnapshot()
  })
  it('运行时导出的值都在类型面里', () => {
    for (const [entry, mod] of [['scholar-meta', 'index'], ['scholar-meta/openalex', 'openalex'], ['scholar-meta/service', 'service'], ['scholar-meta/http', 'http'], ['scholar-meta/client', 'client']]) {
      const names = new Set((surface[entry] ?? []).map((l) => l.slice(0, l.indexOf(':'))))
      expect(Object.keys(require(join(repo, 'src', mod))).filter((k) => !names.has(k))).toEqual([])
    }
  })
})

// 规则自己的测试：喂一棵只有一个入口的小样本树，看哪些改写算差异、哪些不算。
describe('类型面的规则：按结构印', () => {
  const dirs: string[] = []
  afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }) })
  /** 印一棵样本树的类型面：files 是 src/ 下「文件名 → 内容」，入口是 index.ts */
  const print = (files: Record<string, string>) => {
    const root = mkdtempSync(join(tmpdir(), 'type-surface-'))
    dirs.push(root)
    mkdirSync(join(root, 'src', 'sub'), { recursive: true })
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'sample', exports: { '.': './src/index.ts' } }))
    for (const [file, text] of Object.entries(files)) writeFileSync(join(root, 'src', file), text)
    const r = spawnSync(process.execPath, [join(repo, 'scripts', 'compare-surface.mjs'), '--print', root], { encoding: 'utf8' })
    expect(r.stderr).toBe('')
    return (JSON.parse(r.stdout) as Record<string, string[]>).sample
  }
  const BASE = [
    `export interface Box { kind: 'a' | 'b'; value: number; note?: string }`,
    `export function read(box: Box | null, strict?: boolean): number | null { return box && !strict ? box.value : null }`,
    `export const ROUTES = { map: '/map', counts: '/counts' } as const`,
    `export type Route = keyof typeof ROUTES`,
    `export type Level = 'high' | 'low'`,
    `export interface Port { load(key: string, limit?: number): Promise<Box[]> }`,
  ]
  let cached: string[] | null = null
  const base = () => (cached ??= print({ 'index.ts': BASE.join('\n') }))
  const withLine = (index: number, line: string) => print({ 'index.ts': BASE.map((l, i) => (i === index ? line : l)).join('\n') })

  it('印出来的是签名与成员的类型，不只是名字', () => {
    expect(base()).toEqual([
      `Box: type = { kind: "a" | "b"; note?: string | undefined; value: number }`,
      `Level: type = "high" | "low"`,
      `Port: type = { load: (key: string, limit?: number | undefined) => Promise<Box[]> }`,
      `ROUTES: const: { readonly counts: "/counts"; readonly map: "/map" }`,
      `Route: type = "counts" | "map"`,
      `read: function(box: Box | null, strict?: boolean | undefined): null | number`,
    ])
  })
  it.each<[string, number, string]>([
    ['interface 换成等价的对象类型别名', 0, `export type Box = { value: number; note?: string; kind: 'b' | 'a' }`],
    ['function 换成等价的箭头函数', 1, `export const read = (box: Box | null, strict?: boolean): number | null => (box && !strict ? box.value : null)`],
    ['联合的成员换次序', 4, `export type Level = 'low' | 'high'`],
    ['接口里的方法换成函数类型的属性', 5, `export interface Port { load: (key: string, limit?: number) => Promise<Box[]> }`],
  ])('等价的改写不算差异：%s', (_, index, line) => {
    expect(withLine(index, line)).toEqual(base())
  })
  it('声明换文件、换先后不算差异', () => {
    const moved = print({
      'index.ts': `export { ROUTES, read } from './sub/b'\nexport type { Route, Level, Port } from './sub/b'\nexport type { Box } from './a'`,
      'a.ts': BASE[0],
      'sub/b.ts': [`import type { Box } from '../a'`, ...BASE.slice(1).reverse()].join('\n'),
    })
    expect(moved).toEqual(base())
  })
  // @spec SMV-READABILITY-023
  it('成员名里编译器的内部编号不印出来：加一个不相干的导出，已有各行不变', () => {
    // 编号跟着编译器装载符号的先后走；这里引一段要先查的类型，把编号往后推
    const set = `export const HINTS: ReadonlySet<string> = new Set(['a'])`
    const before = print({ 'index.ts': set })
    const after = print({ 'index.ts': [`export interface Aaa { list: Array<Map<string, Promise<Date>>>; at: Intl.NumberFormat }`, `export const AAA = [1].map(String)`, set].join('\n') })
    expect(before).toHaveLength(1)
    expect(before[0]).toContain('__@iterator: ')
    expect(before[0]).not.toMatch(/@\d/)
    expect(after).toEqual(expect.arrayContaining(before))
  })
  it.each<[string, number, string, string]>([
    ['常量表丢了 as const', 2, `export const ROUTES = { map: '/map', counts: '/counts' } as Record<string, string>`, 'Route: type = string'],
    ['参数的联合收窄', 1, `export function read(box: Box, strict?: boolean): number | null { return strict ? null : box.value }`, 'read: function(box: Box, strict'],
    ['返回类型多了一种', 1, `export function read(box: Box | null, strict?: boolean): number | null | undefined { return box && !strict ? box.value : null }`, '): null | number | undefined'],
    ['成员的类型多了 undefined', 0, `export interface Box { kind: 'a' | 'b'; value: number | undefined; note?: string }`, 'value: number | undefined'],
    ['成员的联合少了一个', 0, `export interface Box { kind: 'a'; value: number; note?: string }`, 'kind: "a";'],
    ['必填成员变可选', 0, `export interface Box { kind: 'a' | 'b'; value?: number; note?: string }`, 'value?: number'],
    ['方法的可选参数变必填', 5, `export interface Port { load(key: string, limit: number): Promise<Box[]> }`, 'limit: number)'],
    ['参数改名', 1, `export function read(item: Box | null, strict?: boolean): number | null { return item && !strict ? item.value : null }`, 'read: function(item: Box | null'],
  ])('改了类型算差异：%s', (_, index, line, expected) => {
    const changed = withLine(index, line)
    expect(changed).not.toEqual(base())
    expect(changed.join('\n')).toContain(expected)
  })
})
