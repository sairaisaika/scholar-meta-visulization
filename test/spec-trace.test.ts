/**
 * 规格追溯闸（在一次性的目录里跑脚本本体）：
 *   ① 场景、标记、追溯表都对得上 ⇒ 通过；② 标着已实现却没有测试引用 ⇒ 失败；
 *   ③ 标着计划却已有测试在跑 ⇒ 失败，引用它的是 .todo ⇒ 通过；④ 测试引用了不存在的编号 ⇒ 失败；
 *   ⑤ 场景形状不对（没有「当」「那么」、没有状态、编号重复、域与文件名对不上、第一行不是语言声明）⇒ 逐条报；
 *   ⑥ 追溯表缺失或过期 ⇒ 失败，--write 之后通过；⑦ 本仓自己的规格通过；
 *   ⑧ 标记不成形或下面不是测试 ⇒ 报；⑨ 被跳过的测试不算在跑，闸脚本里的标记不看下面；⑩ 换行与 BOM 不影响结果；
 *   ⑪ 标记词写错、配置里的测试目录不存在 ⇒ 报；⑫ 选项式跳过不算在跑，标记下面的测试被注释掉 ⇒ 报。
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
      expect(r.out).toContain('没有任何在跑的测试用 @spec 引用它')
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
      const idle = f.run()
      expect(idle.code).toBe(1)
      expect(idle.out).toContain('引用它的测试却没在跑')
    } finally { f.done() }
  })

  // @spec SMV-SPEC-004
  it('④ 测试引用了不存在的编号 ⇒ 失败；一个标记可以写多个编号', () => {
    const f = fixture({ 'test/quorum.test.ts': `// @spec DEMO-QUORUM-001, DEMO-QUORUM-999\nit('x', () => {})\n` })
    try {
      f.run('--write')
      const r = f.run()
      expect(r.code).toBe(1)
      expect(r.out).toContain('test/quorum.test.ts:1：测试引用了不存在的场景 DEMO-QUORUM-999')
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
      // 还没生成过：不算当前的
      const missing = f.run()
      expect(missing.code).toBe(1)
      expect(missing.out).toContain('spec/TRACE.md：不是当前的')
      expect(f.run('--write').code).toBe(0)
      expect(f.run().code).toBe(0)
      expect(f.read('spec/TRACE.md')).toContain('- `test/other.test.ts`')
      // 生成过之后又给另一个测试挂了标记：表过期
      f.write('test/other.test.ts', `// @spec DEMO-QUORUM-001\nit('现在挂上了', () => {})\n`)
      const stale = f.run()
      expect(stale.code).toBe(1)
      expect(stale.out).toContain('spec/TRACE.md：不是当前的')
      expect(f.run('--write').code).toBe(0)
      expect(f.run().code).toBe(0)
      expect(f.read('spec/TRACE.md')).toContain('`test/other.test.ts`、`test/quorum.test.ts`')
    } finally { f.done() }
  })

  // @spec SMV-SPEC-007
  it('⑦ 本仓自己的规格通过', () => {
    const r = spawnSync(process.execPath, [script, '--root', join(__dirname, '..')], { encoding: 'utf8' })
    expect(`${r.stdout}${r.stderr}`).toContain('✅ 规格追溯')
    expect(r.status).toBe(0)
  })

  // @spec SMV-SPEC-008
  it('⑧ 标记不成形或下面不是测试 ⇒ 报出那一行，不悄悄当成别的场景或忽略', () => {
    const cases: Array<[string, string]> = [
      [`// @spec DEMO-QUORUM-0011\nit('多写了一位', () => {})\n`, '标记写得不对'],
      [`// @spec DEMO-QUORUM-001、DEMO-QUORUM-002\nit('用了顿号', () => {})\n`, '标记写得不对'],
      [`// @spec demo-quorum-001\nit('小写', () => {})\n`, '标记写得不对'],
      [`// @spec: DEMO-QUORUM-001\nit('多了冒号', () => {})\n`, '标记写得不对'],
      [`// @spec DEMO-QUORUM-001\nconst x = 1\nit('标记下面隔了一行代码', () => {})\n`, '标记下面不是测试'],
      [`it('标记在文件末尾', () => {})\n// @spec DEMO-QUORUM-001\n`, '标记下面不是测试'],
    ]
    for (const [text, message] of cases) {
      const f = fixture({ 'test/quorum.test.ts': text })
      try {
        f.run('--write')
        const r = f.run()
        expect([text, r.code]).toEqual([text, 1])
        expect(r.out).toContain(message)
        expect(r.out).toMatch(/test\/quorum\.test\.ts:\d+：/)
      } finally { f.done() }
    }
    // 标记与测试之间隔着再多的注释也认得
    const far = fixture({ 'test/quorum.test.ts': `// @spec DEMO-QUORUM-001\n${'// 说明\n'.repeat(12)}it('隔了十二行注释', () => {})\n` })
    try { expect(far.run('--write').code).toBe(0) } finally { far.done() }
  })

  // @spec SMV-SPEC-009
  it('⑨ 被跳过的测试不算在跑；闸脚本（kind: gate）里的标记不要求下面是测试', () => {
    for (const call of ['it.skip', 'xit', 'describe.skip', 'test.todo']) {
      const f = fixture({ 'test/quorum.test.ts': `// @spec DEMO-QUORUM-001\n${call}('没在跑', () => {})\n` })
      try {
        f.run('--write')
        const r = f.run()
        expect([call, r.code]).toEqual([call, 1])
        expect(r.out).toContain('没有任何在跑的测试用 @spec 引用它')
      } finally { f.done() }
    }
    const gate = fixture({
      'spec/spec.config.json': JSON.stringify({ prefix: 'DEMO', tests: [{ dir: 'test', match: '\\.test\\.ts$' }, { dir: 'test', match: '^gate\\.sh$', kind: 'gate' }] }),
      'test/quorum.test.ts': `it('没有标记', () => {})\n`,
      'test/gate.sh': `#!/usr/bin/env bash\n# @spec DEMO-QUORUM-001\nset -euo pipefail\n`,
    })
    try {
      expect(gate.run('--write').code).toBe(0)
      expect(gate.read('spec/TRACE.md')).toContain('| DEMO-QUORUM-001 | 两个人同意才成立 | 已实现 | `test/gate.sh` |')
    } finally { gate.done() }
  })

  // @spec SMV-SPEC-010
  it('⑩ 换行与 BOM 不影响结果：场景、测试、追溯表存成 CRLF 或带 BOM 照样通过', () => {
    const f = fixture({})
    try {
      expect(f.run('--write').code).toBe(0)
      const crlf = (text: string) => `\uFEFF${text.replace(/\n/g, '\r\n')}`
      for (const path of ['spec/quorum.feature', 'test/quorum.test.ts', 'spec/TRACE.md']) f.write(path, crlf(f.read(path)))
      const r = f.run()
      expect(r.out).toContain('✅ 规格追溯')
      expect(r.code).toBe(0)
    } finally { f.done() }
  })

  // @spec SMV-SPEC-011
  it('⑪ 标记词写错、配置里的测试目录不存在 ⇒ 报，不悄悄忽略', () => {
    for (const word of ['@specs', '@Spec', '@SPEC']) {
      const f = fixture({ 'test/quorum.test.ts': `${TEST}// ${word} DEMO-QUORUM-002\nit('标记词写错了', () => {})\n` })
      try {
        f.run('--write')
        const r = f.run()
        expect([word, r.code]).toEqual([word, 1])
        expect(r.out).toContain('标记写得不对')
        expect(r.out).toContain('test/quorum.test.ts:3：')
      } finally { f.done() }
    }
    const missing = fixture({ 'spec/spec.config.json': JSON.stringify({ prefix: 'DEMO', tests: [{ dir: 'test', match: '\\.test\\.ts$' }, { dir: 'tset', match: '\\.test\\.ts$' }] }) })
    try {
      missing.run('--write')
      const r = missing.run()
      expect(r.code).toBe(1)
      expect(r.out).toContain('没有这个目录：tset')
    } finally { missing.done() }
  })

  // @spec SMV-SPEC-012
  it('⑫ 选项里写了跳过或待办的测试不算在跑；标记下面的测试被注释掉 ⇒ 报，不挂到下面无关的测试上', () => {
    for (const options of ['{ skip: true }', "{ skip: '等上游修好' }", '{ todo: true }', '{ timeout: 5, skip: true }']) {
      const f = fixture({ 'test/quorum.test.ts': `// @spec DEMO-QUORUM-001\ntest('没在跑', ${options}, () => {})\n` })
      try {
        f.run('--write')
        const r = f.run()
        expect([options, r.code]).toEqual([options, 1])
        expect(r.out).toContain('没有任何在跑的测试用 @spec 引用它')
      } finally { f.done() }
    }
    // 写了 skip: false 的照常算在跑；计划中的场景可以挂在选项式待办上
    const running = fixture({ 'test/quorum.test.ts': `// @spec DEMO-QUORUM-001\ntest('在跑', { skip: false }, () => {})\n// @spec DEMO-QUORUM-002\ntest('以后做', { todo: true }, () => {})\n` })
    try { expect(running.run('--write').code).toBe(0) } finally { running.done() }
    for (const dead of ["// it('被注释掉的测试', () => {})", "// test.skip('被注释掉的测试', () => {})", "/* describe('被注释掉的一组', () => {}) */"]) {
      const f = fixture({ 'test/quorum.test.ts': `// @spec DEMO-QUORUM-001\n${dead}\nit('下面无关的测试', () => {})\n` })
      try {
        f.run('--write')
        const r = f.run()
        expect([dead, r.code]).toEqual([dead, 1])
        expect(r.out).toContain('标记下面的测试被注释掉了')
        expect(r.out).toContain('test/quorum.test.ts:1：')
      } finally { f.done() }
    }
  })

  it('配置里的正则写坏、标签下面不是场景 ⇒ 说得清是哪里，不抛异常栈', () => {
    const bad = fixture({ 'spec/spec.config.json': JSON.stringify({ prefix: 'DEMO', tests: [{ dir: 'test', match: '(' }] }) })
    try {
      const r = bad.run()
      expect(r.code).toBe(1)
      expect(r.out).toContain('match 不是合法的正则')
      expect(r.out).not.toContain('SyntaxError')
    } finally { bad.done() }
    const dangling = fixture({ 'spec/quorum.feature': `${FEATURE}\n  @DEMO-QUORUM-003 @已实现\n  规则: 标签写在了规则上面\n` })
    try {
      const r = dangling.run()
      expect(r.code).toBe(1)
      expect(r.out).toContain('下面不是场景')
    } finally { dangling.done() }
  })
})
