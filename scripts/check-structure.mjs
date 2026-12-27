// 结构闸：把「代码好不好读」里量得出来的几样写成会失败的检查。查 src/ 下全部 .ts（含子目录）：
//   1. 函数不超过 80 行（从函数自己的第一行到最后一行，不含上面的文档注释；嵌套的函数各算各的，外层的行数含内层）；
//   2. 文件的代码行不超过 400 行（有代码的行才算，空行与纯注释行不算）；
//   3. 没有超过 160 列的行（按字符数，一个汉字算一列）；
//   4. 门面文件里只有 `export { … } from`，没有声明、没有 `export *`；
//   5. 登记过的规则在 src/ 里只定义一处；其中读口路径的字面量只许写在 src/routes.ts（写在别的文件里，只有一处也不行；
//      当成某个键的值写、直接当字符串写都算）；
//   6. 词典目录 src/messages/ 里每个文件的代码行不超过 250；其中 sections/ 与 text/ 下的每个文件是「词典的一片」：
//      导出的每个常量都写成 `{ zh: …, en: … }`（中文在上、英文紧跟在下，中间不夹别的键），而且至少导出一个；
//      zh 与 en 的值要么直接写成对象，要么是本文件里写成对象的常量，除了 `import type` 不许引别的文件
//      （不然两种语言可以各放在一个单语言的文件里，这一片只剩两个名字）。
//      这一条没有预算：改一句文案时，两种语言要在同一个文件里上下挨着、一屏之内看得全。
//   7. 文件之间的引用不成环，只引类型的也算（`import type`、`export type … from`、类型位置上的 `import('…')`）。
//      运行时的环由入口依赖闸（scripts/check-entry-graph.mjs）管；这里多管的是「甲引乙的函数、乙回头引甲的类型」：
//      编译得过，但读甲要先读乙、读乙又要先读甲。这一条也没有预算：共用的类型放到一个只被引、不回头引的文件里。
// 契约文件 src/types.ts 不计入第 2、3 条（它本来就该是一整份，接入方逐字节比对）。
//
// 第 1、2、4 条是硬上限，没有预算：超了就要拆。只有一个口子——因为性能不拆的超长函数，在预算文件的 exceptions 里登记
// 「文件#函数名 → { lines: 今天几行, reason: 为什么不拆, benchmark: 量出来的数 }」：三样都要写，benchmark 里要有数字；
// 登记了的函数照样只许变短，函数达标了登记也要删。
// 第 3 条（超宽行）与第 5 条里不止一处的规则还有欠账，记在预算文件 scripts/structure/budget.json 里，数字就是当时的实测。
// 闸要求预算与实测**完全一致**：超了失败；比预算小了也失败，要把预算改小或把那一条删掉——所以清单只会变短，数字只会变小（棘轮）。
//
// 预算自己也有人看着：闸拿它与基线（缺省是 origin/main 上的那一份，环境变量 STRUCTURE_BASE 可以换一个提交）逐项比，
// 任何一项比基线大、或基线里没有的超宽行与规则，都失败——手改预算、删了预算重新量，都过不去。
// exceptions 里可以加新的一条（写全三样；由评审看理由站不站得住），已有的行数不许比基线大。
// 有超宽行的文件、登记过的函数搬家或改名，在预算的 moved 里登记「新 → 基线里的旧」（文件写路径，函数写「文件#函数名」）；
// 上一版登记过的函数不见了、同时又多出新登记的，必须写明来源，不然改个名就能变长。
// 几个文件从同一个旧文件分出来的，超宽行合起来不许比旧的多。
// 没有可比的基线时（不是 git 仓、基线提交取不到、基线里还没有预算）这一步跳过，通过的那一行会说明。
// 推送到主干之后 CI 里的 origin/main 就是刚推上去的提交，自己比自己；所以工作流把最近一次检查通过的那个提交（PR 则是它的基线提交）
// 交给 STRUCTURE_BASE，本机漏跑了也拦得住；不用「上一次推送」，不然放宽之后再推一个无关提交就变绿了。
// 基线提交取不到时（强推之后之类）这一步跳过，通过的那一行会说明。
//
// 量法：函数按起止行（中间的注释与空行都算），文件按代码行（空行与纯注释行不算）——两样量法不同。
// 重名的超长函数（多半是匿名回调）在 exceptions 里按先后编号（`<匿名> #2`）；只给超长的编号，短的不占号，
// 所以在前面加一个短回调不会让编号挪位。超长的匿名函数先起个名字再登记：
// 登记了几个重名的，前面的拆掉之后后面的会往前挪号，闸会当成那一条变长了。
//
// 闸查不了的（靠评审）：
//   · moved 里写的「从哪搬来」是不是真的——闸只核数字不变大；
//   · 「同一规则」是按下面登记的写法（正则）认的，换一种写法抄第二份认不出来；
//   · 行数达标不等于好读。
//
// 用法：node scripts/check-structure.mjs [仓根] [--write | --init]
//   不带参数查本仓。--write 按实测把预算改小（删掉已达标的、调小变短了的）；实测比预算大或要加新条目时拒绝写。
//   --init 在还没有预算文件的仓里按实测新建一份（只在第一次量基线时用）；预算已经在、或 git 里记着有过，就拒绝。
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const args = process.argv.slice(2)
const write = args.includes('--write')
const init = args.includes('--init')
const root = resolve(args.find(a => !a.startsWith('--')) ?? join(dirname(fileURLToPath(import.meta.url)), '..'))
const BUDGET = 'scripts/structure/budget.json'

const MAX_FUNCTION_LINES = 80
const MAX_FILE_LINES = 400
const MAX_LINE_WIDTH = 160
/** 不计入文件行数与行宽的文件 */
const CONTRACT = new Set(['src/types.ts'])
/** 词典目录：每个文件的代码行上限；下面两个子目录里的文件是「词典的一片」，中英成对 */
const DICTIONARY_DIR = 'src/messages/'
const MAX_DICTIONARY_FILE_LINES = 250
const DICTIONARY_SLICE_DIRS = ['src/messages/sections/', 'src/messages/text/']
/** 门面文件：只许逐名转出，没有预算。 */
const FACADES = ['src/community.ts', 'src/messages.ts', 'src/onsite.ts', 'src/present.ts']
/**
 * 只许定义一处的规则。pattern 在去掉注释之后的源码上找；per: 'file' 数「有几个文件出现」，缺省数「出现几处」。
 * 今天不止一处的，处数记在预算的 rules 里。
 * only 写明「这一处只许是哪个文件」：出现在别的文件里就失败，哪怕全仓只有那一处；这一条没有预算。
 */
const RULES = [
  { id: 'share-threshold', what: '比例的最小分母（少于它不印百分比）', pattern: /\bconst\s+(?:MIN_N_FOR_SHARE|SMALL_CORPUS)\s*=\s*\d/g },
  { id: 'small-corpus-caveat', what: '「记录太少」这条限定由谁判', pattern: /'small_corpus'/g, skip: ['src/types.ts'] },
  { id: 'latest-order', what: '同一个人的两条表态谁更晚', pattern: /\b(?:const|function)\s+later\b/g },
  { id: 'actor-key', what: '表态的人怎么拼成一个键', pattern: /\b(?:const|function)\s+actorKey\b/g },
  {
    // 认的是「键: '/小写路径'」这种写法，一行一个键或同一行写完的对象都算，三种引号都算；
    // 不是某个键的值、直接当字符串写的，由下面的 rawRouteSites 按路由表里的值找；不在表里的路径（如缺省的挂载前缀）不归这条管。
    id: 'route-paths', what: '读口路径的字面量', pattern: /\w+:[ \t]*(['"`])\/[a-z][a-z/_-]*\1/g, per: 'file',
    only: 'src/routes.ts',
  },
  { id: 'node-id-shape', what: '外部节点编号的格式', pattern: /\/\^T\\d[^/\n]*\$\//g },
]

if (!existsSync(join(root, 'src'))) {
  console.log(`❌ ${root} 里没有 src/ 目录，没东西可查`)
  process.exit(1)
}

/** src/ 下全部 .ts 文件（含子目录），相对仓根、正斜杠、按名字排好 */
function sources(dir = 'src') {
  const out = []
  for (const e of readdirSync(join(root, dir), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const path = `${dir}/${e.name}`
    if (e.isDirectory()) out.push(...sources(path))
    else if (e.name.endsWith('.ts')) out.push(path)
  }
  return out
}

const FUNCTION_KINDS = new Set([
  ts.SyntaxKind.FunctionDeclaration, ts.SyntaxKind.FunctionExpression, ts.SyntaxKind.ArrowFunction,
  ts.SyntaxKind.MethodDeclaration, ts.SyntaxKind.Constructor, ts.SyntaxKind.GetAccessor, ts.SyntaxKind.SetAccessor,
])
const nameText = name => (name && (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isPrivateIdentifier(name)) ? name.text : null)
/** 函数叫什么：自己的名字；没有就取它赋给的变量或属性；再没有就是匿名 */
function functionName(node) {
  if (node.kind === ts.SyntaxKind.Constructor) return 'constructor'
  const own = nameText(node.name)
  if (own) return own
  const p = node.parent
  if (p && (ts.isVariableDeclaration(p) || ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p))) return nameText(p.name) ?? '<匿名>'
  return '<匿名>'
}

/** 一片词典哪里不合规矩：回一句话；合规矩回 null */
function sliceProblem(sf) {
  let pairs = 0
  // 文案只许写在这一片里：除了 `import type` 不许引别的文件，zh / en 的值只认对象字面量或本文件顶层写成对象的常量
  if (sf.statements.some(s => (ts.isImportDeclaration(s) && !s.importClause?.isTypeOnly) || ts.isImportEqualsDeclaration(s))) {
    return '除了 `import type` 不许引别的文件：文案要写在这一片里，中文与英文上下挨着'
  }
  const local = new Set(sf.statements.filter(ts.isVariableStatement)
    .filter(s => s.declarationList.flags & ts.NodeFlags.Const)
    .flatMap(s => s.declarationList.declarations)
    .filter(d => d.initializer && ts.isObjectLiteralExpression(d.initializer))
    .map(d => nameText(d.name)))
  for (const s of sf.statements) {
    const exported = ts.canHaveModifiers(s) && ts.getModifiers(s)?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)
    if (ts.isExportAssignment(s) || (ts.isExportDeclaration(s) && !s.isTypeOnly)) return '只许导出成对的中英常量，不许转出或缺省导出'
    if (!exported || ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s)) continue
    if (!ts.isVariableStatement(s)) return '导出的只许是成对的中英常量（`export const 名字 = { zh: …, en: … }`）'
    for (const d of s.declarationList.declarations) {
      const name = nameText(d.name) ?? '<解构>'
      const init = d.initializer
      const keys = init && ts.isObjectLiteralExpression(init) ? init.properties.map(p => (ts.isPropertyAssignment(p) ? nameText(p.name) : null)) : null
      if (!keys || keys.length !== 2 || keys[0] !== 'zh' || keys[1] !== 'en') return `导出的 ${name} 要写成 { zh: …, en: … }：中文在上、英文紧跟在下，不夹别的键`
      for (const p of init.properties) {
        const value = p.initializer
        if (ts.isObjectLiteralExpression(value) || (ts.isIdentifier(value) && local.has(value.text))) continue
        return `导出的 ${name} 的 ${nameText(p.name)} 要么直接写成对象，要么是本文件里声明的常量（\`const 名字 = { … }\`），不许从别的文件引进来`
      }
      pairs++
    }
  }
  return pairs === 0 ? '没有导出任何成对的中英常量' : null
}

/** 一个文件引用的别的源文件（相对仓根；运行时的与只引类型的都算）。引包名的、解析不到的不算 */
function importsOf(file, sf) {
  const out = new Set()
  const add = node => {
    if (!node || !ts.isStringLiteralLike(node) || !node.text.startsWith('.')) return
    const base = join(dirname(file), node.text).split('\\').join('/')
    const target = [`${base}.ts`, base.replace(/\.[cm]?js$/, '.ts'), base, `${base}/index.ts`].find(t => t.endsWith('.ts') && existsSync(join(root, t)))
    if (target && target !== file) out.add(target)
  }
  const visit = node => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) add(node.moduleSpecifier)
    else if (ts.isImportEqualsDeclaration(node)) { if (ts.isExternalModuleReference(node.moduleReference)) add(node.moduleReference.expression) }
    else if (ts.isImportTypeNode(node)) { if (ts.isLiteralTypeNode(node.argument)) add(node.argument.literal) }
    else if (ts.isCallExpression(node) && node.arguments.length >= 1
      && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) add(node.arguments[0])
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return out
}

/** 量一个文件：超长的函数、代码行数、超宽行数、去掉注释的源码、顶层不是「逐名转出」的语句数、引用了哪些文件 */
function measure(file) {
  const text = readFileSync(join(root, file), 'utf8')
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const lineOf = pos => sf.getLineAndCharacterOfPosition(pos).line
  const codeLines = new Set()
  // 与原文等长的一份，注释与空白都换成空格（换行留着），规则的正则在这上面找
  const kept = text.replace(/[^\n]/g, ' ').split('')
  const functions = []
  const visit = (node, scope) => {
    if (ts.isJSDoc(node)) return
    let inner = scope
    if (FUNCTION_KINDS.has(node.kind)) {
      inner = [...scope, functionName(node)]
      functions.push({ name: inner.join(' > '), line: lineOf(node.getStart(sf)) + 1, lines: lineOf(node.getEnd()) - lineOf(node.getStart(sf)) + 1 })
    } else if (ts.isClassLike(node)) inner = [...scope, nameText(node.name) ?? '<匿名类>']
    const children = node.getChildren(sf)
    if (children.length === 0 && node.getEnd() > node.getStart(sf)) {
      for (let l = lineOf(node.getStart(sf)); l <= lineOf(node.getEnd() - 1); l++) codeLines.add(l)
      for (let i = node.getStart(sf); i < node.getEnd(); i++) kept[i] = text[i]
    }
    for (const c of children) visit(c, inner)
  }
  visit(sf, [])
  // 同一个文件里重名的超长函数（多半是匿名回调）按出现的先后编号，好让预算的键不撞；短的不占号
  const seen = new Map()
  const long = {}
  for (const f of functions) {
    if (f.lines <= MAX_FUNCTION_LINES) continue
    const n = (seen.get(f.name) ?? 0) + 1
    seen.set(f.name, n)
    long[n === 1 ? f.name : `${f.name} #${n}`] = f.lines
  }
  const facadeViolations = sf.statements.filter(s =>
    !(ts.isExportDeclaration(s) && s.moduleSpecifier && s.exportClause && ts.isNamedExports(s.exportClause))).length
  return {
    long,
    fileLines: codeLines.size,
    wide: text.split(/\r?\n/).filter(l => [...l].length > MAX_LINE_WIDTH).length,
    code: kept.join(''),
    facadeViolations,
    imports: importsOf(file, sf),
    sliceProblem: DICTIONARY_SLICE_DIRS.some(d => file.startsWith(d)) ? sliceProblem(sf) : null,
  }
}

const files = sources()
const measured = new Map(files.map(f => [f, measure(f)]))

// ── 实测：与预算同一个形状 ─────────────────────────────────────────────
/** 超过硬上限的：functions 是「文件#函数名 → 行数」，files 是「文件 → 代码行」，facades 是「文件 → 几条别的语句」 */
const long = { functions: {}, files: {}, facades: {} }
const actual = { wideLines: {}, rules: {} }
for (const [file, m] of measured) {
  for (const [name, n] of Object.entries(m.long)) long.functions[`${file}#${name}`] = n
  if (!CONTRACT.has(file) && m.fileLines > MAX_FILE_LINES) long.files[file] = m.fileLines
  if (!CONTRACT.has(file) && m.wide > 0) actual.wideLines[file] = m.wide
}
for (const f of FACADES) if (measured.has(f) && measured.get(f).facadeViolations > 0) long.facades[f] = measured.get(f).facadeViolations
const ruleSites = new Map()
for (const rule of RULES) {
  const sites = []
  for (const [file, m] of measured) {
    if (rule.skip?.includes(file)) continue
    const hits = [...m.code.matchAll(rule.pattern)]
    if (hits.length === 0) continue
    if (rule.per === 'file') sites.push(file)
    else for (const h of hits) sites.push(`${file}:${m.code.slice(0, h.index).split('\n').length}`)
  }
  ruleSites.set(rule.id, sites)
  if (sites.length > 1) actual.rules[rule.id] = sites.length
}

/**
 * 路由表之外，直接当字符串写了某条读口路径的文件。路径的值从路由表那个文件里读出来，找「整段就是这条路径」的字符串：
 * 引号开头，前面只许有 `${…}`（挂载前缀），后面紧接引号、问号或 `${…}`（查询）。说明文字里顺带提到的、更长的路径里含有的不算。
 */
let unreadableRoutes = false
const rawRouteSites = (() => {
  const { only, pattern } = RULES.find(r => r.id === 'route-paths')
  const paths = [...(measured.get(only)?.code ?? '').matchAll(pattern)].map(m => m[0].slice(m[0].indexOf(m[1]) + 1, -1))
  if (paths.length === 0) {
    if (measured.has(only)) unreadableRoutes = true
    return []
  }
  const raw = new RegExp(`['"\`](?:\\$\\{[^{}]*\\})*(?:${paths.join('|')})(?=['"\`?]|\\$\\{)`)
  return [...measured].filter(([file, m]) => file !== only && raw.test(m.code)).map(([file]) => file)
})()

// ── 预算 ─────────────────────────────────────────────────────────────
const budgetPath = join(root, BUDGET)
const NOTE = '结构闸的预算：今天还欠着的超宽行、不止一处的规则。只许变少；moved 登记有超宽行的文件或登记过的函数搬家「新 → 基线里的旧」。'
  + 'exceptions 登记因为性能不拆的函数「文件#函数名 → { lines, reason, benchmark }」。函数行数、文件行数与门面是硬上限，没有预算。'
  + '见 scripts/check-structure.mjs 顶上的说明。'
const serialize = b => `${JSON.stringify({
  说明: NOTE, wideLines: b.wideLines, rules: b.rules,
  ...(Object.keys(b.moved ?? {}).length ? { moved: b.moved } : {}),
  ...(Object.keys(b.exceptions ?? {}).length ? { exceptions: b.exceptions } : {}),
}, null, 2)}\n`
const empty = { wideLines: {}, rules: {}, moved: {}, exceptions: {} }
/** 改成硬上限之后，预算里不许再有的几类 */
const RETIRED = { functions: '函数行数', files: '文件行数', facades: '门面' }
const stop = message => { console.log(`❌ ${message}`); process.exit(1) }
const parseBudget = (text, where) => {
  let parsed
  try { parsed = JSON.parse(text) } catch (e) { stop(`${where} 读不成 JSON：${e.message}`) }
  const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)
  if (!isObject(parsed)) stop(`${where} 要写成一个对象`)
  const filled = { ...empty, ...parsed }
  for (const kind of Object.keys(empty)) if (!isObject(filled[kind])) stop(`${where} 的 ${kind} 要写成一个对象`)
  // 不是数的值与数比大小永远是假，既不算超也不算松，棘轮就悄悄失效
  for (const kind of ['wideLines', 'rules']) for (const [key, n] of Object.entries(filled[kind])) {
    if (!Number.isInteger(n) || n < 1) stop(`${where} 的 ${kind} 里 ${key} 要写成正整数，现在是 ${JSON.stringify(n)}`)
  }
  return filled
}

// git 里记着的：HEAD 里有没有预算、基线提交里的预算。root 不是 git 仓的顶层（样本目录、解开的包）时都当没有。
const git = (...a) => spawnSync('git', ['-C', root, ...a], { encoding: 'utf8' })
const isRepoTop = (() => {
  const top = git('rev-parse', '--show-toplevel')
  return top.status === 0 && realpathSync(top.stdout.trim()) === realpathSync(root)
})()
const BASE_REF = process.env.STRUCTURE_BASE || 'origin/main'
const inHead = isRepoTop && git('cat-file', '-e', `HEAD:${BUDGET}`).status === 0
/** 基线里的预算：{ budget } 或 { skipped: 为什么没得比 } */
const base = (() => {
  if (!isRepoTop) return { skipped: '不是 git 仓的顶层' }
  if (git('rev-parse', '--verify', '--quiet', `${BASE_REF}^{commit}`).status !== 0) return { skipped: `取不到基线提交 ${BASE_REF}` }
  const shown = git('show', `${BASE_REF}:${BUDGET}`)
  if (shown.status !== 0) return { skipped: `基线 ${BASE_REF} 里还没有预算` }
  return { budget: parseBudget(shown.stdout, `基线 ${BASE_REF} 里的 ${BUDGET}`) }
})()

if (init) {
  if (existsSync(budgetPath)) stop(`${BUDGET} 已经在了，--init 只在第一次量基线时用；要收紧用 --write`)
  if (inHead || base.budget) stop(`${BUDGET} 在 git 里记着有过（${inHead ? 'HEAD' : BASE_REF}），不许删了重新量；用 git 把它取回来`)
  mkdirSync(dirname(budgetPath), { recursive: true })
  writeFileSync(budgetPath, serialize(actual))
  console.log(`✅ 新建了 ${BUDGET}（按今天的实测）`)
  process.exit(0)
}
let budget = empty
if (existsSync(budgetPath)) {
  budget = parseBudget(readFileSync(budgetPath, 'utf8'), BUDGET)
} else if (inHead || base.budget) {
  stop(`${BUDGET} 不见了，而 git 里记着有（${inHead ? 'HEAD' : BASE_REF}）；预算不许删了重新量，用 git 把它取回来`)
} else if (write) {
  stop(`还没有 ${BUDGET}；第一次量基线用 --init，--write 只收紧已有的预算`)
}

// ── 逐条比 ───────────────────────────────────────────────────────────
const over = []   // 超了，或不在预算里：要改代码
const slack = []  // 预算比实测宽：要改预算
const RATCHET = '清单只许变短'
/** 比一类数字：key → 行数。label(key) 给出「谁」，limit 是上限，unit 是量的什么 */
function compare(budgeted, real, label, limit, unit, fix) {
  for (const key of new Set([...Object.keys(budgeted), ...Object.keys(real)])) {
    const b = budgeted[key]
    const a = real[key]
    if (a !== undefined && b === undefined) over.push(`${label(key)}有 ${a} ${unit}，上限 ${limit}；${fix}（预算${RATCHET}，不收新条目）`)
    else if (a !== undefined && a > b) over.push(`${label(key)}有 ${a} ${unit}，比预算的 ${b} 多了；${fix}`)
    else if (a !== undefined && a < b) slack.push(`${label(key)}现在 ${a} ${unit}，预算还写着 ${b}；把预算改成 ${a}（${RATCHET}）`)
    else if (a === undefined) slack.push(`${label(key)}已经达标或不在了，预算里还留着 ${b}；把这一条删掉（${RATCHET}）`)
  }
}
for (const [kind, what] of Object.entries(RETIRED)) {
  if (budget[kind] !== undefined) slack.push(`预算里不许再有 ${kind}：${what}是硬上限，没有欠账清单；把这一项删掉`)
}
// 超长函数：只有登记在 exceptions 里、行数对得上的放行
for (const key of new Set([...Object.keys(long.functions), ...Object.keys(budget.exceptions)])) {
  const n = long.functions[key]
  const entry = budget.exceptions[key]
  const [file, name] = [key.slice(0, key.indexOf('#')), key.slice(key.indexOf('#') + 1)]
  if (n === undefined) { slack.push(`函数 ${key} 已经达标或不在了，预算的 exceptions 里还留着；把这一条删掉（${RATCHET}）`); continue }
  if (entry === undefined) { over.push(`${file} 的函数 ${name} 有 ${n} 行，上限 ${MAX_FUNCTION_LINES} 行；把它拆短（这一条没有预算）`); continue }
  const written = field => typeof entry?.[field] === 'string' && entry[field].trim() !== ''
  if (!written('reason')) over.push(`${key} 登记为因为性能不拆，却没写原因（reason）`)
  if (!written('benchmark') || !/\d/.test(entry.benchmark)) over.push(`${key} 登记为因为性能不拆，却没写基准数据（benchmark，要有量出来的数）`)
  if (!Number.isInteger(entry?.lines)) over.push(`${key} 登记为因为性能不拆，却没写行数（lines，今天是 ${n}）`)
  else if (n > entry.lines) over.push(`${file} 的函数 ${name} 有 ${n} 行，比登记的 ${entry.lines} 多了；把它拆短`)
  else if (n < entry.lines) slack.push(`函数 ${key} 现在 ${n} 行，预算的 exceptions 还写着 ${entry.lines}；改成 ${n}（${RATCHET}）`)
}
for (const [file, n] of Object.entries(long.files)) over.push(`${file} 有 ${n} 行代码，上限 ${MAX_FILE_LINES} 行；把它拆开（这一条没有预算）`)
for (const [file, n] of Object.entries(long.facades)) {
  over.push(`门面文件 ${file} 里只许有 export { … } from，现在有 ${n} 条别的语句（声明、import 或 export *）；写到别的文件里（这一条没有预算）`)
}
compare(budget.wideLines, actual.wideLines, file => `${file} 超过 ${MAX_LINE_WIDTH} 列的行`, '0 行', '行', '把长行折短')
for (const rule of RULES) {
  const sites = ruleSites.get(rule.id)
  const b = budget.rules[rule.id]
  const where = rule.per === 'file' ? `${sites.length} 个文件` : `${sites.length} 处`
  if (sites.length > (b ?? 1)) over.push(`规则「${rule.what}」（${rule.id}）只许定义一处，现在有 ${where}${b ? `（预算 ${b}）` : ''}：${sites.join('、')}`)
  else if (b !== undefined && sites.length < b) slack.push(`规则「${rule.what}」（${rule.id}）现在 ${where}，预算还写着 ${b}；${sites.length > 1 ? `把预算改成 ${sites.length}` : '把这一条删掉'}（${RATCHET}）`)
  const elsewhere = rule.only ? sites.filter(site => site !== rule.only && !site.startsWith(`${rule.only}:`)) : []
  if (rule.id === 'route-paths' && unreadableRoutes) {
    over.push(`${rule.only} 里一条路径都没读出来：路由表要写成「名字: '/路径'」一行一个，不然别处抄了路径查不到`)
  }
  if (rule.id === 'route-paths') elsewhere.push(...rawRouteSites.filter(file => !elsewhere.includes(file)))
  if (elsewhere.length) over.push(`规则「${rule.what}」（${rule.id}）只许写在 ${rule.only}，现在还出现在：${elsewhere.join('、')}（这一条没有预算）`)
}
for (const id of Object.keys(budget.rules)) {
  if (!RULES.some(r => r.id === id)) slack.push(`预算的 rules 里有没登记的规则 ${id}；把这一条删掉（${RATCHET}）`)
}

// ── 词典目录：没有预算，直接按上限查 ─────────────────────────────────
for (const [file, m] of measured) {
  if (!file.startsWith(DICTIONARY_DIR)) continue
  if (m.fileLines > MAX_DICTIONARY_FILE_LINES) over.push(`${file} 有 ${m.fileLines} 行代码，词典目录里每个文件上限 ${MAX_DICTIONARY_FILE_LINES} 行；按主题再分一片（这一条没有预算）`)
  if (m.sliceProblem) over.push(`词典分片 ${file}：${m.sliceProblem}`)
}

// ── 引用不成环（只引类型的也算）：没有预算。深度优先，走到还在栈里的文件就是一个环，每个环只报一次 ──
{
  const state = new Map() // 1 = 在栈里，2 = 查完了
  const stack = []
  const reported = new Set()
  const visit = file => {
    state.set(file, 1)
    stack.push(file)
    for (const d of measured.get(file)?.imports ?? []) {
      if (state.get(d) === 1) {
        const cycle = stack.slice(stack.indexOf(d))
        const key = [...cycle].sort().join('|')
        if (!reported.has(key)) {
          reported.add(key)
          over.push(`src/ 里有循环引用（只引类型的也算）：${[...cycle, d].join(' → ')}；把共用的类型放到一个不回头引的文件里（这一条没有预算）`)
        }
      } else if (!state.has(d)) visit(d)
    }
    stack.pop()
    state.set(file, 2)
  }
  for (const f of files) if (!state.has(f)) visit(f)
}

// ── 预算与基线比：不许比上一版宽 ─────────────────────────────────────
for (const key of Object.keys(budget.moved)) {
  if (budget.wideLines[key] === undefined && budget.exceptions[key] === undefined) slack.push(`预算的 moved 里登记了 ${key}，可预算里已经没有这一条；把这一条登记删掉（${RATCHET}）`)
}
if (base.budget) {
  const old = base.budget
  const than = `基线（${BASE_REF}）`
  const HOW = '搬来或改名的，在预算的 moved 里登记「新路径 → 基线里的旧路径」；新写的不收'
  /** 在基线的一张表里找这一条：先按原键找，再按 moved 登记的旧键找。回 [旧键, 旧值]，找不到回 null */
  const origin = (table, key) => {
    if (table[key] !== undefined) return [key, table[key]]
    const from = budget.moved[key]
    return from !== undefined && table[from] !== undefined ? [from, table[from]] : null
  }
  const goneExceptions = Object.keys(old.exceptions).filter(key => budget.exceptions[key] === undefined)
  for (const [key, entry] of Object.entries(budget.exceptions)) {
    const origin = budget.moved[key] ?? key
    const [file, name] = [origin.slice(0, origin.indexOf('#')), origin.slice(origin.indexOf('#') + 1)]
    // 基线还是旧写法时，超长函数的行数记在 functions 里
    const was = old.exceptions[key]?.lines ?? old.exceptions[origin]?.lines ?? old.functions?.[file]?.[name]
    if (was === undefined && goneExceptions.length) {
      over.push(`预算的 exceptions 里新登记了 ${key}，而${than}里的 ${goneExceptions.join('、')} 不见了；是改名或搬家就在 moved 里登记「新 → 旧」，不相干就分两次推`)
    }
    if (was !== undefined && entry?.lines > was) over.push(`预算的 exceptions 里 ${key} 记着 ${entry.lines} 行，比${than}的 ${was} 行大；预算不许放宽`)
  }
  // 超宽行按「来自同一个旧文件」的合起来比：一个文件拆成几个，各自的超宽行加起来不许比原来多
  const wideByOrigin = new Map()
  for (const [file, n] of Object.entries(budget.wideLines)) {
    const was = origin(old.wideLines, file)
    if (!was) { over.push(`预算里 ${file} 的超宽行（${n} 行）在${than}里没有；${HOW}`); continue }
    const group = wideByOrigin.get(was[0]) ?? { limit: was[1], total: 0, files: [] }
    group.total += n
    group.files.push(file)
    wideByOrigin.set(was[0], group)
  }
  for (const [from, g] of wideByOrigin) {
    if (g.total > g.limit) over.push(`预算里 ${g.files.join('、')} 的超宽行合计 ${g.total} 行，比${than}的 ${from}（${g.limit} 行）多；预算不许放宽`)
  }
  for (const [id, n] of Object.entries(budget.rules)) {
    const was = old.rules[id]
    if (was === undefined) over.push(`预算的 rules 里的 ${id} 在${than}里没有；预算不收新条目`)
    else if (n > was) over.push(`预算的 rules 里 ${id} 记着 ${n} 处，比${than}的 ${was} 处多；预算不许放宽`)
  }
}

if (write) {
  if (over.length) {
    for (const line of over) console.log(`❌ ${line}`)
    console.log(`❌ 实测比预算大，--write 不放宽预算；先改代码`)
    process.exit(1)
  }
  const moved = Object.fromEntries(Object.entries(budget.moved).filter(([key]) => actual.wideLines[key] !== undefined
    || (budget.exceptions[key] !== undefined && long.functions[key] !== undefined)))
  const exceptions = Object.fromEntries(Object.entries(budget.exceptions).filter(([key]) => long.functions[key] !== undefined)
    .map(([key, entry]) => [key, { ...entry, lines: long.functions[key] }]))
  if (slack.length) writeFileSync(budgetPath, serialize({ ...actual, moved, exceptions }))
  console.log(slack.length ? `✅ ${BUDGET} 收紧了 ${slack.length} 处` : `✅ ${BUDGET} 已经与实测一致`)
  process.exit(0)
}

for (const line of [...over, ...slack]) console.log(`❌ ${line}`)
if (over.length + slack.length) {
  if (slack.length) console.log(`   预算比实测宽的，跑 node scripts/check-structure.mjs --write 收紧`)
  process.exit(1)
}
const count = o => Object.values(o).length
const wideCount = Object.values(actual.wideLines).reduce((n, w) => n + w, 0)
console.log(`✅ 结构闸通过（${files.length} 个文件）。函数、文件与门面都在硬上限以内${count(budget.exceptions) ? `，因为性能不拆的函数 ${count(budget.exceptions)} 个` : ''}。` +
  `预算里还欠着：超宽行 ${wideCount} 行（${count(actual.wideLines)} 个文件）、不止一处的规则 ${count(actual.rules)} 条`)
console.log(base.budget ? `   预算与基线（${BASE_REF}）逐项比过，没有放宽` : `   预算没有与基线比（${base.skipped}）`)
