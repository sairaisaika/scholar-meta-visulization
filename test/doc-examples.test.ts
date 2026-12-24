/**
 * 文档里的代码与算例照着抄能用：
 *   · 仓库说明（中英两份）的最小例子原样取出来跑（ES 模块与 CommonJS 两种写法）；
 *   · 接入指南里几段示例配上宿主占位后用严格模式做类型检查；
 *   · 接入指南里外部索引的假响应例子原样跑；
 *   · 方法文档与 Wiki 的比例裁决算例，逐个用缺省规则重算；
 *   · 读口对标签长度的两道上限，与接入指南写的一致。
 * 从安装包里跑同一段最小例子的那一半在 `scripts/check-package.mjs`。
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ts from 'typescript'
import * as main from '../src/index'
import * as service from '../src/service'
import * as http from '../src/http'
import * as client from '../src/client'
import * as openalex from '../src/openalex'
import { assessQuorum, DEFAULT_QUORUM_RULE } from '../src/ledger'
import { TAG_MAX_LENGTH } from '../src/tags'

const ROOT = join(__dirname, '..')
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8')
const ENTRIES: Record<string, unknown> = {
  'scholar-meta': main, 'scholar-meta/service': service, 'scholar-meta/http': http, 'scholar-meta/client': client, 'scholar-meta/openalex': openalex,
}

/** 一篇文档里的围栏代码块（语言 + 正文） */
const codeBlocks = (md: string): { lang: string; code: string }[] =>
  [...md.matchAll(/^```([a-z]*)\r?\n([\s\S]*?)^```\s*$/gm)].map((m) => ({ lang: m[1], code: m[2] }))
/** 取含有某段文字的那一个代码块；没有或不止一个都算文档坏了 */
const blockWith = (rel: string, needle: string, lang?: string): string => {
  const hits = codeBlocks(read(rel)).filter((b) => b.code.includes(needle) && (lang === undefined || b.lang === lang))
  expect([rel, needle, hits.length]).toEqual([rel, needle, 1])
  return hits[0].code
}

/**
 * 把一段示例原样跑起来：只把 `scholar-meta…` 的引入指到本仓源码，别的一个字不动。返回它印出来的东西。
 * 示例可以用顶层 await，也可以自己起一个不等结果的 `main()`——所以跑完后再等到它印够 `expectLogs` 行。
 */
async function runExample(code: string, expectLogs: number): Promise<unknown[][]> {
  const js = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText
  const logs: unknown[][] = []
  const fakeConsole = { log: (...a: unknown[]) => { logs.push(a) }, error: (...a: unknown[]) => { logs.push(['error', ...a]) } }
  const fakeRequire = (id: string) => {
    if (!(id in ENTRIES)) throw new Error(`示例引了本包五个入口之外的东西：${id}`)
    return ENTRIES[id]
  }
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (...args: string[]) => (...a: unknown[]) => Promise<void>
  await new AsyncFunction('require', 'console', 'exports', js)(fakeRequire, fakeConsole, {})
  for (let i = 0; i < 200 && logs.length < expectLogs; i++) await new Promise((r) => setTimeout(r, 10))
  return logs
}

describe('仓库说明的最小例子', () => {
  // @spec SMV-HYGIENE-012
  it.each([['README.md', '睡眠'], ['README.en.md', 'sleep']])('%s：ES 模块与 CommonJS 两种写法原样跑，都出视图', async (file) => {
    const esm = blockWith(file, '// first.mjs', 'js')
    const cjsHead = blockWith(file, '// first.cjs', 'js')
    // 例子自己不许连网、不许用宿主占位
    expect(esm).not.toMatch(/\bdb\.|process\.env|openalex/i)
    // CommonJS 的写法＝把开头的 import 换成这几行 require，其余不动（说明里就是这么写的）
    const imports = esm.split('\n').filter((l) => /^import\s/.test(l))
    const requires = cjsHead.split('\n').filter((l) => /^const\s.*=\s*require\(/.test(l))
    expect(imports.length).toBeGreaterThan(0)
    expect(requires.map((l) => /require\('([^']+)'\)/.exec(l)![1])).toEqual(imports.map((l) => /from '([^']+)'/.exec(l)![1]))
    const names = (l: string) => /\{([^}]*)\}/.exec(l)![1].split(',').map((s) => s.trim()).filter(Boolean)
    expect(requires.map(names)).toEqual(imports.map(names))
    const cjs = [...requires, ...esm.split('\n').filter((l) => !/^import\s/.test(l))].join('\n')
    expect(cjs).not.toMatch(/^\s*(import|export)\s/m)
    expect(cjs).not.toMatch(/^await\s|^const .* = await\s/m) // CommonJS 里没有顶层 await

    const fromEsm = await runExample(esm, 2)
    const fromCjs = await runExample(cjs, 2)
    expect(fromCjs).toEqual(fromEsm)
    // 第一行是视图的标题，第二行是这批研究撑得起哪一级的图——都是读者看得见的字，不是「没取到」
    expect(fromEsm).toHaveLength(2)
    for (const line of fromEsm) expect([typeof line[0], String(line[0]).length > 0]).toEqual(['string', true])
    expect(String(fromEsm[0][0])).toMatch(/sleep/i)
  })

  // @spec SMV-HYGIENE-012
  it('两份说明都指到接入指南的最小例子一节，并说了文章行的形状在哪看', () => {
    for (const file of ['README.md', 'README.en.md']) {
      const text = read(file)
      expect([file, /docs\/integration\.md#12-/.test(text), /docs\/integration\.md#1-/.test(text)]).toEqual([file, true, true])
    }
    expect(read('docs/integration.md')).toMatch(/^## 12\. 不连外网的最小例子$/m)
  })
})

describe('接入指南的示例', () => {
  const GUIDE = 'docs/integration.md'
  /** 宿主自己的东西：示例里没定义、要宿主提供的变量，在这里配上占位声明 */
  const SAMPLES: { name: string; needle: string; lang: string; stubs: string }[] = [
    { name: '服务端组件（第 4 节）', needle: 'export async function TagEvidence', lang: 'tsx', stubs: '' },
    { name: '图种菜单的入参（第 4 节）', needle: 'presentChartMenu(counts.data.availability', lang: 'ts', stubs: `
      import type { EvidenceService } from 'scholar-meta/service'
      declare const evidence: EvidenceService; declare const tag: string; declare const locale: string` },
    { name: '社区导出刷新（第 9 节）', needle: 'refreshCommunityExport({ base: EXPORT_BASE', lang: 'ts', stubs: `
      import type { CommunityExportSnapshot, EvidenceRecord } from 'scholar-meta'
      declare const EXPORT_BASE: string
      declare function serverFetch(url: string): Promise<{ ok: boolean; status: number; text(): Promise<string> }>
      declare function sha256(text: string): Promise<string>
      declare function loadSnapshot(): Promise<CommunityExportSnapshot | null>
      declare function saveSnapshot(s: CommunityExportSnapshot): Promise<void>
      declare function log(...a: unknown[]): void
      declare const siteTags: string[]; declare const externalRecords: EvidenceRecord[]; declare const settings: Readonly<Record<string, unknown>>` },
    { name: '研究框架（第 10 节）', needle: 'alignStudyFrames(seed, frames, exp.concepts)', lang: 'ts', stubs: `
      declare const manifest: unknown; declare const shardArrays: unknown[]; declare const concepts: unknown
      declare function modelSuggestionsOf(workId: string): { label: string }[]` },
    { name: '最小例子（第 12 节）', needle: "createMemoryOnsiteSource([", lang: 'ts', stubs: '' },
    { name: '外部索引的假响应（第 12 节）', needle: 'x-ratelimit-credits-used', lang: 'ts', stubs: '' },
  ]

  // @spec SMV-HYGIENE-013
  it('配上宿主的占位后，严格模式下没有类型错误', () => {
    const dir = mkdtempSync(join(tmpdir(), 'smv-doc-examples-'))
    try {
      mkdirSync(join(dir, 'lib'))
      // 第 4 节的服务端组件从宿主自己的模块里拿服务；JSX 只要有最小的类型就能查
      writeFileSync(join(dir, 'lib', 'evidence.server.ts'), `import type { EvidenceService } from 'scholar-meta/service'\nexport declare const evidence: EvidenceService\n`)
      writeFileSync(join(dir, 'jsx.d.ts'), `declare namespace JSX { interface IntrinsicElements { [tag: string]: Record<string, unknown> } interface Element {} interface ElementChildrenAttribute { children: {} } }\ndeclare const React: { createElement(...a: unknown[]): JSX.Element }\n`)
      const files = SAMPLES.map((s, i) => {
        const code = blockWith(GUIDE, s.needle, s.lang)
        const file = join(dir, `sample-${i}.${s.lang}`)
        // 占位声明里的 import 提到最前面，其余接在示例后面（声明会提升，不改示例的任何一行）
        writeFileSync(file, `${code}\n// ── 宿主占位 ──\n${s.stubs}\nexport {}\n`)
        return file
      })
      const src = (f: string) => [join(ROOT, 'src', f)]
      const program = ts.createProgram([...files, join(dir, 'jsx.d.ts')], {
        strict: true, noEmit: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
        lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'], types: [], skipLibCheck: true, jsx: ts.JsxEmit.React, allowImportingTsExtensions: true,
        paths: {
          'scholar-meta': src('index.ts'), 'scholar-meta/service': src('service.ts'), 'scholar-meta/http': src('http.ts'),
          'scholar-meta/client': src('client.ts'), 'scholar-meta/openalex': src('openalex.ts'), '@/lib/*': [join(dir, 'lib', '*')],
        },
      })
      const problems = ts.getPreEmitDiagnostics(program).map((d) => {
        const i = d.file ? files.indexOf(d.file.fileName) : -1
        const where = i >= 0 ? SAMPLES[i].name : d.file?.fileName ?? ''
        const line = d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start).line + 1 : 0
        return `${where}:${line} TS${d.code} ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`
      })
      expect(problems).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 120_000)

  // @spec SMV-HYGIENE-013
  it('示例里不留「结果不成立却接着读值」的写法，也不引用不到的东西', () => {
    const frames = blockWith(GUIDE, 'alignStudyFrames(seed, frames, exp.concepts)', 'ts')
    expect(frames).toMatch(/if \(!read\.ok\) return null/)
    const refresh = blockWith(GUIDE, 'refreshCommunityExport({ base: EXPORT_BASE', 'ts')
    expect(refresh).toMatch(/r\.status === 'updated' && r\.snapshot\b/)
    // 服务端组件那段不再引一个没用上的函数
    const component = blockWith(GUIDE, 'export async function TagEvidence', 'tsx')
    expect(component).not.toMatch(/presentChartMenu/)
  })

  // @spec SMV-SOURCE-013
  it('外部索引的假响应例子原样跑：配上主题、节点、示例、分组计数都拿到，额度按响应头记', async () => {
    const code = blockWith(GUIDE, 'x-ratelimit-credits-used', 'ts')
    const logs = await runExample(code, 6)
    expect(logs.map((l) => l[0])).toEqual(['标签 → 主题', '节点与上级', '示例作品', '分组计数', '今天花掉的额度', '对方出错时'])
    const [resolved, node, works, groups, credits, failed] = logs.map((l) => l.slice(1))
    expect(resolved[0]).toMatchObject({ kind: 'matched', external_id: 'T10985', confidence: 'exact' })
    expect(node).toEqual(['Sleep', ['subfield', 'field', 'domain'], 1])
    expect(works).toEqual([['Example study'], [null]])       // 外部源不带研究设计：恒为 null，不拿出版物形态冒充
    expect(groups).toEqual([2, [{ key: '2024', label: '2024', count: 2 }]])
    expect(credits).toEqual([3])                            // 列表与分组计数各记 1；自动补全与主题实体的头是 0
    // 失败是「这次没问成」：标签解析回 error，不是 no_match；取数回 null，不是空数组
    expect(failed).toEqual([{ kind: 'error' }, null])
  })
})

describe('读口对标签长度的两道上限', () => {
  const handler = http.createEvidenceHandler(service.createEvidenceService({ onsite: service.createMemoryOnsiteSource([]), log: () => {} }))
  const status = async (path: string) => (await handler(new Request(`https://host.example/api/evidence/${path}`))).status
  const q = (s: string) => encodeURIComponent(s)

  // @spec SMV-TAG-006
  it('归一后超过上限回 400；原文 200 以内、归一后不超的照常', async () => {
    expect(TAG_MAX_LENGTH).toBe(100)
    for (const route of ['map?tag=', 'tags/counts?tag=', 'tags/graph?focus=']) {
      expect([route, await status(route + 'a'.repeat(100))]).toEqual([route, 200])
      for (const n of [101, 150, 200]) expect([route, n, await status(route + 'a'.repeat(n))]).toEqual([route, n, 400])
      expect([route, await status(route + q('研'.repeat(100)))]).toEqual([route, 200])
      expect([route, await status(route + q('研'.repeat(101)))]).toEqual([route, 400])
      // 原文 200 个字符、归一后只剩 4 个：收；原文 201 个：不收（先看原文）
      expect([route, await status(route + q('#'.repeat(196) + 'adhd'))]).toEqual([route, 200])
      expect([route, await status(route + q('#'.repeat(197) + 'adhd'))]).toEqual([route, 400])
    }
    const res = await handler(new Request(`https://host.example/api/evidence/map?tag=${'a'.repeat(101)}`))
    expect(await res.json()).toEqual({ error: 'invalid_input' })
  })

  // @spec SMV-TAG-006
  it('接入指南把两道上限都写了，数与代码里的一致', () => {
    const guide = read('docs/integration.md')
    expect(guide).toContain(`原文最长 200 个字符`)
    expect(guide).toContain(`归一后最长 ${TAG_MAX_LENGTH} 个字符`)
    expect(guide).toContain('TAG_MAX_LENGTH')
    expect(read('src/http-routes.ts')).toMatch(/const MAX_TAG = 200\b/)
  })
})

describe('比例裁决的算例', () => {
  const round3 = (x: number | null) => (x === null ? null : Math.round(x * 1000) / 1000)
  /** 「4:1 → [0.709, 1] accepted」这样的算例；区间可以不写 */
  const examples = (text: string) => {
    const line = text.split('\n').find((l) => l.startsWith('算例（'))
    expect(line).toBeDefined()
    return [...line!.matchAll(/(\d+):(\d+) → (?:\[([\d.]+), ([\d.]+)\] )?(pending|accepted|disputed|rejected)/g)]
      .map((m) => ({ add: Number(m[1]), remove: Number(m[2]), low: m[3] === undefined ? null : Number(m[3]), high: m[4] === undefined ? null : Number(m[4]), state: m[5] }))
  }

  // @spec SMV-QUORUM-010
  it.each(['docs/tagging.md', 'docs/wiki/Community-annotation.md'])('%s 的每个算例都是缺省规则算出来的', (file) => {
    const list = examples(read(file))
    expect(list.length).toBeGreaterThanOrEqual(8)
    // 至少各有一个：一个人反对（不入人数）、两个人反对（入人数）
    expect(list.some((e) => e.remove === 1)).toBe(true)
    expect(list.some((e) => e.remove >= 2)).toBe(true)
    for (const e of list) {
      const { state, quorum } = assessQuorum({ add: e.add, remove: e.remove })
      const want = { state: e.state, low: e.low ?? round3(quorum.ci_low), high: e.high ?? round3(quorum.ci_high) }
      expect([`${e.add}:${e.remove}`, { state, low: round3(quorum.ci_low), high: round3(quorum.ci_high) }]).toEqual([`${e.add}:${e.remove}`, want])
      expect([`${e.add}:${e.remove}`, e.low !== null]).toEqual([`${e.add}:${e.remove}`, true]) // 每个算例都写出区间
    }
  })

  // @spec SMV-QUORUM-010
  it('Wiki 里「不同置信度下需要多少人」与实际算出来的相同', () => {
    const line = read('docs/wiki/Community-annotation.md').split('\n').find((l) => l.startsWith('算例（'))!
    const knobs = [...line.matchAll(/(0\.\d+) → (\d+) \/ (\d+)/g)].map((m) => [Number(m[1]), Number(m[2]), Number(m[3])])
    expect(knobs.map((k) => k[0])).toEqual([0.8, 0.9, 0.95])
    expect(line).toContain('有 2 人反对时所需总人数')
    for (const [confidence, unanimous, withTwo] of knobs) {
      const rule = { ...DEFAULT_QUORUM_RULE, confidence }
      const firstAccepted = (remove: number) => {
        for (let add = 1; add < 100; add++) if (assessQuorum({ add, remove }, rule).state === 'accepted') return add + remove
        return null
      }
      expect([confidence, firstAccepted(0), firstAccepted(2)]).toEqual([confidence, unanimous, withTwo])
      // 只有一个人反对时反对票不入人数：要的支持人数与一致同意时一样
      expect([confidence, firstAccepted(1)]).toEqual([confidence, unanimous + 1])
    }
  })
})

describe('图种菜单的例子', () => {
  it('charts.md 里那个例子的注释与实际判出来的一致', () => {
    const block = blockWith('docs/charts.md', 'chartAvailabilityFor({ partition: true, buckets: 4', 'ts')
    const got = main.chartAvailabilityFor({ partition: true, buckets: 4, isYear: false, hasCross: false, hasOverlap: false, onsite_n: 12 })
    const blocker = (kind: string) => got.find((a) => a.kind === kind)!.blocker
    expect(['bar', 'pie', 'waffle', 'treemap', 'lorenz'].map(blocker)).toEqual([null, 'needs_more_onsite', 'needs_more_onsite', 'needs_more_onsite', 'too_few_buckets'])
    expect(block).toMatch(/饼 \/ 华夫 \/ 树图 → needs_more_onsite/)
    expect(block).toMatch(/洛伦兹 → too_few_buckets/)
  })
})
