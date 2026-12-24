// 入口的类型面与词典的整串：搬文件、拆文件时用它比「搬之前」与「搬之后」。
// 不进 pnpm check（登记在仓库地图的手动表里）；`test/type-surface.test.ts` 用 --print 取类型面钉快照，规则只在这一处。
//
// 用法：
//   node scripts/compare-surface.mjs --print [仓根]      印这棵树的类型面（JSON，一个入口一组行）
//   node scripts/compare-surface.mjs <提交甲> [提交乙]   比两个提交；不写乙就拿工作区比。有差异时退出码 1
//
// 类型面的一行＝一个导出名 + 它是什么 + 一层文字：函数印参数名，接口与对象类型印成员名（按名字排），别的只印种类。
// 只印这一层：参数与成员的类型、返回类型、联合的成员都不印，免得等价的改写也算差异。
// 词典的整串＝JSON.stringify(EVIDENCE_MESSAGES)：键、键序、文字都在里面。
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const ts = require('typescript')

/** 入口名 → 源文件，取自那棵树自己的 package.json */
function entriesOf(root) {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  return Object.entries(pkg.exports).map(([k, v]) => [k === '.' ? pkg.name : `${pkg.name}/${k.slice(2)}`, join(root, v)])
}

/** 五个入口各自导出的名字（值与类型都算），一名一行 */
export function typeSurface(root) {
  const entries = entriesOf(root)
  const program = ts.createProgram(entries.map(([, file]) => file), {
    noEmit: true, skipLibCheck: true, strict: true, types: [],
    target: ts.ScriptTarget.ES2017, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ['lib.dom.d.ts', 'lib.es2022.d.ts'],
  })
  const checker = program.getTypeChecker()
  const F = ts.SymbolFlags
  const members = (type) => checker.getPropertiesOfType(type).map((p) => p.name + (p.flags & F.Optional ? '?' : '')).sort()
  const params = (sig) => sig.parameters.map((p) => {
    const d = p.valueDeclaration
    return (d && d.dotDotDotToken ? '...' : '') + p.name + (d && (d.questionToken || d.initializer) ? '?' : '')
  }).join(', ')
  const describe = (exported) => {
    const sym = exported.flags & F.Alias ? checker.getAliasedSymbol(exported) : exported
    const parts = []
    if (sym.flags & F.Function) parts.push(checker.getSignaturesOfType(checker.getTypeOfSymbol(sym), ts.SignatureKind.Call).map((s) => `function(${params(s)})`).join(' | '))
    if (sym.flags & F.Class) parts.push('class')
    if (sym.flags & F.Enum) parts.push('enum')
    if (sym.flags & F.Variable) parts.push('const')
    if (sym.flags & F.Interface) parts.push(`interface { ${members(checker.getDeclaredTypeOfSymbol(sym)).join(', ')} }`)
    if (sym.flags & F.TypeAlias) {
      const type = checker.getDeclaredTypeOfSymbol(sym)
      const literal = sym.declarations?.some((d) => ts.isTypeAliasDeclaration(d) && ts.isTypeLiteralNode(d.type))
      parts.push(literal ? `type { ${members(type).join(', ')} }` : 'type')
    }
    if (sym.flags & F.Module) parts.push('namespace')
    return `${exported.name}: ${parts.join(' + ') || '?'}`
  }
  const out = {}
  for (const [name, file] of entries) {
    const source = program.getSourceFile(file)
    const mod = source && checker.getSymbolAtLocation(source)
    if (!mod) throw new Error(`读不到入口 ${file}`)
    out[name] = checker.getExportsOfModule(mod).map(describe).sort()
  }
  return out
}

/** 把一棵树的 src/ 逐个文件转成 CommonJS 放进临时目录，加载词典，回整串 */
export function messagesString(root) {
  const out = mkdtempSync(join(tmpdir(), 'surface-js-'))
  try {
    writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}')
    const walk = (dir, rel) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory()) { mkdirSync(join(out, rel, e.name), { recursive: true }); walk(join(dir, e.name), join(rel, e.name)); continue }
        if (!e.name.endsWith('.ts')) continue
        const js = ts.transpileModule(readFileSync(join(dir, e.name), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
        writeFileSync(join(out, rel, e.name.replace(/\.ts$/, '.js')), js.outputText)
      }
    }
    walk(join(root, 'src'), '.')
    return JSON.stringify(require(join(out, 'index.js')).EVIDENCE_MESSAGES)
  } finally { rmSync(out, { recursive: true, force: true }) }
}

/** 词典里每句话的路径，按键序排成一列（比差异时说得出是哪一句） */
function leaves(value, path = '', acc = []) {
  if (value !== null && typeof value === 'object') for (const [k, v] of Object.entries(value)) leaves(v, path ? `${path}.${k}` : k, acc)
  else acc.push(`${path} = ${JSON.stringify(value)}`)
  return acc
}

/** 取一个提交的 src/ 与 package.json 到临时目录；不给提交就是工作区 */
function treeOf(ref) {
  if (!ref) return { root: repo, label: '工作区', done: () => {} }
  const root = mkdtempSync(join(tmpdir(), 'surface-tree-'))
  const tar = execFileSync('git', ['-C', repo, 'archive', ref, 'src', 'package.json'], { maxBuffer: 1 << 28 })
  execFileSync('tar', ['-x', '-C', root], { input: tar })
  return { root, label: ref, done: () => rmSync(root, { recursive: true, force: true }) }
}

function diffLines(title, a, b) {
  const inA = new Set(a), inB = new Set(b)
  const gone = a.filter((x) => !inB.has(x)), added = b.filter((x) => !inA.has(x))
  if (!gone.length && !added.length) return a.join('\n') === b.join('\n') ? 0 : (console.log(`❌ ${title}：内容相同，顺序变了`), 1)
  console.log(`❌ ${title}：`)
  for (const x of gone) console.log(`  - ${x}`)
  for (const x of added) console.log(`  + ${x}`)
  return 1
}

function main(argv) {
  if (argv[0] === '--print') {
    process.stdout.write(JSON.stringify(typeSurface(resolve(argv[1] ?? repo))))
    return 0
  }
  if (!argv[0] || argv[0].startsWith('-')) {
    console.log('用法：node scripts/compare-surface.mjs --print [仓根] | <提交甲> [提交乙]')
    return 2
  }
  const a = treeOf(argv[0]), b = treeOf(argv[1])
  try {
    const sa = typeSurface(a.root), sb = typeSurface(b.root)
    let bad = 0
    for (const entry of [...new Set([...Object.keys(sa), ...Object.keys(sb)])]) bad += diffLines(`${entry} 的导出`, sa[entry] ?? [], sb[entry] ?? [])
    const ma = JSON.parse(messagesString(a.root)), mb = JSON.parse(messagesString(b.root))
    bad += diffLines('词典（键、键序、文字）', leaves(ma), leaves(mb))
    if (bad) return 1
    const names = Object.values(sb).reduce((n, lines) => n + lines.length, 0)
    console.log(`✅ ${a.label} 与 ${b.label}：五个入口共 ${names} 个导出名一致，词典 ${leaves(mb).length} 句逐字一致、键序一致`)
    return 0
  } finally { a.done(); b.done() }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)))
