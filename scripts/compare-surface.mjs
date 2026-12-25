// 入口的类型面与词典的整串：搬文件、拆文件时用它比「搬之前」与「搬之后」。
// 不进 pnpm check（登记在仓库地图的手动表里）；`test/type-surface.test.ts` 用 --print 取类型面钉快照，规则只在这一处。
//
// 用法：
//   node scripts/compare-surface.mjs --print [仓根]      印这棵树的类型面（JSON，一个入口一组行）
//   node scripts/compare-surface.mjs <提交甲> [提交乙]   比两个提交；不写乙就拿工作区比。有差异时退出码 1
//
// 类型面的一行＝一个导出名 + 它展开一层之后的样子，按结构印，不按声明的写法印：
//   · 能调用的值（function 声明，或赋了函数的 const）印完整签名：类型参数、参数名与类型、返回类型；
//   · 别的值印它的类型（`as const` 的表印出每个字面量）；
//   · 类型（interface 与 type 一样看待）印展开后的内容：对象类型印「成员: 类型」（按名字排），联合印成员（按文字排）。
// 成员里提到的别的有名字的类型只印名字，不再往下展开——它自己那一行会印。
// 所以不红的改写有：interface 与等价的对象类型别名互换、function 与等价的箭头函数 const 互换、联合成员换次序、
// 声明换文件或换先后。会红的：参数或成员的类型变了、返回类型变了、联合多了少了成员、丢了 as const、泛型的约束或缺省变了。
// 认不出的（照样会红，尽管对接入方等价）：把成员的类型从一个有名字的类型换成逐字相同的匿名写法，或反过来；可选成员写不写 `| undefined`。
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
  const F = ts.SymbolFlags, T = ts.TypeFlags, O = ts.ObjectFlags
  const FORMAT = ts.TypeFormatFlags.NoTruncation
  const plain = (type) => checker.typeToString(type, undefined, FORMAT)
  const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
  const typeParams = (list) => (list?.length ? `<${list.map((tp) => {
    const c = tp.getConstraint(), d = tp.getDefault()
    return tp.symbol.name + (c ? ` extends ${print(c)}` : '') + (d ? ` = ${print(d)}` : '')
  }).join(', ')}>` : '')
  /** 一个调用签名：类型参数、参数（名字、可选、类型）、返回类型（类型谓词照原样） */
  const signature = (sig, arrow = ' => ') => {
    const ps = sig.parameters.map((p) => {
      const d = p.valueDeclaration
      return (d && d.dotDotDotToken ? '...' : '') + p.name + (d && (d.questionToken || d.initializer) ? '?' : '') + ': ' + print(checker.getTypeOfSymbol(p))
    })
    const pred = checker.getTypePredicateOfSignature(sig)
    const asserts = pred && (pred.kind === ts.TypePredicateKind.AssertsThis || pred.kind === ts.TypePredicateKind.AssertsIdentifier)
    const ret = pred
      ? `${asserts ? 'asserts ' : ''}${pred.parameterName ?? 'this'}${pred.type ? ` is ${print(pred.type)}` : ''}`
      : print(checker.getReturnTypeOfSignature(sig))
    return `${typeParams(sig.typeParameters)}(${ps.join(', ')})${arrow}${ret}`
  }
  /** 成员的名字。以内置符号为名的成员（如迭代器），编译器记成「__@iterator@编号」；编号随装载先后变，不是类型的一部分，去掉 */
  const memberName = (p) => p.name.replace(/^(__@.+)@\d+$/, '$1')
  /** 对象类型的成员：调用签名、构造签名、索引签名、属性（按名字排）。方法与函数类型的属性印成一样 */
  const memberLines = (type) => {
    const lines = []
    for (const s of checker.getSignaturesOfType(type, ts.SignatureKind.Call)) lines.push(signature(s, ': '))
    for (const s of checker.getSignaturesOfType(type, ts.SignatureKind.Construct)) lines.push(`new ${signature(s, ': ')}`)
    for (const info of checker.getIndexInfosOfType(type)) lines.push(`${info.isReadonly ? 'readonly ' : ''}[${print(info.keyType)}]: ${print(info.type)}`)
    const props = checker.getPropertiesOfType(type).map((p) => {
      // `as const` 出来的只读不写在声明上，记在编译器给这个成员的标记里（8 ＝ 只读）
      const readonly = p.declarations?.some((d) => ts.getCombinedModifierFlags(d) & ts.ModifierFlags.Readonly) || ((p.links?.checkFlags ?? p.checkFlags ?? 0) & 8)
      return `${readonly ? 'readonly ' : ''}${memberName(p)}${p.flags & F.Optional ? '?' : ''}: ${print(checker.getTypeOfSymbol(p))}`
    })
    return [...lines, ...props.sort(byText)]
  }
  const stack = new Set()
  /**
   * 把一个类型印成文字。联合与交叉的成员按文字排序（编译器内部的次序会随「先查到谁」变，搬文件不该让它变）；
   * 有名字的类型（接口、类、类型别名）只印名字与类型实参，不展开——它自己那一行会印；top 为真时展开这一层。
   */
  function print(type, top = false) {
    if (!top && type.aliasSymbol) return type.aliasSymbol.name + (type.aliasTypeArguments?.length ? `<${type.aliasTypeArguments.map((t) => print(t)).join(', ')}>` : '')
    if (type.flags & (T.Boolean | T.EnumLike)) return plain(type)
    if (type.isUnion()) {
      let parts = [...new Set(type.types.map((t) => print(t)))]
      if (parts.includes('true') && parts.includes('false')) parts = [...parts.filter((x) => x !== 'true' && x !== 'false'), 'boolean']
      return parts.map((x) => (x.includes(' => ') ? `(${x})` : x)).sort(byText).join(' | ')
    }
    if (type.isIntersection()) return type.types.map((t) => print(t)).map((x) => (x.includes(' | ') || x.includes(' => ') ? `(${x})` : x)).sort(byText).join(' & ')
    if (!(type.flags & T.Object)) return plain(type)
    if (checker.isArrayType(type)) {
      const el = print(checker.getTypeArguments(type)[0])
      const name = type.symbol?.name === 'ReadonlyArray' ? 'readonly ' : ''
      return `${name}${/[ |&]/.test(el) && !el.startsWith('{') ? `(${el})` : el}[]`
    }
    if (checker.isTupleType(type)) return plain(type)
    const named = type.symbol && type.symbol.flags & (F.Interface | F.Class)
    if (named && !top) {
      const args = type.objectFlags & O.Reference ? checker.getTypeArguments(type) : []
      return type.symbol.name + (args.length ? `<${args.map((t) => print(t)).join(', ')}>` : '')
    }
    if (type.objectFlags & O.Mapped || stack.has(type)) return plain(type)
    stack.add(type)
    try {
      const lines = memberLines(type)
      const calls = checker.getSignaturesOfType(type, ts.SignatureKind.Call)
      if (calls.length === 1 && lines.length === 1) return signature(calls[0])
      return lines.length ? `{ ${lines.join('; ')} }` : '{}'
    } finally { stack.delete(type) }
  }
  /** 声明上写的类型参数（接口与类型别名） */
  const declaredParams = (sym) => {
    const decl = sym.declarations?.find((d) => (ts.isInterfaceDeclaration(d) || ts.isTypeAliasDeclaration(d) || ts.isClassDeclaration(d)) && d.typeParameters)
    return typeParams(decl?.typeParameters?.map((n) => checker.getTypeAtLocation(n)))
  }
  const describe = (exported) => {
    const sym = exported.flags & F.Alias ? checker.getAliasedSymbol(exported) : exported
    const parts = []
    if (sym.flags & F.Class) {
      const statics = checker.getTypeOfSymbol(sym)
      parts.push(`class${declaredParams(sym)} { ${[...memberLines(statics).map((l) => `static ${l}`), ...memberLines(checker.getDeclaredTypeOfSymbol(sym))].join('; ')} }`)
    } else if (sym.flags & F.Enum) {
      parts.push(`enum { ${[...(sym.exports?.values() ?? [])].map((m) => `${m.name} = ${JSON.stringify(checker.getConstantValue(m.valueDeclaration))}`).join(', ')} }`)
    } else if (sym.flags & (F.Function | F.Variable)) {
      // 值：能调用的（function 声明，或赋了函数的 const）印签名；别的印它的类型。按结构认，不按声明的写法认
      const type = checker.getTypeOfSymbol(sym)
      const calls = checker.getSignaturesOfType(type, ts.SignatureKind.Call)
      if (calls.length && checker.getPropertiesOfType(type).length === 0) parts.push(calls.map((s) => `function${signature(s, ': ')}`).join(' | '))
      else parts.push(`const: ${print(type, true)}`)
    }
    // 类型：接口与类型别名一样看待，印展开一层之后的样子（对象类型印成员，联合印成员，别的印文字）
    if (sym.flags & (F.Interface | F.TypeAlias)) parts.push(`type${declaredParams(sym)} = ${print(checker.getDeclaredTypeOfSymbol(sym), true)}`)
    if (sym.flags & F.Module && !(sym.flags & F.Enum)) parts.push('namespace')
    return `${exported.name}: ${parts.join(' + ') || '?'}`
  }
  const out = {}
  for (const [name, file] of entries) {
    const source = program.getSourceFile(file)
    const mod = source && checker.getSymbolAtLocation(source)
    if (!mod) throw new Error(`读不到入口 ${file}`)
    // 先按名字排好再逐个印：编译器给类型编号的先后只跟这个次序有关，不跟文件放在哪有关
    out[name] = checker.getExportsOfModule(mod).sort((a, b) => byText(a.name, b.name)).map(describe).sort()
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
