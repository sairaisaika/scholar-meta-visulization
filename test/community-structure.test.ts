/**
 * 社区模块拆开之后在结构上的承诺：
 *   ① 清单、作品、裁决各有一张读取表：契约里加了字段而表里没写怎么读，真的编一遍，类型检查失败；
 *   ② 读取表的先后就是读出来的对象里键的先后（宿主把它存成 JSON），可选字段没有就不出现，读法说整条不要就不再往下读；
 *   ③ 一个标注对象的裁决是六个有名字的函数，主函数按固定的顺序逐个调；
 *   ④ `src/community.ts` 只做逐名转出，五件事各在自己的文件里，共用的小件不回头引它们。
 */
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import ts from 'typescript'
import { readCommunityExport } from '../src/community'
import { fieldReader, readManifest, type FieldReaders } from '../src/community-export'
import { EVIDENCE_CONTRACT_VERSION } from '../src/types'

const repo = resolve(__dirname, '..')
const sourceOf = (file: string) => readFileSync(join(repo, 'src', file), 'utf8')
const parse = (file: string) => ts.createSourceFile(file, sourceOf(file), ts.ScriptTarget.Latest, true)

/**
 * 场景要的是「类型检查失败」，所以真的编一遍：把契约文件在内存里换成多了一个字段的版本（磁盘上的文件不动），
 * 用 `src/` 自己的编译选项查读取表所在的那个文件。
 */
// @spec SMV-READABILITY-017
describe('给社区导出的类型加了字段却没写怎么读：类型检查失败', () => {
  const typesFile = join(repo, 'src', 'types.ts')
  const exportFile = join(repo, 'src', 'community-export.ts')
  const types = readFileSync(typesFile, 'utf8')
  const config = ts.parseJsonConfigFileContent(ts.readConfigFile(join(repo, 'tsconfig.src.json'), ts.sys.readFile).config, ts.sys, repo)
  /** 用给定的契约正文查读取表那个文件的类型，回报错文字 */
  const diagnose = (typesText: string): string[] => {
    const host = ts.createCompilerHost(config.options)
    const read = host.readFile.bind(host)
    const same = (file: string) => resolve(file) === typesFile
    host.readFile = (file) => (same(file) ? typesText : read(file))
    const getSourceFile = host.getSourceFile.bind(host)
    host.getSourceFile = (file, languageVersion, ...rest) =>
      (same(file) ? ts.createSourceFile(file, typesText, languageVersion, true) : getSourceFile(file, languageVersion, ...rest))
    const program = ts.createProgram({ rootNames: [exportFile], options: config.options, host })
    return ts.getPreEmitDiagnostics(program)
      .filter((d) => d.file && resolve(d.file.fileName) === exportFile)
      .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))
  }
  /** 在某个接口的开头加一行字段；接口的那一行在契约里恰好出现一次，换错了地方这里先红 */
  const withField = (iface: string, field: string) => {
    const head = `export interface ${iface} {\n`
    expect(types.split(head).length - 1).toBe(1)
    return types.replace(head, `${head}  ${field}\n`)
  }

  it('对照：契约原样时，读取表那个文件没有类型错误', () => {
    expect(diagnose(types)).toEqual([])
  })

  it.each([
    ['清单', 'EvidenceCommunityExportManifest', 'MANIFEST_FIELDS'],
    ['作品', 'EvidenceCommunityWork', 'WORK_FIELDS'],
    ['裁决', 'EvidenceCommunityDecision', 'DECISION_FIELDS'],
  ])('%s多了一个必填字段：报错并点出少的是哪一个', (_what, iface) => {
    const errors = diagnose(withField(iface, 'added_for_test: string'))
    expect(errors.length).toBeGreaterThan(0)
    expect(errors.join('\n')).toMatch(/Property 'added_for_test' is missing/)
  })

  it.each([
    ['清单', 'EvidenceCommunityExportManifest'],
    ['作品', 'EvidenceCommunityWork'],
    ['裁决', 'EvidenceCommunityDecision'],
  ])('%s多了一个可选字段：一样报错（可选的也得写怎么读）', (_what, iface) => {
    const errors = diagnose(withField(iface, 'added_for_test?: string'))
    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatch(/Property 'added_for_test' is missing/)
  })

  it('三张读取表都写明了是哪个类型的表', () => {
    const code = sourceOf('community-export.ts')
    expect(code).toMatch(/const MANIFEST_FIELDS: FieldReaders<EvidenceCommunityExportManifest, /)
    expect(code).toMatch(/const WORK_FIELDS: FieldReaders<EvidenceCommunityWork, /)
    expect(code).toMatch(/const DECISION_FIELDS: FieldReaders<EvidenceCommunityDecision, /)
  })
})

describe('读取表的先后就是读出来的键的先后', () => {
  const decision = (over: Record<string, unknown> = {}) => ({ subject: 'tag:adhd', kind: 'tag', state: 'accepted', ...over })
  const read = (work: unknown) => {
    const r = readCommunityExport({ contract: EVIDENCE_CONTRACT_VERSION, export_version: 1, license: 'CC0-1.0' }, [[work]])
    if (!r.ok) throw new Error(JSON.stringify(r.issues))
    return r
  }

  // @spec SMV-READABILITY-017
  it('清单、作品、裁决读出来的键按这个次序排（存成 JSON 时字节不变靠它）', () => {
    const r = read({
      work_id: 'doi:10.1000/w1',
      // 原始对象里故意倒着写：读出来的次序不跟着输入走
      rows: [{ decision: decision({ independence: { study_id: 's', dependence_id: 'd', independence_verified: true }, alternatives: [{ value: 'a', votes: 1 }] }), row_id: 'r1', input: { kind: 'row', context: {}, effect: null, direction: null } }],
      updated_at: 'x', unsure: 1, facets: {}, pending: [{ subject: 'tag:adhd', decision: decision() }], tags: [], card: null, aliases: [],
    })
    expect(Object.keys(r.value.manifest)).toEqual([
      'contract', 'export_version', 'generated_at', 'source_commit', 'label', 'license', 'repository', 'policy', 'facet_vocab', 'concepts_version',
      'maintainers', 'shards', 'counts',
    ])
    const work = r.value.works[0]!
    expect(Object.keys(work)).toEqual(['work_id', 'aliases', 'card', 'tags', 'pending', 'facets', 'rows', 'unsure', 'updated_at'])
    expect(Object.keys(work.rows[0]!.decision)).toEqual([
      'work_id', 'subject', 'kind', 'state', 'decided_by', 'support', 'quorum', 'verification', 're_extractions', 'effective_id', 'value', 'issues',
      'alternatives', 'independence', 'last_changed', 'reasons',
    ])
    // 可选的两样没有就不出现（不是写成 undefined 或 null）
    expect(Object.keys(work.pending[0]!.decision)).toEqual([
      'work_id', 'subject', 'kind', 'state', 'decided_by', 'support', 'quorum', 'verification', 're_extractions', 'effective_id', 'value', 'issues',
      'last_changed', 'reasons',
    ])
  })

  // @spec SMV-READABILITY-017
  it('照表读：读法回 undefined 的键不出现；原始对象里表上没有的字段不带出来', () => {
    interface Sample { a: string; b?: number; c: string | null }
    const readers: FieldReaders<Sample, string> = {
      c: (raw) => (typeof raw.c === 'string' ? raw.c : null),
      a: (raw, prefix) => `${prefix}${String(raw.a)}`,
      b: (raw) => (typeof raw.b === 'number' ? raw.b : undefined),
    }
    const readSample = fieldReader(readers)
    expect(readSample({ a: 1, b: 2, c: 'x', extra: true }, '#')).toEqual({ c: 'x', a: '#1', b: 2 })
    const sparse = readSample({ a: 1 }, '#')!
    expect(sparse).toEqual({ c: null, a: '#1' })
    expect(Object.keys(sparse)).toEqual(['c', 'a'])
  })

  // @spec SMV-READABILITY-017
  it('读法说整条不要：后面的字段不再读，前面报的问题留着', () => {
    // 清单的契约版本与许可都不对：只报先读到的那一样
    const issues: Parameters<typeof readManifest>[1] = []
    expect(readManifest({ contract: 'x', export_version: 2, license: 'MIT' }, issues)).toBeNull()
    expect(issues).toEqual([{ code: 'bad_manifest', path: 'manifest.contract' }])
    // 作品的名片没有题名：整篇不要，后面坏掉的标签不再报
    const r = read({ work_id: 'doi:10.1000/w1', card: { title: '' }, tags: [{ nope: 1 }] })
    expect(r.value.works).toEqual([])
    expect(r.issues).toEqual([{ code: 'bad_work', path: 'shards[0][0].card.title' }])
  })
})

// @spec SMV-READABILITY-018
describe('一个标注对象的裁决：六段各是一个有名字的函数', () => {
  const STEPS = ['screenEligibility', 'latestStances', 'compareReExtractions', 'countVotes', 'decideState', 'attachIssues']
  const sf = parse('community-decide.ts')
  const functions = new Map(sf.statements.filter(ts.isFunctionDeclaration).map((f) => [f.name?.text ?? '', f]))
  const lines = (node: ts.Node) => sf.getLineAndCharacterOfPosition(node.getEnd()).line - sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
  /** 一个函数体里调到的函数名，按出现的先后 */
  const callsIn = (fn: ts.FunctionDeclaration): string[] => {
    const out: string[] = []
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) out.push(node.expression.text)
      ts.forEachChild(node, visit)
    }
    visit(fn.body!)
    return out
  }

  it('六段都是文件顶层的函数声明，各自不超过 80 行，主函数也不超过', () => {
    for (const name of [...STEPS, 'decideSubject']) {
      const fn = functions.get(name)
      expect(fn ? name : `${name}（没有）`).toBe(name)
      expect(lines(fn!)).toBeLessThanOrEqual(80)
    }
  })

  it('主函数按 筛资格 → 每人最新立场 → 复录比对 → 计票 → 定状态 → 挂问题 的顺序各调一次', () => {
    expect(callsIn(functions.get('decideSubject')!).filter((name) => STEPS.includes(name))).toEqual(STEPS)
  })

  it('六段之间不互相调（计票里定值的那一段另有名字）；对外的入口只调主函数', () => {
    for (const name of STEPS) expect(callsIn(functions.get(name)!).filter((called) => STEPS.includes(called) || called === 'decideSubject')).toEqual([])
    expect(callsIn(functions.get('countVotes')!)).toContain('pickValue')
    expect(callsIn(functions.get('resolveAnnotations')!)).toContain('decideSubject')
  })
})

describe('社区模块的五件事各在一个文件里', () => {
  const PARTS = ['community-decide.ts', 'community-export.ts', 'community-ports.ts', 'community-refresh.ts', 'community-shards.ts']
  const importsOf = (file: string) => parse(file).statements
    .filter((s): s is ts.ImportDeclaration | ts.ExportDeclaration => ts.isImportDeclaration(s) || ts.isExportDeclaration(s))
    .map((s) => (s.moduleSpecifier && ts.isStringLiteral(s.moduleSpecifier) ? s.moduleSpecifier.text : ''))

  // @spec SMV-READABILITY-008
  it('community.ts 里只有逐名转出，转出的恰好来自这五个文件', () => {
    const statements = parse('community.ts').statements
    expect(statements.length).toBeGreaterThan(0)
    for (const s of statements) {
      expect(ts.isExportDeclaration(s) && !!s.moduleSpecifier && !!s.exportClause && ts.isNamedExports(s.exportClause)).toBe(true)
    }
    expect([...new Set(importsOf('community.ts'))].sort()).toEqual(PARTS.map((f) => `./${f.replace(/\.ts$/, '')}`).sort())
  })

  it('五个文件都不回头引 community.ts；共用的小件只引契约', () => {
    for (const file of [...PARTS, 'community-shared.ts', 'community-records.ts', 'community-row.ts', 'community-claim.ts']) expect(importsOf(file)).not.toContain('./community')
    expect([...new Set(importsOf('community-shared.ts'))]).toEqual(['./types'])
  })

  it('裁决规则不引验形、端口、拉取与存储；验形不引端口、拉取与存储', () => {
    const others = (file: string) => importsOf(file).filter((m) => m.startsWith('./community-') && m !== './community-shared')
    // 裁决自己的两个内部文件：结果行生效的是哪一份、认可算给哪个值；它们不回头引裁决
    expect(others('community-decide.ts')).toEqual(['./community-claim', './community-row'])
    expect([...others('community-claim.ts'), ...others('community-row.ts')]).toEqual([])
    expect(others('community-export.ts')).toEqual(['./community-decide'])
    expect(others('community-ports.ts')).toEqual([])
  })

  // @spec SMV-READABILITY-018
  it('分片增量刷新的四段、宿主端口的三个端口，各是文件顶层有名字的函数', () => {
    const top = (file: string) => parse(file).statements.filter(ts.isFunctionDeclaration).map((f) => f.name?.text)
    expect(top('community-shards.ts')).toEqual(expect.arrayContaining(['refreshShardsOnce', 'cleanLeftovers', 'readShardPlan', 'gatherShards', 'commitShards']))
    expect(top('community-ports.ts')).toEqual(expect.arrayContaining(['articlesPort', 'workTagsPort', 'bindingsPort', 'createCommunityPorts']))
  })
})
