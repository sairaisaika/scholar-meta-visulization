// 入口依赖闸，查三件事：
//   1. 浏览器能用的入口（主入口 index、客户端 client）**运行时**不许（直接或间接）引到会出网 / 只该在服务端的模块；
//   2. src/ 里没有运行时循环引用（拆文件时最容易悄悄引进来，出了环加载顺序就说不清）；
//   3. src/ 的子目录里不放 index.ts（入口只有 src/ 顶层那五个；目录入口会让「这个名字从哪来」多绕一层）。
// 只看运行时的引用：`import … from`、只为副作用的 `import '…'`、`export … from`、`export * from`、动态 `import('…')`、`require('…')`。
// 只引类型的不算（编译后消失）：`import type`、`export type … from`，以及花括号里每个名字都带 `type` 的写法。
// 引用是从语法树里取的，不靠正则：注释里的引号、跨行的写法、两条语句挨在一起，都不会认错。
// 认不出的：`import { A } from` 而 A 其实只当类型用（编译后同样消失）——这里按运行时算，偏严；写成 `import type` 就不算了。
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

// 用法：node scripts/check-entry-graph.mjs [仓根]。不带参数查本仓。
const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'))
const BROWSER_SAFE = ['src/index.ts', 'src/client.ts']
// 服务端模块按文件名认，不列名单：三个服务端入口本身，加名字以它们为前缀的文件（放在哪一层都算）。
// 新拆出来的 service-*.ts / openalex-*.ts / http-*.ts 自动受保护，不用回来改这里。
const SERVER_ONLY_NAME = /^(service|openalex|http)(-.+)?\.ts$/
const isServerOnly = file => SERVER_ONLY_NAME.test(basename(file))

/** 花括号里的名字是不是个个都带 `type`（`import { type A, type B } from`：没有一个值，编译后整句消失） */
const allTypeOnly = named => named.elements.length > 0 && named.elements.every(e => e.isTypeOnly)
/** 一个文件里运行时引用的模块名（只要相对路径的），从语法树里取 */
function runtimeSpecifiers(file, text) {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const out = []
  const add = node => { if (node && ts.isStringLiteralLike(node) && node.text.startsWith('.')) out.push(node.text) }
  const visit = node => {
    if (ts.isImportDeclaration(node)) {
      const c = node.importClause
      const typeOnly = c && (c.isTypeOnly || (!c.name && c.namedBindings && ts.isNamedImports(c.namedBindings) && allTypeOnly(c.namedBindings)))
      if (!typeOnly) add(node.moduleSpecifier)
    } else if (ts.isExportDeclaration(node)) {
      const typeOnly = node.isTypeOnly || (node.exportClause && ts.isNamedExports(node.exportClause) && allTypeOnly(node.exportClause))
      if (!typeOnly) add(node.moduleSpecifier)
    } else if (ts.isImportEqualsDeclaration(node)) {
      if (!node.isTypeOnly && ts.isExternalModuleReference(node.moduleReference)) add(node.moduleReference.expression)
    } else if (ts.isCallExpression(node) && node.arguments.length >= 1
      && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      add(node.arguments[0])
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return out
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

const depsCache = new Map()
function deps(file) {
  if (depsCache.has(file)) return depsCache.get(file)
  const src = readFileSync(join(root, file), 'utf8')
  const out = new Set()
  for (const spec of runtimeSpecifiers(file, src)) {
    const base = join(dirname(file), spec).split('\\').join('/')
    // 模块名可以不带后缀、带 .js / .ts 后缀，或指一个目录（取它的 index.ts）
    const target = [`${base}.ts`, base.replace(/\.[cm]?js$/, '.ts'), base, `${base}/index.ts`].find(t => t.endsWith('.ts') && existsSync(join(root, t)))
    if (!target) throw new Error(`${file}: 解析不到 ${spec}`)
    out.add(target)
  }
  depsCache.set(file, out)
  return out
}

let bad = 0
for (const entry of BROWSER_SAFE) {
  const seen = new Map([[entry, null]])
  const queue = [entry]
  while (queue.length) {
    const f = queue.shift()
    for (const d of deps(f)) if (!seen.has(d)) { seen.set(d, f); queue.push(d) }
  }
  for (const s of [...seen.keys()].filter(isServerOnly).sort()) {
    const chain = [s]
    for (let p = seen.get(s); p; p = seen.get(p)) chain.unshift(p)
    console.log(`❌ 浏览器入口 ${entry} 运行时引到了服务端模块：${chain.join(' → ')}`)
    bad++
  }
}

const all = sources()

// 运行时环：深度优先，走到一个还在栈里的文件就是一个环。每个环只报一次（从哪个文件进去都是同一个）。
const state = new Map() // 1 = 在栈里，2 = 查完了
const stack = []
const reported = new Set()
function visit(file) {
  state.set(file, 1)
  stack.push(file)
  for (const d of deps(file)) {
    if (state.get(d) === 1) {
      const cycle = stack.slice(stack.indexOf(d))
      const key = [...cycle].sort().join('|')
      if (!reported.has(key)) {
        reported.add(key)
        console.log(`❌ src/ 里有运行时循环引用：${[...cycle, d].join(' → ')}`)
        bad++
      }
    } else if (!state.has(d)) visit(d)
  }
  stack.pop()
  state.set(file, 2)
}
for (const f of all) if (!state.has(f)) visit(f)

for (const f of all) {
  if (basename(f) === 'index.ts' && f !== 'src/index.ts') {
    console.log(`❌ src/ 的子目录里不放 index.ts：${f}`)
    bad++
  }
}

if (bad) process.exit(1)
console.log('✅ 浏览器入口的依赖图干净')
