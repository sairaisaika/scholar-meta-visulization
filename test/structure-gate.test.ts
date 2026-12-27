/**
 * 结构闸自己的测试：喂一个违规的样本目录，闸应当失败。
 * 做法：在临时目录里摆一个只有几个文件的 src/ 和一份预算，让闸去查那个目录（闸脚本的第一个参数是要查的仓根）。
 * 本仓的 src/ 与预算一个字都不动。场景在 spec/readability.feature。
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const repo = resolve(__dirname, '..')
const gate = join(repo, 'scripts', 'check-structure.mjs')
const BUDGET = 'scripts/structure/budget.json'
const dirs: string[] = []
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }) })

type Budget = Partial<{
  wideLines: Record<string, number>
  rules: Record<string, number>
  moved: Record<string, string>
  exceptions: Record<string, unknown>
  /** 这三类改成硬上限之后不许再出现；写在这里只为喂坏样本 */
  functions: Record<string, Record<string, number>>
  files: Record<string, number>
  facades: Record<string, number>
}>
/** 摆一个样本仓：files 是「路径 → 内容」；budget 不给就不放预算文件（等于空预算） */
const sample = (files: Record<string, string>, budget?: Budget) => {
  const root = mkdtempSync(join(tmpdir(), 'structure-gate-'))
  dirs.push(root)
  for (const [file, text] of Object.entries({ ...files, ...(budget ? { [BUDGET]: JSON.stringify(budget) } : {}) })) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), text)
  }
  return root
}
const run = (root: string, ...flags: string[]) => {
  const r = spawnSync('node', [gate, root, ...flags], { encoding: 'utf8' })
  return { status: r.status, out: `${r.stdout}${r.stderr}` }
}
/** 同 run，但指定拿样本仓自己的哪个提交当基线 */
const runAgainst = (root: string, base: string, ...flags: string[]) => {
  const r = spawnSync('node', [gate, root, ...flags], { encoding: 'utf8', env: { ...process.env, STRUCTURE_BASE: base } })
  return { status: r.status, out: `${r.stdout}${r.stderr}` }
}
/** 拿上一个提交当基线 */
const runAgainstHead = (root: string, ...flags: string[]) => runAgainst(root, 'HEAD', ...flags)
/** 把样本目录变成一个 git 仓并提交现状：之后的改动就有「上一版」可比 */
const commit = (root: string) => {
  const git = (...a: string[]) => {
    const r = spawnSync('git', ['-C', root, '-c', 'user.name=sample', '-c', 'user.email=sample@example.invalid', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' })
    if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`)
  }
  git('init', '-q')
  git('add', '-A')
  git('commit', '-q', '--no-verify', '-m', 'sample')
  return root
}
const put = (root: string, file: string, text: string) => writeFileSync(join(root, file), text)
const putBudget = (root: string, budget: Budget) => put(root, BUDGET, JSON.stringify(budget))
const check = (files: Record<string, string>, budget?: Budget) => run(sample(files, budget))
const expectPasses = (r: { status: number | null; out: string }) => {
  expect(r.out).toContain('✅ 结构闸通过')
  expect(r.out).not.toContain('❌')
  expect(r.status).toBe(0)
}
const expectFails = (r: { status: number | null; out: string }, ...messages: string[]) => {
  expect(r.status).toBe(1)
  for (const m of messages) expect(r.out).toContain(m)
  expect(r.out).not.toContain('✅')
}

/** 一个恰好 n 行的函数（声明一行、函数体 n-2 行、收尾一行） */
const fn = (name: string, n: number) => `export function ${name}() {\n${Array.from({ length: n - 2 }, (_, i) => `  void ${i}`).join('\n')}\n}\n`
/** n 行代码 */
const code = (n: number, prefix = 'a') => Array.from({ length: n }, (_, i) => `export const ${prefix}${i} = ${i}`).join('\n') + '\n'
/** 因为性能不拆的登记：原因与基准数据都写了 */
const why = { reason: '拆开后每个元素多建一个对象', benchmark: '整池 800 篇：拆前中位数 786 毫秒，拆后 951 毫秒' }
const hot = (lines: number) => ({ lines, ...why })
const wide = (ch: string, width: number) => `export const w = '${ch.repeat(width - 19)}'\n`

describe('结构闸：喂违规样本，闸失败', () => {
  it('对照：本仓现状通过，预算与实测一致；预算文件在', () => {
    expect(existsSync(join(repo, BUDGET))).toBe(true)
    expectPasses(run(repo))
  })

  it('对照：样本目录里没有 src/ 时失败，不当成干净', () => {
    expectFails(check({ 'readme.txt': 'x' }), '没有 src/ 目录')
  })

  describe('函数行数', () => {
    // @spec SMV-READABILITY-003
    it('90 行的函数不在预算里：失败，点出文件、函数名与行数；80 行的不报', () => {
      const r = check({ 'src/a.ts': fn('tooLong', 90) + fn('justFits', 80) })
      expectFails(r, 'src/a.ts 的函数 tooLong 有 90 行', '上限 80 行')
      expect(r.out).not.toContain('justFits')
    })

    // @spec SMV-READABILITY-003
    it('子目录里的文件也查；赋给变量的箭头函数、类的方法、对象里的函数都按名字点出来', () => {
      const body = Array.from({ length: 88 }, (_, i) => `    void ${i}`).join('\n')
      const r = check({
        'src/sub/b.ts': `export const arrow = () => {\n${body}\n}\nexport class K {\n  method() {\n${body}\n  }\n}\nexport const table = {\n  entry: function () {\n${body}\n  },\n}\n`,
      })
      expectFails(r, 'src/sub/b.ts 的函数 arrow 有 90 行', 'src/sub/b.ts 的函数 K > method 有 90 行', 'src/sub/b.ts 的函数 entry 有 90 行')
    })

    // @spec SMV-READABILITY-003
    it('函数上面的文档注释不算进行数；嵌套的函数各算各的', () => {
      const doc = `/**\n${' * 说明\n'.repeat(30)} */\n`
      expectPasses(check({ 'src/a.ts': doc + fn('documented', 80) }))
      const inner = Array.from({ length: 83 }, (_, i) => `    void ${i}`).join('\n')
      const r = check({ 'src/a.ts': `export function outer() {\n  const inner = () => {\n${inner}\n  }\n  return inner\n}\n` })
      expectFails(r, '函数 outer 有 88 行', '函数 outer > inner 有 85 行')
    })

    // @spec SMV-READABILITY-003
    it('没有欠账清单可记：写进预算的 functions 也不放行', () => {
      const r = check({ 'src/a.ts': fn('legacy', 90) }, { functions: { 'src/a.ts': { legacy: 90 } } })
      expectFails(r, 'src/a.ts 的函数 legacy 有 90 行', '预算里不许再有 functions')
    })
  })

  describe('文件行数', () => {
    // @spec SMV-READABILITY-004
    it('401 行代码的文件不在预算里：失败并点出文件与行数；400 行的通过', () => {
      expectFails(check({ 'src/big.ts': code(401) }), 'src/big.ts 有 401 行代码', '上限 400 行')
      expectPasses(check({ 'src/big.ts': code(400) }))
    })

    // @spec SMV-READABILITY-004
    it('空行与纯注释行不算：400 行代码加 300 行注释与空行，通过', () => {
      expectPasses(check({ 'src/big.ts': `${'// 注释\n\n/* 块\n   注释 */\n'.repeat(75)}${code(400)}` }))
    })

    // @spec SMV-READABILITY-004
    it('契约文件不计入文件行数与行宽，但里面的函数照查', () => {
      expectPasses(check({ 'src/types.ts': code(500) + wide('x', 200) }))
      expectFails(check({ 'src/types.ts': fn('inContract', 90) }), 'src/types.ts 的函数 inContract 有 90 行')
    })
  })

  // @spec SMV-READABILITY-004
  it('超长的文件没有欠账清单可记：写进预算的 files 也不放行', () => {
    expectFails(check({ 'src/big.ts': code(401) }, { files: { 'src/big.ts': 401 } }), 'src/big.ts 有 401 行代码', '预算里不许再有 files')
  })

  // @spec SMV-READABILITY-006
  it.each(['functions', 'files', 'facades'] as const)('预算里留着空的 %s：失败，要删掉；收紧命令会删', (kind) => {
    const root = sample({ 'src/a.ts': code(1) }, { [kind]: {} })
    expectFails(run(root), `预算里不许再有 ${kind}`)
    expect(run(root, '--write').status).toBe(0)
    expect(JSON.parse(readFileSync(join(root, BUDGET), 'utf8'))).not.toHaveProperty(kind)
    expectPasses(run(root))
  })

  describe('行宽', () => {
    // @spec SMV-READABILITY-005
    it('预算之外的文件出现超过 160 列的行：失败并点出文件与行数；恰好 160 列的通过', () => {
      expectFails(check({ 'src/a.ts': wide('x', 161) }), 'src/a.ts 超过 160 列的行有 1 行', '上限 0 行')
      expectPasses(check({ 'src/a.ts': wide('x', 160) }))
    })

    // @spec SMV-READABILITY-005
    it('列宽按字符数算：160 个汉字宽的行通过（按字节算会是四百多）', () => {
      expectPasses(check({ 'src/a.ts': wide('字', 160) }))
      expectFails(check({ 'src/a.ts': wide('字', 161) }), '超过 160 列的行有 1 行')
    })

    // @spec SMV-READABILITY-005
    it('比预算记的多一行：失败', () => {
      const two = wide('x', 170) + wide('y', 170).replace('const w', 'const v')
      expectPasses(check({ 'src/a.ts': two }, { wideLines: { 'src/a.ts': 2 } }))
      expectFails(check({ 'src/a.ts': two }, { wideLines: { 'src/a.ts': 1 } }), 'src/a.ts 超过 160 列的行有 2 行，比预算的 1 多了')
    })
  })

  describe('预算只许变短', () => {
    // @spec SMV-READABILITY-006
    it.each<[string, Record<string, string>, Budget, string]>([
      ['例外里的函数已经拆到上限以内', { 'src/a.ts': fn('legacy', 80) }, { exceptions: { 'src/a.ts#legacy': hot(90) } }, '函数 src/a.ts#legacy 已经达标或不在了，预算的 exceptions 里还留着；把这一条删掉'],
      ['例外里的函数变短了但还超标', { 'src/a.ts': fn('legacy', 85) }, { exceptions: { 'src/a.ts#legacy': hot(90) } }, '函数 src/a.ts#legacy 现在 85 行，预算的 exceptions 还写着 90；改成 85'],
      ['例外里的函数连同文件都不在了', { 'src/b.ts': code(3) }, { exceptions: { 'src/a.ts#legacy': hot(90) } }, '函数 src/a.ts#legacy 已经达标或不在了'],
      ['超宽的行折掉了一行', { 'src/a.ts': wide('x', 170) }, { wideLines: { 'src/a.ts': 2 } }, '超过 160 列的行现在 1 行，预算还写着 2；把预算改成 1'],
      ['重复的规则已经收成一处', { 'src/a.ts': 'export const MIN_N_FOR_SHARE = 30\n' }, { rules: { 'share-threshold': 2 } }, '（share-threshold）现在 1 处，预算还写着 2；把这一条删掉'],
      ['预算里有没登记的规则', { 'src/a.ts': code(1) }, { rules: { 'no-such-rule': 2 } }, '没登记的规则 no-such-rule'],
    ])('%s，预算没跟着改：失败', (_name, files, budget, message) => {
      expectFails(check(files, budget), message, '清单只许变短')
    })

    // @spec SMV-READABILITY-006
    it('收紧命令：删掉已达标的、调小变短了的，改完再查就通过', () => {
      const root = sample(
        { 'src/a.ts': fn('shorter', 85) + fn('done', 40), 'src/w.ts': wide('x', 170) },
        { exceptions: { 'src/a.ts#shorter': hot(90), 'src/a.ts#done': hot(95) }, wideLines: { 'src/w.ts': 2 } },
      )
      expect(run(root).status).toBe(1)
      expect(run(root, '--write')).toMatchObject({ status: 0, out: expect.stringContaining('收紧了 3 处') })
      const after = JSON.parse(readFileSync(join(root, BUDGET), 'utf8'))
      expect(after).toMatchObject({ wideLines: { 'src/w.ts': 1 }, rules: {} })
      expect(after.exceptions).toEqual({ 'src/a.ts#shorter': hot(85) })
      expectPasses(run(root))
    })

    // @spec SMV-READABILITY-006
    it('收紧命令不放宽：实测比预算大或有新的超标项时拒绝写，预算文件一个字不变', () => {
      const root = sample({ 'src/a.ts': fn('grown', 95) + fn('fresh', 90) }, { exceptions: { 'src/a.ts#grown': hot(90) } })
      const before = readFileSync(join(root, BUDGET), 'utf8')
      const r = run(root, '--write')
      expectFails(r, '函数 grown 有 95 行，比登记的 90 多了', '函数 fresh 有 90 行', '不放宽预算')
      expect(readFileSync(join(root, BUDGET), 'utf8')).toBe(before)
    })

    // @spec SMV-READABILITY-009
    it.each<[string, unknown, string]>([
      ['行数写成文字', { wideLines: { 'src/w.ts': 'x' } }, 'wideLines 里 src/w.ts 要写成正整数'],
      ['行数写成对象', { wideLines: { 'src/w.ts': {} } }, 'wideLines 里 src/w.ts 要写成正整数'],
      ['处数写成文字', { rules: { 'share-threshold': 'x' } }, 'rules 里 share-threshold 要写成正整数'],
      ['一整类写成空值', { wideLines: null }, 'wideLines 要写成一个对象'],
      ['例外写成空值', { exceptions: null }, 'exceptions 要写成一个对象'],
      ['搬家写成数组', { moved: [] }, 'moved 要写成一个对象'],
      ['整份是空值', null, '要写成一个对象'],
    ])('预算的值不成样子（%s）：失败并说明，不当成没超', (_name, budget, message) => {
      const root = sample({ 'src/w.ts': wide('x', 170).repeat(9), [BUDGET]: JSON.stringify(budget) })
      const r = run(root)
      expectFails(r, message)
      expect(r.out).not.toContain('TypeError')
    })

    it('预算文件不是 JSON：失败并说明，不当成空预算', () => {
      const root = sample({ 'src/a.ts': code(1), [BUDGET]: '{ 坏的' })
      expectFails(run(root), '读不成 JSON')
    })

    it('第一次量基线：没有预算文件时，--init 按实测新建一份超宽行，随后通过；收紧命令不新建；硬上限的不收进来', () => {
      const root = sample({ 'src/w.ts': wide('x', 170) })
      expect(existsSync(join(root, BUDGET))).toBe(false)
      expectFails(run(root, '--write'), '第一次量基线用 --init')
      expect(existsSync(join(root, BUDGET))).toBe(false)
      expect(run(root, '--init').status).toBe(0)
      expect(JSON.parse(readFileSync(join(root, BUDGET), 'utf8')).wideLines).toEqual({ 'src/w.ts': 1 })
      expectPasses(run(root))
      const long = sample({ 'src/a.ts': fn('legacy', 90) })
      run(long, '--init')
      expectFails(run(long), 'src/a.ts 的函数 legacy 有 90 行')
    })

    // @spec SMV-READABILITY-009
    it('预算已经在：--init 拒绝，预算文件一个字不变', () => {
      const root = sample({ 'src/w.ts': wide('x', 170).repeat(2) }, { wideLines: { 'src/w.ts': 1 } })
      const before = readFileSync(join(root, BUDGET), 'utf8')
      expectFails(run(root, '--init'), '已经在了')
      expect(readFileSync(join(root, BUDGET), 'utf8')).toBe(before)
    })

    // @spec SMV-READABILITY-003
    it('重名的超长函数按先后编号，短的不占号：前面加一个短回调，登记的键不挪位', () => {
      const body = Array.from({ length: 80 }, (_, i) => `    void ${i}`).join('\n')
      const callbacks = `  ;[1].forEach(() => {\n${body}\n  })\n  ;[2].forEach(() => {\n${body}\n  })\n`
      const budget = { exceptions: { 'src/a.ts#outer': hot(166), 'src/a.ts#outer > <匿名>': hot(82), 'src/a.ts#outer > <匿名> #2': hot(82) } }
      expectPasses(check({ 'src/a.ts': `export function outer() {\n${callbacks}}\n` }, budget))
      const shifted = check({ 'src/a.ts': `export function outer() {\n  ;[0].map(() => 1)\n${callbacks}}\n` }, budget)
      expectFails(shifted, '函数 outer 有 167 行，比登记的 166 多了')
      expect(shifted.out).not.toContain('<匿名>')
    })
  })

  describe('因为性能不拆的函数要写明原因与基准数据', () => {
    // @spec SMV-READABILITY-020
    it('行数、原因、基准数据都写了：通过，并报出有几个；没登记的失败', () => {
      const r = check({ 'src/a.ts': fn('hot', 90) }, { exceptions: { 'src/a.ts#hot': hot(90) } })
      expectPasses(r)
      expect(r.out).toContain('因为性能不拆的函数 1 个')
      expectFails(check({ 'src/a.ts': fn('hot', 90) }), 'src/a.ts 的函数 hot 有 90 行')
    })

    // @spec SMV-READABILITY-020
    it.each<[string, unknown, string]>([
      ['没写原因', { lines: 90, benchmark: why.benchmark }, 'src/a.ts#hot 登记为因为性能不拆，却没写原因'],
      ['原因是空白', { ...hot(90), reason: '  ' }, '却没写原因'],
      ['没写基准数据', { lines: 90, reason: why.reason }, '却没写基准数据'],
      ['基准数据里没有数', { ...hot(90), benchmark: '拆开会慢' }, '却没写基准数据'],
      ['没写行数', why, '却没写行数'],
      ['行数不是整数', { ...why, lines: '90' }, '却没写行数'],
      ['登记的是空值', null, '却没写原因'],
    ])('%s：失败并点出是哪个函数；收紧命令也不写', (_name, entry, message) => {
      const root = sample({ 'src/a.ts': fn('hot', 90) }, { exceptions: { 'src/a.ts#hot': entry } })
      expectFails(run(root), 'src/a.ts#hot', message)
      expectFails(run(root, '--write'), message)
    })

    // @spec SMV-READABILITY-020
    it('写明了原因也不许再变长；函数达标了登记要删，收紧命令只删用不着的那一条', () => {
      expectFails(check({ 'src/a.ts': fn('hot', 91) }, { exceptions: { 'src/a.ts#hot': hot(90) } }), '函数 hot 有 91 行，比登记的 90 多了')
      const root = sample({ 'src/a.ts': fn('hot', 90) + fn('cold', 40) }, { exceptions: { 'src/a.ts#hot': hot(90), 'src/a.ts#cold': hot(95) } })
      expect(run(root, '--write').status).toBe(0)
      expect(JSON.parse(readFileSync(join(root, BUDGET), 'utf8')).exceptions).toEqual({ 'src/a.ts#hot': hot(90) })
      expectPasses(run(root))
    })
  })

  describe('预算不许比上一版宽', () => {
    const kept = { exceptions: { 'src/a.ts#legacy': hot(90) }, wideLines: { 'src/w.ts': 3 } }
    const legacy = () => commit(sample({ 'src/a.ts': fn('legacy', 90), 'src/w.ts': wide('x', 170).repeat(3) }, kept))

    // @spec SMV-READABILITY-009
    it('对照：没改过、或只收紧过的预算通过，并说明与哪一版比过', () => {
      const root = legacy()
      const same = runAgainstHead(root)
      expectPasses(same)
      expect(same.out).toContain('预算与基线（HEAD）逐项比过，没有放宽')
      put(root, 'src/a.ts', fn('legacy', 85))
      putBudget(root, { ...kept, exceptions: { 'src/a.ts#legacy': hot(85) } })
      expectPasses(runAgainstHead(root))
      // 没有上一版可比的样本目录照常查，并说明没比
      expect(check({ 'src/a.ts': code(1) }).out).toContain('预算没有与基线比')
    })

    // @spec SMV-READABILITY-009
    it('手改登记把行数调大（代码也跟着变长）⇒ 失败并点出比上一版大了多少', () => {
      const root = legacy()
      put(root, 'src/a.ts', fn('legacy', 95))
      putBudget(root, { ...kept, exceptions: { 'src/a.ts#legacy': hot(95) } })
      expectFails(runAgainstHead(root), '预算的 exceptions 里 src/a.ts#legacy 记着 95 行，比基线（HEAD）的 90 行大', '预算不许放宽')
    })

    // @spec SMV-READABILITY-020
    it('上一版没有的函数，写全了原因与基准数据可以登记；上一版记过的不许变大', () => {
      const root = legacy()
      put(root, 'src/b.ts', fn('fresh', 100))
      putBudget(root, { ...kept, exceptions: { ...kept.exceptions, 'src/b.ts#fresh': hot(100) } })
      expectPasses(runAgainstHead(root))
      putBudget(root, { ...kept, exceptions: { ...kept.exceptions, 'src/b.ts#fresh': { lines: 100, reason: '不想拆' } } })
      expectFails(runAgainstHead(root), 'src/b.ts#fresh 登记为因为性能不拆，却没写基准数据')
    })

    // @spec SMV-READABILITY-020
    it('登记过的函数改名或搬家不能顺带变长：上一版的登记没了、又多出新的，要在 moved 里写明来源', () => {
      const root = legacy()
      const renamed = (n: number, moved?: Record<string, string>): Budget => ({ ...kept, exceptions: { 'src/b.ts#hot': hot(n) }, ...(moved ? { moved } : {}) })
      const from = { 'src/b.ts#hot': 'src/a.ts#legacy' }
      rmSync(join(root, 'src/a.ts'))
      put(root, 'src/b.ts', fn('hot', 200))
      putBudget(root, renamed(200))
      expectFails(runAgainstHead(root), '新登记了 src/b.ts#hot，而基线（HEAD）里的 src/a.ts#legacy 不见了', 'moved')
      putBudget(root, renamed(200, from))
      expectFails(runAgainstHead(root), '记着 200 行，比基线（HEAD）的 90 行大')
      put(root, 'src/b.ts', fn('hot', 90))
      putBudget(root, renamed(90, from))
      expectPasses(runAgainstHead(root))
    })

    // @spec SMV-READABILITY-009
    it('上一版还是旧写法（超长函数记在 functions 里）：拿那里的数比，照样不许变大', () => {
      const root = commit(sample({ 'src/a.ts': fn('legacy', 90) }, { functions: { 'src/a.ts': { legacy: 90 } }, files: {}, facades: {} }))
      putBudget(root, { exceptions: { 'src/a.ts#legacy': hot(90) } })
      expectPasses(runAgainstHead(root))
      put(root, 'src/a.ts', fn('legacy', 91))
      putBudget(root, { exceptions: { 'src/a.ts#legacy': hot(91) } })
      expectFails(runAgainstHead(root), '记着 91 行，比基线（HEAD）的 90 行大')
    })

    // @spec SMV-READABILITY-009
    it.each<[string, Record<string, string>, Budget, string]>([
      ['超宽的行', { 'src/w2.ts': wide('x', 170) }, { wideLines: { 'src/w.ts': 3, 'src/w2.ts': 1 } }, '预算里 src/w2.ts 的超宽行（1 行）在基线（HEAD）里没有'],
      ['不止一处的规则', { 'src/r.ts': 'export const MIN_N_FOR_SHARE = 30\nexport const SMALL_CORPUS = 30\n' }, { rules: { 'share-threshold': 2 } }, '预算的 rules 里的 share-threshold 在基线（HEAD）里没有'],
    ])('手改预算加一条新的%s ⇒ 失败', (_name, files, extra, message) => {
      const root = legacy()
      for (const [file, text] of Object.entries(files)) put(root, file, text)
      putBudget(root, { ...kept, ...extra })
      expectFails(runAgainstHead(root), message)
    })

    // @spec SMV-READABILITY-009
    it('删了预算重新量 ⇒ 查、收紧、新建三条命令都拒绝，预算没有被重建', () => {
      const root = legacy()
      put(root, 'src/a.ts', fn('legacy', 95))
      rmSync(join(root, BUDGET))
      for (const flags of [[], ['--write'], ['--init']]) {
        expectFails(runAgainstHead(root, ...flags), 'git 里记着有')
        expect(existsSync(join(root, BUDGET))).toBe(false)
      }
    })

    // @spec SMV-READABILITY-009
    it('有超宽行的文件搬家登记「新 → 旧」：不比旧的多就通过，多了或没登记就失败；达标后登记也要删', () => {
      const root = legacy()
      const budget = (n: number, moved?: Record<string, string>): Budget => ({ ...kept, wideLines: n ? { 'src/w2.ts': n } : {}, ...(moved ? { moved } : {}) })
      const moved = { 'src/w2.ts': 'src/w.ts' }
      rmSync(join(root, 'src/w.ts'))
      put(root, 'src/w2.ts', wide('x', 170).repeat(3))
      putBudget(root, budget(3))
      expectFails(runAgainstHead(root), '预算里 src/w2.ts 的超宽行（3 行）在基线（HEAD）里没有', 'moved 里登记')
      putBudget(root, budget(3, moved))
      expectPasses(runAgainstHead(root))
      put(root, 'src/w2.ts', wide('x', 170).repeat(4))
      putBudget(root, budget(4, moved))
      expectFails(runAgainstHead(root), '超宽行合计 4 行，比基线（HEAD）的 src/w.ts（3 行）多')
      // 长行都折短了：预算里那一条与搬家登记都要删，收紧命令一并删
      put(root, 'src/w2.ts', code(1))
      putBudget(root, budget(3, moved))
      expect(runAgainstHead(root).status).toBe(1)
      expect(runAgainstHead(root, '--write').status).toBe(0)
      expect(JSON.parse(readFileSync(join(root, BUDGET), 'utf8'))).not.toHaveProperty('moved')
      putBudget(root, budget(0, moved))
      expectFails(runAgainstHead(root), 'moved 里登记了 src/w2.ts，可预算里已经没有这一条')
    })

    // @spec SMV-READABILITY-009
    it('一个文件拆成两个：超宽的行合起来不许比原来多', () => {
      const root = legacy()
      const moved = { 'src/w2.ts': 'src/w.ts' }
      put(root, 'src/w.ts', wide('x', 170).repeat(2))
      put(root, 'src/w2.ts', wide('x', 170))
      putBudget(root, { ...kept, wideLines: { 'src/w.ts': 2, 'src/w2.ts': 1 }, moved })
      expectPasses(runAgainstHead(root))
      put(root, 'src/w2.ts', wide('x', 170).repeat(2))
      putBudget(root, { ...kept, wideLines: { 'src/w.ts': 2, 'src/w2.ts': 2 }, moved })
      expectFails(runAgainstHead(root), '超宽行合计 4 行，比基线（HEAD）的 src/w.ts（3 行）多')
    })
  })

  describe('推上主干之后也拦得住', () => {
    const git = (root: string, ...a: string[]) => spawnSync('git', ['-C', root, ...a], { encoding: 'utf8' }).stdout.trim()

    // @spec SMV-READABILITY-024
    it('一次推送把预算改大：与刚推上去的提交比看不出来，与推送前的提交比就失败', () => {
      const root = commit(sample({ 'src/w.ts': wide('x', 170) }, { wideLines: { 'src/w.ts': 1 } }))
      const before = git(root, 'rev-parse', 'HEAD')
      put(root, 'src/w.ts', wide('x', 170).repeat(2))
      putBudget(root, { wideLines: { 'src/w.ts': 2 } })
      commit(root)
      expectPasses(runAgainst(root, 'HEAD'))
      expectFails(runAgainst(root, before), '超宽行合计 2 行', '预算不许放宽')
      // 新建分支的第一次推送没有「推送前」（一串 0）：跳过并说明，不当成失败
      expect(runAgainst(root, '0'.repeat(40)).out).toContain('预算没有与基线比（取不到基线提交')
    })

    // @spec SMV-READABILITY-024
    it('放宽之后不修、再推一个无关提交：拿最近一次检查通过的提交比，照样失败', () => {
      const root = commit(sample({ 'src/w.ts': wide('x', 170) }, { wideLines: { 'src/w.ts': 1 } }))
      const lastGreen = git(root, 'rev-parse', 'HEAD')
      put(root, 'src/w.ts', wide('x', 170).repeat(2))
      putBudget(root, { wideLines: { 'src/w.ts': 2 } })
      commit(root)
      const red = git(root, 'rev-parse', 'HEAD')
      put(root, 'src/b.ts', code(1))
      commit(root)
      expectPasses(runAgainst(root, red)) // 只与上一次推送比就漏了，所以工作流不能用它
      expectFails(runAgainst(root, lastGreen), '超宽行合计 2 行', '预算不许放宽')
    })

    // @spec SMV-READABILITY-024
    it('工作流检出全部历史；推送拿最近一次检查通过的提交、取不到才用推送前的，PR 拿它的基线提交，交给闸', () => {
      const workflow = readFileSync(join(repo, '.github', 'workflows', 'check.yml'), 'utf8').replace(/^\s*#.*$/gm, '')
      expect(workflow).toMatch(/uses: actions\/checkout@\S+\s+with:\s+fetch-depth: 0\s/)
      expect(workflow).toMatch(/permissions:\s+contents: read\s+actions: read/)
      expect(workflow).toMatch(/gh run list --workflow check\.yml --branch main --event push --status success --limit 1 --json headSha/)
      expect(workflow).toContain('echo "STRUCTURE_BASE=${green:-$BEFORE}" >> "$GITHUB_ENV"')
      expect(workflow).toContain('BEFORE: ${{ github.event.pull_request.base.sha || github.event.before }}')
      expect(workflow.indexOf('STRUCTURE_BASE=')).toBeLessThan(workflow.indexOf('- run: pnpm check'))
    })
  })

  describe('同一规则只定义一处', () => {
    // @spec SMV-READABILITY-007
    it.each<[string, Record<string, string>, string[]]>([
      ['比例的最小分母写了两份', { 'src/stats.ts': 'export const MIN_N_FOR_SHARE = 30\n', 'src/corpus.ts': 'export const SMALL_CORPUS = 30\n' },
        ['（share-threshold）只许定义一处，现在有 2 处', 'src/corpus.ts:1', 'src/stats.ts:1']],
      ['「谁更晚」写了两份', { 'src/ledger.ts': 'const later = (a: number, b: number) => a > b\nexport const x = later(1, 2)\n', 'src/sub/c.ts': '\nfunction later(a: number, b: number) { return a > b }\nexport const y = later(1, 2)\n' },
        ['（latest-order）只许定义一处，现在有 2 处', 'src/ledger.ts:1', 'src/sub/c.ts:2']],
      ['「人怎么拼成键」写了两份', { 'src/ledger.ts': "const actorKey = (a: string) => a\nexport const x = actorKey('a')\n", 'src/c.ts': "const actorKey = (a: string) => a\nexport const y = actorKey('b')\n" },
        ['（actor-key）只许定义一处，现在有 2 处']],
      ['「记录太少」在两处判', { 'src/a.ts': "export const f = (n: number) => (n < 30 ? ['small_corpus'] : [])\n", 'src/b.ts': "export const g = (n: number) => (n < 30 ? ['small_corpus'] : [])\n" },
        ['（small-corpus-caveat）只许定义一处，现在有 2 处']],
      ['读口路径的字面量出现在两个文件里', { 'src/http.ts': "export const R = {\n  map: '/map',\n  counts: '/counts',\n} as const\n", 'src/client.ts': "export const C = {\n  map: '/map',\n} as const\n" },
        ['（route-paths）只许定义一处，现在有 2 个文件', 'src/client.ts、src/http.ts']],
      ['外部节点编号的格式写了两份', { 'src/service.ts': 'export const A = /^T\\d{1,12}$/\n', 'src/openalex.ts': 'export const B = /^T\\d+$/\n' },
        ['（node-id-shape）只许定义一处，现在有 2 处']],
    ])('%s：失败并点出各在哪里', (_name, files, messages) => {
      expectFails(check(files), ...messages)
    })

    // @spec SMV-READABILITY-007
    it('只有一处定义、别处只是引用：通过；注释里提到不算；同一个文件里的多条路径算一处', () => {
      expectPasses(check({
        'src/stats.ts': 'export const MIN_N_FOR_SHARE = 30\n',
        'src/corpus.ts': "import { MIN_N_FOR_SHARE } from './stats'\n// 旧写法：const SMALL_CORPUS = 30\nexport const SMALL_CORPUS = MIN_N_FOR_SHARE\n",
        'src/routes.ts': "export const R = {\n  map: '/map',\n  counts: '/counts',\n  graph: '/tags/graph',\n} as const\n",
        'src/c.ts': "/* const later = 1; map: '/map' */\nexport const c = 1\n",
      }))
    })

    // @spec SMV-READABILITY-007
    it('预算里登记了两处：两处时通过，出现第三处就失败', () => {
      const two = { 'src/a.ts': 'export const MIN_N_FOR_SHARE = 30\n', 'src/b.ts': 'export const SMALL_CORPUS = 30\n' }
      expectPasses(check(two, { rules: { 'share-threshold': 2 } }))
      expectFails(check({ ...two, 'src/c.ts': 'const SMALL_CORPUS = 30\nexport const c = SMALL_CORPUS\n' }, { rules: { 'share-threshold': 2 } }), '现在有 3 处（预算 2）')
    })
  })

  describe('读口路径的字面量只许写在路由表文件里', () => {
    const table = "export const R = {\n  map: '/map',\n  counts: '/counts',\n} as const\n"

    // @spec SMV-READABILITY-016
    it.each([['服务端读口', 'src/http.ts'], ['客户端', 'src/client.ts'], ['子目录里同名的文件', 'src/sub/routes.ts']])(
      '全仓只有一处，但写在%s里：失败并点出文件', (_name, file) => {
        const r = check({ [file]: table })
        expectFails(r, `（route-paths）只许写在 src/routes.ts，现在还出现在：${file}`)
        expect(r.out).not.toContain('只许定义一处')
      })

    // @spec SMV-READABILITY-016
    it.each([
      ['同一行写完的对象', "export const X = { map: '/map', counts: '/counts' }\n"],
      ['只有一个键、写在一行里', "export const X = { graph: '/tags/graph' }\n"],
      ['双引号', 'export const X = {\n  map: "/map",\n}\n'],
      ['反引号', 'export const X = { map: `/map` }\n'],
      ['行尾跟着别的东西', "export const X = {\n  map: '/map', // 抄的\n  counts: '/counts' as const,\n}\n"],
    ])('别的文件里换一种写法（%s）：一样失败', (_name, source) => {
      expectFails(check({ 'src/routes.ts': table, 'src/guards.ts': source }), '只许写在 src/routes.ts，现在还出现在：src/guards.ts（这一条没有预算）')
      expectFails(check({ 'src/guards.ts': source }), '（route-paths）只许写在 src/routes.ts，现在还出现在：src/guards.ts')
    })

    // @spec SMV-READABILITY-016
    it.each([
      ['单引号', "export const isMap = (p: string) => p === '/map'\n"],
      ['双引号', 'export const paths = ["/counts"]\n'],
      ['反引号，前面接着挂载前缀', 'export const url = (base: string) => `${base}/map`\n'],
      ['后面跟着查询参数', 'export const url = (base: string, q: string) => `${base}/map?${q}`\n'],
      ['前缀分成几段、后面直接接查询', 'export const url = (a: string, b: string, q: string) => `${a}${b}/map${q}`\n'],
      ['引号里直接跟查询参数', "export const url = (q: string) => '/counts?' + q\n"],
    ])('不是某个键的值、直接当字符串写（%s）：失败并点出文件', (_name, source) => {
      expectFails(check({ 'src/routes.ts': table, 'src/guards.ts': source }), '（route-paths）只许写在 src/routes.ts，现在还出现在：src/guards.ts（这一条没有预算）')
    })

    // @spec SMV-READABILITY-016
    it('路由表换了写法、一条路径都读不出来：失败并说明，不当成没有路径要查', () => {
      expectFails(check({ 'src/routes.ts': "export const MAP = '/map'\n", 'src/a.ts': 'export const url = (b: string) => `${b}/map`\n' }), 'src/routes.ts 里一条路径都没读出来')
    })

    // @spec SMV-READABILITY-016
    it('说明文字里顺带提到、更长的路径里含有它、注释里写着：都不算', () => {
      expectPasses(check({
        'src/routes.ts': table,
        'src/a.ts': "// 读口是 '/map'\nexport const help = '图谱走 /map 这条读口'\nexport const other = ['/map/tiles', '/api/map', `${help}/x/map`, '/mapping']\n",
      }))
    })

    // @spec SMV-READABILITY-016
    it('不是某个键的值的路径字符串（缺省的挂载前缀之类）、不以斜杠开头的值：不归这条管', () => {
      expectPasses(check({
        'src/routes.ts': table,
        'src/http.ts': "export const base = (p?: string) => p ?? '/api/evidence'\nexport const gate = { map: 'http.route.map', pattern: /^\\/topics\\/T\\d+$/ }\n",
      }))
    })

    // @spec SMV-READABILITY-016
    it('路由表文件里有，别处又抄了一份：两条都报；预算登记了两处也不放行', () => {
      const files = { 'src/routes.ts': table, 'src/client.ts': table }
      expectFails(check(files), '（route-paths）只许定义一处，现在有 2 个文件', '只许写在 src/routes.ts，现在还出现在：src/client.ts（这一条没有预算）')
      const r = check(files, { rules: { 'route-paths': 2 } })
      expectFails(r, '只许写在 src/routes.ts，现在还出现在：src/client.ts')
      expect(r.out).not.toContain('只许定义一处')
    })

    // @spec SMV-READABILITY-016
    it('只在路由表文件里写、别处引用：通过；别的规则不受「只许写在哪」影响', () => {
      expectPasses(check({
        'src/routes.ts': table,
        'src/http.ts': "import { R } from './routes'\nexport const paths = [R.map, R.counts]\nexport const other = { name: 'map', path: R.map }\n",
        'src/stats.ts': 'export const MIN_N_FOR_SHARE = 30\n',
      }))
    })
  })

  describe('引用不成环（只引类型的也算）', () => {
    // @spec SMV-READABILITY-012
    it('甲运行时引乙、乙只引甲的类型：失败并印出这个环', () => {
      expectFails(check({
        'src/a.ts': "import { b } from './b'\nexport interface A { n: number }\nexport const a = b\n",
        'src/b.ts': "import type { A } from './a'\nexport const b: A = { n: 1 }\n",
      }), 'src/ 里有循环引用（只引类型的也算）：src/a.ts → src/b.ts → src/a.ts')
    })

    // @spec SMV-READABILITY-012
    it.each<[string, Record<string, string>, string]>([
      ['两边都只引类型', {
        'src/a.ts': "import type { B } from './b'\nexport interface A { b?: B }\n",
        'src/b.ts': "import { type A } from './a'\nexport interface B { a?: A }\n",
      }, 'src/a.ts → src/b.ts → src/a.ts'],
      ['环绕过子目录，其中一条边是只转出类型', {
        'src/a.ts': "import { c } from './sub/c'\nexport interface A { n: number }\nexport const a = c\n",
        'src/sub/c.ts': "import { b } from '../b'\nexport const c = b\n",
        'src/b.ts': "export type { A } from './a'\nexport const b = 1\n",
      }, 'src/a.ts → src/sub/c.ts → src/b.ts → src/a.ts'],
      ['类型写成 import(…) 的形式', {
        'src/a.ts': "import { b } from './b'\nexport interface A { n: number }\nexport const a = b\n",
        'src/b.ts': "export const b: import('./a').A = { n: 1 }\n",
      }, 'src/a.ts → src/b.ts → src/a.ts'],
    ])('%s：同样失败', (_name, files, cycle) => {
      expectFails(check(files), '循环引用（只引类型的也算）', cycle)
    })

    // @spec SMV-READABILITY-012
    it('对照：共用的类型放进第三个文件，两边都引它：通过；注释与字符串里的路径不算', () => {
      expectPasses(check({
        'src/types-shared.ts': 'export interface A { n: number }\n',
        'src/a.ts': "import { b } from './b'\nimport type { A } from './types-shared'\n// import type { X } from './b'\nexport const a: A = b\n",
        'src/b.ts': "import type { A } from './types-shared'\nexport const note = \"import './a'\"\nexport const b: A = { n: 1 }\n",
      }))
    })

    // @spec SMV-READABILITY-012
    it('没有欠账清单可记：预算里写什么都不放行', () => {
      const files = {
        'src/a.ts': "import { b } from './b'\nexport interface A { n: number }\nexport const a = b\n",
        'src/b.ts': "import type { A } from './a'\nexport const b: A = { n: 1 }\n",
      }
      expectFails(check(files, { rules: { 'import-cycles': 1 } }), '循环引用（只引类型的也算）')
    })

    // @spec SMV-READABILITY-012
    it('引到 src/ 外面或包名的不管；解析不到的相对路径不当成一条边', () => {
      expectPasses(check({
        'src/a.ts': "import ts from 'typescript'\nimport type { X } from './missing'\nexport const a = 1\nexport type Y = X | typeof ts\n",
      }))
    })
  })

  describe('门面文件', () => {
    const leaf = { 'src/a.ts': 'export const a0 = 0\nexport type T = number\n' }
    // @spec SMV-READABILITY-008
    it('只有逐名转出（值与类型都行）：通过', () => {
      expectPasses(check({ ...leaf, 'src/present.ts': "// 门面\nexport { a0 } from './a'\nexport type { T } from './a'\n" }))
    })

    // @spec SMV-READABILITY-008
    it.each<[string, string]>([
      ['里面有声明', "export { a0 } from './a'\nexport const extra = 1\n"],
      ['把别处的名字不点名地整个转出', "export * from './a'\n"],
      ['整个转出成一个名字空间', "export * as all from './a'\n"],
      ['先引入再转出', "import { a0 } from './a'\nexport { a0 }\n"],
    ])('门面文件%s：失败并点出文件', (_name, text) => {
      expectFails(check({ ...leaf, 'src/present.ts': text }), '门面文件 src/present.ts 里只许有 export { … } from')
    })

    // @spec SMV-READABILITY-008
    it('没有欠账清单可记：写进预算的 facades 也不放行；不是门面的文件里有声明不管', () => {
      const r = check({ ...leaf, 'src/present.ts': 'export const stillBig = 1\n' }, { facades: { 'src/present.ts': 1 } })
      expectFails(r, '门面文件 src/present.ts 里只许有 export { … } from，现在有 1 条别的语句', '预算里不许再有 facades')
      expectPasses(check(leaf))
    })
  })

  describe('词典分片', () => {
    const pair = (name: string, zh = "{ a: '甲' }", en = "{ a: 'A' }") => `export const ${name} = {\n  zh: ${zh},\n  en: ${en},\n}\n`
    // @spec SMV-READABILITY-011
    it('每一片都是中文在上、英文紧跟在下：通过；一个文件放几片也行，不导出的常量不管', () => {
      expectPasses(check({
        'src/messages/catalog.ts': 'export type Locale = \'zh\' | \'en\'\n',
        // shared 是本文件里写成对象的常量：两种语言的值仍在这一个文件里；`import type` 不算引别的文件
        'src/messages/sections/a.ts': `import type { Locale } from '../catalog'\nconst shared = { x: '1' }\n${pair('one')}${pair('two', 'shared', 'shared')}export type L = Locale\n`,
        'src/messages/text/b.ts': pair('bText'),
      }))
    })

    // @spec SMV-READABILITY-011
    it.each<[string, string]>([
      ['只写了中文', "export const one = {\n  zh: { a: '甲' },\n}\n"],
      ['只写了英文', "export const one = {\n  en: { a: 'A' },\n}\n"],
      ['英文在上、中文在下', "export const one = {\n  en: { a: 'A' },\n  zh: { a: '甲' },\n}\n"],
      ['两种语言之间隔着别的键', "export const one = {\n  zh: { a: '甲' },\n  note: 'x',\n  en: { a: 'A' },\n}\n"],
      ['导出的不是一对中英', "export const one = { a: '甲' }\n"],
      ['把两种语言分成两个导出', "export const oneZh = { a: '甲' }\nexport const oneEn = { a: 'A' }\n"],
      ['什么都没导出', "const one = {\n  zh: { a: '甲' },\n  en: { a: 'A' },\n}\nvoid one\n"],
      ['导出的是函数', "export function one() {\n  return { zh: {}, en: {} }\n}\n"],
    ])('一片%s：失败并点出文件', (_name, text) => {
      expectFails(check({ 'src/messages/sections/a.ts': text }), '词典分片 src/messages/sections/a.ts')
      expectFails(check({ 'src/messages/text/a.ts': text }), '词典分片 src/messages/text/a.ts')
    })

    // @spec SMV-READABILITY-011
    it.each<[string, string, string]>([
      ['从别的文件引进来的名字', "import { oneZh } from '../zhonly'\nimport { oneEn } from '../enonly'\n", pair('one', 'oneZh', 'oneEn')],
      ['从别的文件引进来的名字（只有一种语言是引的）', "import { oneEn } from '../enonly'\n", pair('one', "{ a: '甲' }", 'oneEn')],
      ['从别的文件整个引进来的命名空间上的属性', "import * as zhonly from '../zhonly'\n", pair('one', 'zhonly.one', "{ a: 'A' }")],
      ['本文件里转了一手的引进来的名字', "import { oneZh } from '../zhonly'\nconst mine = oneZh\n", pair('one', 'mine', "{ a: 'A' }")],
      ['本文件里没声明的名字', '', pair('one', 'nowhere', "{ a: 'A' }")],
      ['函数调用的结果', "const load = () => ({ a: '甲' })\n", pair('one', 'load()', "{ a: 'A' }")],
    ])('一片的值是%s：失败并点出文件', (_name, head, body) => {
      const others = { 'src/messages/zhonly.ts': "export const oneZh = { a: '甲' }\nexport const one = oneZh\n", 'src/messages/enonly.ts': "export const oneEn = { a: 'A' }\n" }
      expectFails(check({ ...others, 'src/messages/sections/a.ts': head + body }), '词典分片 src/messages/sections/a.ts')
      expectFails(check({ ...others, 'src/messages/text/a.ts': head + body }), '词典分片 src/messages/text/a.ts')
    })

    // @spec SMV-READABILITY-011
    it('一片里有运行时的 import：失败，哪怕 zh 与 en 都直接写成对象', () => {
      const r = check({ 'src/messages/other.ts': 'export const x = 1\n', 'src/messages/sections/a.ts': `import { x } from '../other'\n${pair('one')}void x\n` })
      expectFails(r, '词典分片 src/messages/sections/a.ts：除了 `import type` 不许引别的文件')
    })

    // @spec SMV-READABILITY-011
    it('词典目录里的文件代码行超过 250：失败并点出文件与行数；恰好 250 行通过，空行与注释不算', () => {
      const body = (n: number) => `export const one = {\n  zh: {\n${Array.from({ length: n }, (_, i) => `    k${i}: '甲',`).join('\n')}\n  },\n  // 注释不算\n\n  en: {},\n}\n`
      expectPasses(check({ 'src/messages/sections/a.ts': body(245) }))
      expectFails(check({ 'src/messages/sections/a.ts': body(246) }), 'src/messages/sections/a.ts 有 251 行代码，词典目录里每个文件上限 250 行')
      expectFails(check({ 'src/messages/catalog.ts': code(251) }), 'src/messages/catalog.ts 有 251 行代码，词典目录里每个文件上限 250 行')
      expectPasses(check({ 'src/messages/catalog.ts': code(250) }))
    })

    // @spec SMV-READABILITY-011
    it('没有欠账清单可记：写进预算的 files 也不放行', () => {
      const r = check({ 'src/messages/catalog.ts': code(251) }, { files: { 'src/messages/catalog.ts': 251 } })
      expectFails(r, 'src/messages/catalog.ts 有 251 行代码，词典目录里每个文件上限 250 行')
    })

    // @spec SMV-READABILITY-011
    it('词典目录外面的文件不受这一条管', () => {
      expectPasses(check({ 'src/other/a.ts': "export const one = { a: '甲' }\n", 'src/b.ts': code(300) }))
    })
  })
})
