/**
 * 边界闸自己的测试：喂一个违规样本，闸应当失败。
 * 做法：把 src/ 拷到临时目录，往里追加一行违规代码，让闸去查那个临时目录（闸脚本的第一个参数是要查的仓根）。
 * 本仓的 src/ 一个字都不动。
 */
import { spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const repo = resolve(__dirname, '..')
const gate = join(repo, 'scripts', 'check-boundary.sh')
let root = ''

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'boundary-gate-'))
  cpSync(join(repo, 'src'), join(root, 'src'), { recursive: true })
})
afterAll(() => { if (root) rmSync(root, { recursive: true, force: true }) })

const run = (target: string) => {
  const r = spawnSync('bash', [gate, target], { encoding: 'utf8' })
  return { status: r.status, out: `${r.stdout}${r.stderr}` }
}
/** 往临时副本的一个文件末尾追加一行，跑闸，再把文件还原 */
const withLine = (file: string, line: string) => {
  const path = join(root, file)
  const before = readFileSync(path, 'utf8')
  appendFileSync(path, `\n${line}\n`)
  try { return run(root) } finally { writeFileSync(path, before) }
}
/** 往临时副本里加几个新文件（可以在子目录里），可选再往已有文件末尾各追加一行；跑闸，再全部还原 */
const withFiles = (added: Record<string, string>, appended: Record<string, string> = {}) => {
  const before = Object.keys(appended).map(file => [file, readFileSync(join(root, file), 'utf8')] as const)
  for (const [file, text] of Object.entries(added)) {
    mkdirSync(join(root, file, '..'), { recursive: true })
    writeFileSync(join(root, file), `${text}\n`)
  }
  for (const [file, line] of Object.entries(appended)) appendFileSync(join(root, file), `\n${line}\n`)
  try { return run(root) } finally {
    for (const [file, text] of before) writeFileSync(join(root, file), text)
    for (const file of Object.keys(added)) rmSync(join(root, file), { force: true })
    rmSync(join(root, 'src', 'sub'), { recursive: true, force: true })
  }
}
const expectFails = (r: { status: number | null; out: string }, ...messages: string[]) => {
  expect(r.status).toBe(1)
  expect(r.out).toContain('❌')
  for (const m of messages) expect(r.out).toContain(m)
  expect(r.out).not.toContain('✅ 引擎边界干净')
}

// @spec SMV-API-007
describe('边界闸：喂违规样本，闸失败', () => {
  it('对照：没动过的副本通过；注释里提到 fetch 不算违规', () => {
    expect(run(root)).toMatchObject({ status: 0, out: expect.stringContaining('✅ 引擎边界干净') })
    expect(withLine('src/tags.ts', '// 这里不许调 fetch，出网只走单独入口').status).toBe(0)
  })

  it.each<[string, string, string, string]>([
    ['别的文件里发网络请求', 'src/tags.ts', "export const g = () => fetch('https://example.org')", '只有 openalex.ts 与 client.ts 可以调 fetch'],
    ['把 fetch 赋给别的名字再用', 'src/tags.ts', 'export const g = fetch', '只有 openalex.ts 与 client.ts 可以调 fetch'],
    ['主入口直接导出服务端模块', 'src/index.ts', "export { createEvidenceService } from './service'", '运行时引到了服务端模块'],
    ['主入口引入服务端模块自己用', 'src/index.ts', "import { createEvidenceService } from './service'", '运行时引到了服务端模块'],
    ['主入口只为副作用引入服务端模块', 'src/index.ts', "import './service'", '运行时引到了服务端模块'],
    ['主入口整个转出服务端模块', 'src/index.ts', "export * from './http'", '运行时引到了服务端模块'],
    ['主入口经由别的文件间接引到服务端模块', 'src/tags.ts', "export { createEvidenceHandler } from './http'", 'src/index.ts → src/tags.ts → src/http.ts'],
    ['客户端入口经由别的文件间接引到服务端模块', 'src/guards.ts', "export { createEvidenceHandler } from './http'", 'src/client.ts → src/guards.ts → src/http.ts'],
    ['主入口导出出网代码', 'src/index.ts', "export { createOpenAlexClient } from './openalex'", 'src/index.ts 导出了 openalex'],
    ['读环境变量', 'src/tags.ts', 'export const k = process.env.X', 'src/ 里有宿主耦合'],
    ['引宿主框架', 'src/present.ts', "import React from 'react'", 'src/ 里有宿主耦合'],
    ['用宿主仓的路径别名', 'src/tags.ts', "import x from '@/lib/x'", 'src/ 里有宿主耦合'],
  ])('%s ⇒ 失败并说明原因', (_name, file, line, message) => {
    const r = withLine(file, line)
    expect(r.status).toBe(1)
    expect(r.out).toContain('❌')
    expect(r.out).toContain(message)
    expect(r.out).not.toContain('✅ 引擎边界干净')
  })

  it('只引类型不算：类型编译后消失，够不到服务端代码', () => {
    expect(withLine('src/index.ts', "export type { EvidenceService } from './service'").status).toBe(0)
  })

  it('指的仓根里没有 src/ ⇒ 失败，不当成「干净」', () => {
    const empty = join(root, 'empty')
    mkdirSync(empty)
    const r = run(empty)
    expect(r.status).toBe(2)
    expect(r.out).toContain('下没有 src/')
    expect(r.out).not.toContain('✅')
  })
})

describe('边界闸：认子目录与名字前缀，不靠人补名单', () => {
  // @spec SMV-HYGIENE-014
  it('子目录里的文件调 fetch ⇒ 失败并点出这个文件；允许名单不因此放宽', () => {
    expectFails(withFiles({ 'src/sub/pull.ts': "export const g = () => fetch('https://example.org')" }),
      '只有 openalex.ts 与 client.ts 可以调 fetch', 'src/sub/pull.ts')
    // 子目录里叫 openalex.ts / client.ts 的文件不在允许名单里：名单认的是整条路径
    expectFails(withFiles({ 'src/sub/client.ts': 'export const g = fetch' }), '只有 openalex.ts 与 client.ts 可以调 fetch', 'src/sub/client.ts')
    expectFails(withFiles({ 'src/sub/deep/openalex.ts': 'export const g = fetch' }), 'src/sub/deep/openalex.ts')
  })

  // @spec SMV-HYGIENE-014
  it('对照：子目录里的普通文件、注释里提到 fetch、类型位置的 fetch 都通过', () => {
    expect(withFiles({
      'src/sub/plain.ts': "// 这里不许调 fetch\nexport interface Opts { fetch?: typeof fetch }\nexport const one = 1",
    }).status).toBe(0)
  })

  // @spec SMV-HYGIENE-015
  it.each<[string, string, string]>([
    ['service-', 'src/service-x.ts', 'src/index.ts'],
    ['openalex-', 'src/openalex-x.ts', 'src/index.ts'],
    ['http-', 'src/http-x.ts', 'src/index.ts'],
    ['service-', 'src/service-x.ts', 'src/client.ts'],
  ])('新加的 %s 开头的文件（%s）被 %s 经子目录文件引到 ⇒ 失败并印出引用链，不用登记', (_prefix, file, entry) => {
    const name = file.slice('src/'.length, -'.ts'.length)
    expectFails(
      withFiles({ [file]: 'export const g = 1', 'src/sub/relay.ts': `export { g } from '../${name}'` }, { [entry]: "export { g } from './sub/relay'" }),
      '运行时引到了服务端模块', `${entry} → src/sub/relay.ts → ${file}`)
  })

  // @spec SMV-HYGIENE-015
  it('入口直接引到新加的服务端文件，或它放在子目录里 ⇒ 同样失败', () => {
    expectFails(withFiles({ 'src/service-x.ts': 'export const g = 1' }, { 'src/index.ts': "import './service-x'" }), 'src/index.ts → src/service-x.ts')
    expectFails(withFiles({ 'src/sub/http-x.ts': 'export const g = 1' }, { 'src/index.ts': "export { g } from './sub/http-x'" }), 'src/index.ts → src/sub/http-x.ts')
  })

  // @spec SMV-HYGIENE-015
  it('对照：新加的服务端文件只被服务端入口引到、或浏览器入口只引它的类型 ⇒ 通过；名字只是相近的不算服务端', () => {
    expect(withFiles({ 'src/service-x.ts': 'export const g = 1\nexport interface G { a: 1 }' },
      { 'src/service.ts': "export { g } from './service-x'", 'src/index.ts': "export type { G } from './service-x'" }).status).toBe(0)
    expect(withFiles({ 'src/services.ts': 'export const g = 1' }, { 'src/index.ts': "export { g } from './services'" }).status).toBe(0)
  })

  // @spec SMV-HYGIENE-016
  it('两个文件互相运行时引用 ⇒ 失败并印出这个环', () => {
    expectFails(withFiles({
      'src/cyc-a.ts': "import { b } from './cyc-b'\nexport const a = () => b",
      'src/cyc-b.ts': "import { a } from './cyc-a'\nexport const b = () => a",
    }), '运行时循环引用', 'src/cyc-a.ts → src/cyc-b.ts → src/cyc-a.ts')
  })

  // @spec SMV-HYGIENE-016
  it('环绕过子目录、或接在已有文件上 ⇒ 同样失败', () => {
    expectFails(withFiles({
      'src/cyc-a.ts': "export { c } from './sub/cyc-c'",
      'src/sub/cyc-c.ts': "import { b } from '../cyc-b'\nexport const c = () => b",
      'src/cyc-b.ts': "import './cyc-a'\nexport const b = 1",
    }), '运行时循环引用', 'src/cyc-a.ts → src/sub/cyc-c.ts → src/cyc-b.ts → src/cyc-a.ts')
    // tags.ts 本来被 present.ts 运行时引着：反过来再引一次就成环
    expectFails(withLine('src/tags.ts', "import './present'"), '运行时循环引用', 'src/tags.ts')
  })

  // @spec SMV-HYGIENE-016
  it('对照：只引类型的互相引用不算环', () => {
    expect(withFiles({
      'src/cyc-a.ts': "import type { B } from './cyc-b'\nexport interface A { b?: B }",
      'src/cyc-b.ts': "import type { A } from './cyc-a'\nexport interface B { a?: A }",
    }).status).toBe(0)
  })

  // @spec SMV-HYGIENE-015
  it('运行时引用换个写法照样认：花括号里的注释带引号、动态 import()、require()、混着类型的花括号 ⇒ 失败', () => {
    const chain = 'src/doi.ts → src/service.ts'
    expectFails(withLine('src/doi.ts', "import {\n  createEvidenceService, // don't drop \"this\"\n} from './service'\nexport const svc = createEvidenceService"), chain)
    expectFails(withLine('src/doi.ts', "export const lazy = () => import('./service')"), chain)
    expectFails(withLine('src/doi.ts', "export const old = () => require('./service')"), chain)
    expectFails(withLine('src/doi.ts', "import { type EvidenceService, createEvidenceService } from './service'\nexport const svc2 = createEvidenceService"), chain)
    expectFails(withLine('src/doi.ts', "export * from './service'"), chain)
  })

  // @spec SMV-HYGIENE-015
  it('对照：只引类型的语句挨着别的语句、换个写法，都不当成运行时引用', () => {
    // 前一条语句里没有引号，后一条只引类型：两条不该被连成一条
    expect(withLine('src/doi.ts', "export const N_FILLER = 5\nexport type { EvidenceService } from './service'").status).toBe(0)
    expect(withLine('src/doi.ts', "export function filler() { return 5 }\nimport type { EvidenceService } from './service'\nexport type Svc = EvidenceService").status).toBe(0)
    expect(withLine('src/doi.ts', "import  type { EvidenceService } from './service'\nexport type Svc = EvidenceService").status).toBe(0)
    expect(withLine('src/doi.ts', "import { type EvidenceService } from './service'\nexport type Svc = EvidenceService").status).toBe(0)
    expect(withLine('src/doi.ts', "export { type EvidenceService } from './service'").status).toBe(0)
    expect(withLine('src/doi.ts', "export type Lazy = typeof import('./service')\n// import('./service') 与 from './service' 写在注释里\nexport const text = \"import('./service')\"").status).toBe(0)
  })

  // @spec SMV-HYGIENE-016
  it('对照：常量后面跟着只引类型的转出，不算环；换成运行时的转出才算', () => {
    const b = "import { A } from './a'\nexport const B = A\nexport interface BT { b: 1 }"
    expect(withFiles({ 'src/sub/a.ts': "export const A = 1\nexport type { BT } from './b'", 'src/sub/b.ts': b }).status).toBe(0)
    expectFails(withFiles({ 'src/sub/a.ts': "export const A = 1\nexport { B } from './b'", 'src/sub/b.ts': b }),
      '运行时循环引用', 'src/sub/a.ts → src/sub/b.ts → src/sub/a.ts')
  })

  // @spec SMV-HYGIENE-017
  it('子目录里放 index.ts ⇒ 失败并点出这个文件；顶层的主入口不受影响', () => {
    expectFails(withFiles({ 'src/sub/index.ts': 'export const one = 1' }), '子目录里不放 index.ts', 'src/sub/index.ts')
    expectFails(withFiles({ 'src/sub/deep/index.ts': 'export const one = 1' }), 'src/sub/deep/index.ts')
    expect(withFiles({ 'src/sub/main.ts': 'export const one = 1' }).status).toBe(0)
  })
})
