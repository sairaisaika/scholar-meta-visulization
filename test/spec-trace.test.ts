/**
 * 规格追溯闸（在一次性的目录里跑脚本本体）：
 *   ① 场景、标记、追溯表都对得上 ⇒ 通过；② 标着已实现却没有测试引用 ⇒ 失败；
 *   ③ 标着计划却已有测试在跑 ⇒ 失败，引用它的是 .todo ⇒ 通过；④ 测试引用了不存在的编号 ⇒ 失败；
 *   ⑤ 场景形状不对（没有「当」「那么」、没有状态、编号重复、域与文件名对不上、第一行不是语言声明）⇒ 逐条报；
 *   ⑥ 追溯表过期 ⇒ 失败，--write 之后通过；⑦ 本仓自己的规格通过。
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const script = join(__dirname, '..', 'scripts', 'check-spec.mjs')

const FEATURE = `# language: zh-CN
功能: 比例裁决
  一句说明。

  规则: 模型不计票

    @DEMO-QUORUM-001 @已实现
    场景: 两个人同意才成立
      假如 一篇论文的一个标签只有一个人提出
      当 第二个人认可
      那么 这个标签成立
      而且 结论里写明是按比例定的

    @DEMO-QUORUM-002 @计划
    场景: 以后要做的
      当 发生某事
      那么 得到某个结果
`
const TEST = `// @spec DEMO-QUORUM-001
it('两人一致 ⇒ 成立', () => {})
`

function fixture(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'spec-trace-'))
  mkdirSync(join(dir, 'spec'))
  mkdirSync(join(dir, 'test'))
  const all: Record<string, string> = {
    'spec/spec.config.json': JSON.stringify({ prefix: 'DEMO', tests: [{ dir: 'test', match: '\\.test\\.ts$' }] }),
    'spec/quorum.feature': FEATURE,
    'test/quorum.test.ts': TEST,
    ...files,
  }
  for (const [path, text] of Object.entries(all)) writeFileSync(join(dir, path), text, 'utf8')
  const run = (...args: string[]) => {
    const r = spawnSync(process.execPath, [script, '--root', dir, ...args], { encoding: 'utf8' })
    return { code: r.status, out: `${r.stdout}${r.stderr}` }
  }
  return { dir, run, read: (p: string) => readFileSync(join(dir, p), 'utf8'), write: (p: string, t: string) => writeFileSync(join(dir, p), t, 'utf8'), done: () => rmSync(dir, { recursive: true, force: true }) }
}

describe('规格追溯闸', () => {
  // @spec SMV-SPEC-001
  it('① 场景、标记、追溯表都对得上 ⇒ 通过；追溯表写明每个场景对到哪个测试文件', () => {
    const f = fixture({})
    try {
      expect(f.run('--write').code).toBe(0)
      const r = f.run()
      expect(r.code).toBe(0)
      expect(r.out).toContain('2 个场景（已实现 1，计划 1）')
      const trace = f.read('spec/TRACE.md')
      expect(trace).toContain('| DEMO-QUORUM-001 | 两个人同意才成立 | 已实现 | `test/quorum.test.ts` |')
      expect(trace).toContain('| DEMO-QUORUM-002 | 以后要做的 | 计划 | — |')
    } finally { f.done() }
  })

  // @spec SMV-SPEC-002
  it('② 标着已实现却没有测试引用 ⇒ 失败并指出是哪个场景', () => {
    const f = fixture({ 'test/quorum.test.ts': `it('没有标记', () => {})\n` })
    try {
      f.run('--write')
      const r = f.run()
      expect(r.code).toBe(1)
      expect(r.out).toContain('DEMO-QUORUM-001')
      expect(r.out).toContain('没有任何测试用 @spec 引用它')
    } finally { f.done() }
  })

  // @spec SMV-SPEC-003
  it('③ 标着计划却已有测试在跑 ⇒ 失败；引用它的是 .todo ⇒ 通过并在追溯表里标「待办」', () => {
    const f = fixture({ 'test/quorum.test.ts': `${TEST}// @spec DEMO-QUORUM-002\nit('已经在跑', () => {})\n` })
    try {
      f.run('--write')
      const r = f.run()
      expect(r.code).toBe(1)
      expect(r.out).toContain('还标着 @计划，却已经有测试在跑')
      f.write('test/quorum.test.ts', `${TEST}// @spec DEMO-QUORUM-002\nit.todo('以后要做的')\n`)
      expect(f.run('--write').code).toBe(0)
      expect(f.run().code).toBe(0)
      expect(f.read('spec/TRACE.md')).toContain('`test/quorum.test.ts`（待办）')
      // 反过来：已实现的场景只被 .todo 引用也不行
      f.write('test/quorum.test.ts', `// @spec DEMO-QUORUM-001\nit.todo('还没写')\n`)
      f.run('--write')
      expect(f.run().out).toContain('引用它的却是 .todo')
    } finally { f.done() }
  })

  // @spec SMV-SPEC-004
  it('④ 测试引用了不存在的编号 ⇒ 失败；一个标记可以写多个编号', () => {
    const f = fixture({ 'test/quorum.test.ts': `// @spec DEMO-QUORUM-001, DEMO-QUORUM-999\nit('x', () => {})\n` })
    try {
      f.run('--write')
      const r = f.run()
      expect(r.code).toBe(1)
      expect(r.out).toContain('测试引用了不存在的场景 DEMO-QUORUM-999')
      expect(r.out).not.toContain('DEMO-QUORUM-001「')
    } finally { f.done() }
  })

  // @spec SMV-SPEC-005
  it('⑤ 场景形状不对逐条报：没有「当」「那么」、没有状态、编号重复、域与文件名对不上、缺语言声明、不是步骤的行', () => {
    const bad = `功能: 坏的
  @DEMO-QUORUM-001 @已实现
  场景: 没有当
    假如 有个前提
    那么 有个结果
  @DEMO-QUORUM-001 @已实现
  场景: 编号重复而且没有那么
    当 发生某事
  @DEMO-OTHER-001
  场景: 没有状态、域也不对
    当 发生某事
    那么 有个结果
    随便写的一行
`
    const f = fixture({ 'spec/quorum.feature': bad })
    try {
      const r = f.run()
      expect(r.code).toBe(1)
      for (const needle of ['第一行要是「# language: zh-CN」', '「没有当」没有「当」', '没有「那么」', '编号 DEMO-QUORUM-001 重复', '要恰好一个状态标签', '域与文件名 quorum.feature 对不上', '这一行不是步骤']) expect(r.out).toContain(needle)
    } finally { f.done() }
  })

  // @spec SMV-SPEC-006
  it('⑥ 追溯表过期 ⇒ 失败；--write 之后通过；没挂到场景的测试文件列在表尾', () => {
    const f = fixture({ 'test/other.test.ts': `it('没有标记的测试', () => {})\n` })
    try {
      const stale = f.run()
      expect(stale.code).toBe(1)
      expect(stale.out).toContain('spec/TRACE.md：不是当前的')
      expect(f.run('--write').code).toBe(0)
      expect(f.run().code).toBe(0)
      expect(f.read('spec/TRACE.md')).toContain('- `test/other.test.ts`')
    } finally { f.done() }
  })

  // @spec SMV-SPEC-007
  it('⑦ 本仓自己的规格通过', () => {
    const r = spawnSync(process.execPath, [script, '--root', join(__dirname, '..')], { encoding: 'utf8' })
    expect(`${r.stdout}${r.stderr}`).toContain('✅ 规格追溯')
    expect(r.status).toBe(0)
  })
})
