// 结构闸：把「代码好不好读」里量得出来的几样写成会失败的检查。查 src/ 下全部 .ts（含子目录）：
//   1. 函数不超过 80 行（从函数自己的第一行到最后一行，不含上面的文档注释；嵌套的函数各算各的，外层的行数含内层）；
//   2. 文件的代码行不超过 400 行（有代码的行才算，空行与纯注释行不算）；
//   3. 没有超过 160 列的行（按字符数，一个汉字算一列）；
//   4. 门面文件里只有 `export { … } from`，没有声明、没有 `export *`；
//   5. 登记过的规则在 src/ 里只定义一处。
// 契约文件 src/types.ts 不计入第 2、3 条（它本来就该是一整份，接入方逐字节比对）。
//
// 今天超标的记在预算文件 scripts/structure/budget.json 里，数字就是当时的实测。闸要求预算与实测**完全一致**：
// 超了失败；比预算小了也失败，要把预算改小或把那一条删掉——所以清单只会变短，数字只会变小（棘轮）。
// 不在预算里的一律按上限算，新写的函数与文件没有豁免。
//
// 闸查不了的（靠评审）：
//   · 搬家或改名的超长函数要在预算里换一条——新的一条不许比旧的大，闸分不出「搬来的」与「新写的」；
//   · 「同一规则」是按下面登记的写法（正则）认的，换一种写法抄第二份认不出来；
//   · 行数达标不等于好读。
//
// 用法：node scripts/check-structure.mjs [仓根] [--write]
//   不带参数查本仓。--write 按实测把预算改小（删掉已达标的、调小变短了的）；实测比预算大或要加新条目时拒绝写。
//   预算文件不存在时 --write 按实测新建一份（只在第一次量基线时用）。
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const args = process.argv.slice(2)
const write = args.includes('--write')
const root = resolve(args.find(a => !a.startsWith('--')) ?? join(dirname(fileURLToPath(import.meta.url)), '..'))
const BUDGET = 'scripts/structure/budget.json'

const MAX_FUNCTION_LINES = 80
const MAX_FILE_LINES = 400
const MAX_LINE_WIDTH = 160
/** 不计入文件行数与行宽的文件 */
const CONTRACT = new Set(['src/types.ts'])
/** 门面文件：拆完之后只剩逐名转出。还没拆的记在预算的 facades 里。 */
const FACADES = ['src/community.ts', 'src/messages.ts', 'src/onsite.ts', 'src/present.ts']
/**
 * 只许定义一处的规则。pattern 在去掉注释之后的源码上找；per: 'file' 数「有几个文件出现」，缺省数「出现几处」。
 * 今天不止一处的，处数记在预算的 rules 里。
 */
const RULES = [
  { id: 'share-threshold', what: '比例的最小分母（少于它不印百分比）', pattern: /\bconst\s+(?:MIN_N_FOR_SHARE|SMALL_CORPUS)\s*=\s*\d/g },
  { id: 'small-corpus-caveat', what: '「记录太少」这条限定由谁判', pattern: /'small_corpus'/g, skip: ['src/types.ts'] },
  { id: 'latest-order', what: '同一个人的两条表态谁更晚', pattern: /\b(?:const|function)\s+later\b/g },
  { id: 'actor-key', what: '表态的人怎么拼成一个键', pattern: /\b(?:const|function)\s+actorKey\b/g },
  { id: 'route-paths', what: '读口路径的字面量', pattern: /^[ \t]*\w+:[ \t]*'\/[a-z][a-z/_-]*',?[ \t]*$/gm, per: 'file' },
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

/** 量一个文件：超长的函数、代码行数、超宽行数、去掉注释的源码、顶层不是「逐名转出」的语句数 */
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
  // 同一个文件里重名的（多半是匿名回调）按出现的先后编号，好让预算的键不撞
  const seen = new Map()
  const long = {}
  for (const f of functions) {
    const n = (seen.get(f.name) ?? 0) + 1
    seen.set(f.name, n)
    if (f.lines > MAX_FUNCTION_LINES) long[n === 1 ? f.name : `${f.name} #${n}`] = f.lines
  }
  const facadeViolations = sf.statements.filter(s =>
    !(ts.isExportDeclaration(s) && s.moduleSpecifier && s.exportClause && ts.isNamedExports(s.exportClause))).length
  return {
    long,
    fileLines: codeLines.size,
    wide: text.split(/\r?\n/).filter(l => [...l].length > MAX_LINE_WIDTH).length,
    code: kept.join(''),
    facadeViolations,
  }
}

const files = sources()
const measured = new Map(files.map(f => [f, measure(f)]))

// ── 实测：与预算同一个形状 ─────────────────────────────────────────────
const actual = { functions: {}, files: {}, wideLines: {}, facades: [], rules: {} }
for (const [file, m] of measured) {
  if (Object.keys(m.long).length) actual.functions[file] = m.long
  if (!CONTRACT.has(file) && m.fileLines > MAX_FILE_LINES) actual.files[file] = m.fileLines
  if (!CONTRACT.has(file) && m.wide > 0) actual.wideLines[file] = m.wide
}
actual.facades = FACADES.filter(f => measured.has(f) && measured.get(f).facadeViolations > 0)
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

// ── 预算 ─────────────────────────────────────────────────────────────
const budgetPath = join(root, BUDGET)
const NOTE = '结构闸的预算：今天超标的函数、文件、超宽行、还没拆的门面、不止一处的规则。只许变短变小，见 scripts/check-structure.mjs 顶上的说明。'
const serialize = b => `${JSON.stringify({ 说明: NOTE, functions: b.functions, files: b.files, wideLines: b.wideLines, facades: b.facades, rules: b.rules }, null, 2)}\n`
const empty = { functions: {}, files: {}, wideLines: {}, facades: [], rules: {} }
let budget = empty
if (existsSync(budgetPath)) {
  try {
    budget = { ...empty, ...JSON.parse(readFileSync(budgetPath, 'utf8')) }
  } catch (e) {
    console.log(`❌ ${BUDGET} 读不成 JSON：${e.message}`)
    process.exit(1)
  }
} else if (write) {
  mkdirSync(dirname(budgetPath), { recursive: true })
  writeFileSync(budgetPath, serialize(actual))
  console.log(`✅ 新建了 ${BUDGET}（按今天的实测）`)
  process.exit(0)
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
for (const file of new Set([...Object.keys(budget.functions), ...Object.keys(actual.functions)])) {
  compare(budget.functions[file] ?? {}, actual.functions[file] ?? {}, name => `${file} 的函数 ${name} `, `${MAX_FUNCTION_LINES} 行`, '行', '把它拆短')
}
compare(budget.files, actual.files, file => `${file} `, `${MAX_FILE_LINES} 行`, '行代码', '把它拆开')
compare(budget.wideLines, actual.wideLines, file => `${file} 超过 ${MAX_LINE_WIDTH} 列的行`, '0 行', '行', '把长行折短')
for (const file of actual.facades) {
  if (!budget.facades.includes(file)) over.push(`门面文件 ${file} 里只许有 export { … } from，现在有 ${measured.get(file).facadeViolations} 条别的语句（声明、import 或 export *）`)
}
for (const file of budget.facades) {
  if (!actual.facades.includes(file)) slack.push(`门面文件 ${file} 已经只剩逐名转出或不在了，预算的 facades 里还留着；把这一条删掉（${RATCHET}）`)
}
for (const rule of RULES) {
  const sites = ruleSites.get(rule.id)
  const b = budget.rules[rule.id]
  const where = rule.per === 'file' ? `${sites.length} 个文件` : `${sites.length} 处`
  if (sites.length > (b ?? 1)) over.push(`规则「${rule.what}」（${rule.id}）只许定义一处，现在有 ${where}${b ? `（预算 ${b}）` : ''}：${sites.join('、')}`)
  else if (b !== undefined && sites.length < b) slack.push(`规则「${rule.what}」（${rule.id}）现在 ${where}，预算还写着 ${b}；${sites.length > 1 ? `把预算改成 ${sites.length}` : '把这一条删掉'}（${RATCHET}）`)
}
for (const id of Object.keys(budget.rules)) {
  if (!RULES.some(r => r.id === id)) slack.push(`预算的 rules 里有没登记的规则 ${id}；把这一条删掉（${RATCHET}）`)
}

if (write) {
  if (over.length) {
    for (const line of over) console.log(`❌ ${line}`)
    console.log(`❌ 实测比预算大，--write 不放宽预算；先改代码`)
    process.exit(1)
  }
  if (slack.length) writeFileSync(budgetPath, serialize(actual))
  console.log(slack.length ? `✅ ${BUDGET} 收紧了 ${slack.length} 处` : `✅ ${BUDGET} 已经与实测一致`)
  process.exit(0)
}

for (const line of [...over, ...slack]) console.log(`❌ ${line}`)
if (over.length + slack.length) {
  if (slack.length) console.log(`   预算比实测宽的，跑 node scripts/check-structure.mjs --write 收紧`)
  process.exit(1)
}
const count = o => Object.values(o).length
const functionCount = Object.values(actual.functions).reduce((n, f) => n + count(f), 0)
const wideCount = Object.values(actual.wideLines).reduce((n, w) => n + w, 0)
console.log(`✅ 结构闸通过（${files.length} 个文件）。预算里还欠着：超长函数 ${functionCount} 个、超长文件 ${count(actual.files)} 个、` +
  `超宽行 ${wideCount} 行（${count(actual.wideLines)} 个文件）、没拆的门面 ${actual.facades.length} 个、不止一处的规则 ${count(actual.rules)} 条`)
