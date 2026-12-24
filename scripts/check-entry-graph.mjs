// 入口依赖闸，查三件事：
//   1. 浏览器能用的入口（主入口 index、客户端 client）**运行时**不许（直接或间接）引到会出网 / 只该在服务端的模块；
//   2. src/ 里没有运行时循环引用（拆文件时最容易悄悄引进来，出了环加载顺序就说不清）；
//   3. src/ 的子目录里不放 index.ts（入口只有 src/ 顶层那五个；目录入口会让「这个名字从哪来」多绕一层）。
// 只看运行时 import / export-from；`import type` / `export type` 编译后消失，不算。
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// 用法：node scripts/check-entry-graph.mjs [仓根]。不带参数查本仓。
const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'))
const BROWSER_SAFE = ['src/index.ts', 'src/client.ts']
// 服务端模块按文件名认，不列名单：三个服务端入口本身，加名字以它们为前缀的文件（放在哪一层都算）。
// 新拆出来的 service-*.ts / openalex-*.ts / http-*.ts 自动受保护，不用回来改这里。
const SERVER_ONLY_NAME = /^(service|openalex|http)(-.+)?\.ts$/
const isServerOnly = file => SERVER_ONLY_NAME.test(basename(file))
const IMPORT_RE = [
  /^\s*import\s+(?!type\b)[^'"]*?\bfrom\s+['"](\.[^'"]+)['"]/gm,
  /^\s*import\s+['"](\.[^'"]+)['"]/gm,
  /^\s*export\s+(?!type\b)[^'"]*?\bfrom\s+['"](\.[^'"]+)['"]/gm,
]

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
  for (const re of IMPORT_RE) for (const m of src.matchAll(re)) {
    const target = join(dirname(file), m[1]).split('\\').join('/') + '.ts'
    if (!existsSync(join(root, target))) throw new Error(`${file}: 解析不到 ${m[1]}`)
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
