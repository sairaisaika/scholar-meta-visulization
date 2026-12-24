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
  functions: Record<string, Record<string, number>>
  files: Record<string, number>
  wideLines: Record<string, number>
  facades: string[]
  rules: Record<string, number>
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
const wide = (ch: string, width: number) => `export const w = '${ch.repeat(width - 19)}'\n`

describe('结构闸：喂违规样本，闸失败', () => {
  it('对照：本仓现状通过，预算与实测一致', () => {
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
    it('预算里登记过的超长函数：行数与预算相同时通过，比预算多一行就失败', () => {
      expectPasses(check({ 'src/a.ts': fn('legacy', 90) }, { functions: { 'src/a.ts': { legacy: 90 } } }))
      expectFails(check({ 'src/a.ts': fn('legacy', 91) }, { functions: { 'src/a.ts': { legacy: 90 } } }), '函数 legacy 有 91 行，比预算的 90 多了')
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
      ['函数已经拆到上限以内', { 'src/a.ts': fn('legacy', 80) }, { functions: { 'src/a.ts': { legacy: 90 } } }, '函数 legacy 已经达标或不在了，预算里还留着 90；把这一条删掉'],
      ['函数变短了但还超标', { 'src/a.ts': fn('legacy', 85) }, { functions: { 'src/a.ts': { legacy: 90 } } }, '函数 legacy 现在 85 行，预算还写着 90；把预算改成 85'],
      ['函数连同文件都不在了', { 'src/b.ts': code(3) }, { functions: { 'src/a.ts': { legacy: 90 } } }, 'src/a.ts 的函数 legacy 已经达标或不在了'],
      ['文件已经拆到上限以内', { 'src/big.ts': code(400) }, { files: { 'src/big.ts': 450 } }, 'src/big.ts 已经达标或不在了，预算里还留着 450'],
      ['文件变小了但还超标', { 'src/big.ts': code(420) }, { files: { 'src/big.ts': 450 } }, 'src/big.ts 现在 420 行代码，预算还写着 450；把预算改成 420'],
      ['超宽的行折掉了一行', { 'src/a.ts': wide('x', 170) }, { wideLines: { 'src/a.ts': 2 } }, '超过 160 列的行现在 1 行，预算还写着 2；把预算改成 1'],
      ['重复的规则已经收成一处', { 'src/a.ts': 'export const MIN_N_FOR_SHARE = 30\n' }, { rules: { 'share-threshold': 2 } }, '（share-threshold）现在 1 处，预算还写着 2；把这一条删掉'],
      ['门面已经只剩逐名转出', { 'src/present.ts': "export { a0 } from './a'\n", 'src/a.ts': code(1) }, { facades: ['src/present.ts'] }, '门面文件 src/present.ts 已经只剩逐名转出或不在了'],
      ['预算里有没登记的规则', { 'src/a.ts': code(1) }, { rules: { 'no-such-rule': 2 } }, '没登记的规则 no-such-rule'],
    ])('%s，预算没跟着改：失败', (_name, files, budget, message) => {
      expectFails(check(files, budget), message, '清单只许变短')
    })

    // @spec SMV-READABILITY-006
    it('收紧命令：删掉已达标的、调小变短了的，改完再查就通过', () => {
      const root = sample(
        { 'src/a.ts': fn('shorter', 85) + fn('done', 40), 'src/big.ts': code(400) },
        { functions: { 'src/a.ts': { shorter: 90, done: 95 } }, files: { 'src/big.ts': 450 } },
      )
      expect(run(root).status).toBe(1)
      expect(run(root, '--write')).toMatchObject({ status: 0, out: expect.stringContaining('收紧了 3 处') })
      const after = JSON.parse(readFileSync(join(root, BUDGET), 'utf8'))
      expect(after).toMatchObject({ functions: { 'src/a.ts': { shorter: 85 } }, files: {}, wideLines: {}, facades: [], rules: {} })
      expect(after.functions['src/a.ts']).toEqual({ shorter: 85 })
      expectPasses(run(root))
    })

    // @spec SMV-READABILITY-006
    it('收紧命令不放宽：实测比预算大或有新的超标项时拒绝写，预算文件一个字不变', () => {
      const root = sample({ 'src/a.ts': fn('grown', 95) + fn('fresh', 90) }, { functions: { 'src/a.ts': { grown: 90 } } })
      const before = readFileSync(join(root, BUDGET), 'utf8')
      const r = run(root, '--write')
      expectFails(r, '函数 grown 有 95 行，比预算的 90 多了', '函数 fresh 有 90 行', '不放宽预算')
      expect(readFileSync(join(root, BUDGET), 'utf8')).toBe(before)
    })

    it('预算文件不是 JSON：失败并说明，不当成空预算', () => {
      const root = sample({ 'src/a.ts': code(1), [BUDGET]: '{ 坏的' })
      expectFails(run(root), '读不成 JSON')
    })

    it('第一次量基线：没有预算文件时，写命令按实测新建一份，随后通过', () => {
      const root = sample({ 'src/a.ts': fn('legacy', 90) })
      expect(existsSync(join(root, BUDGET))).toBe(false)
      expect(run(root, '--write').status).toBe(0)
      expect(JSON.parse(readFileSync(join(root, BUDGET), 'utf8')).functions).toEqual({ 'src/a.ts': { legacy: 90 } })
      expectPasses(run(root))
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
    it('还没拆的门面登记在预算里：通过；不是门面的文件里有声明不管', () => {
      expectPasses(check({ ...leaf, 'src/present.ts': 'export const stillBig = 1\n' }, { facades: ['src/present.ts'] }))
      expectPasses(check(leaf))
    })
  })
})
