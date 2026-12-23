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
