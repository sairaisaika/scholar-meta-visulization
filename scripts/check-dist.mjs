// 产物闸：打包之后再核对一遍——
//   ① 五个入口的四种产物文件都在，ESM 与 CJS 都能加载（导出齐不齐由安装包闸 check-package.mjs 核对，CommonJS 与 ESM 各核一遍同一张名单）；
//   ② 浏览器入口（index / client）的产物里没有任何外部源的地址或服务端代码；
//   ③ 接入方只从主入口引一个与词典无关的函数时，打出来的包里没有词典的文案（核 ESM 的产物；CommonJS 的产物打包器本来就整个带上）。
//      产物是单文件，package.json 的 sideEffects 帮不上忙：模块顶层只要有一次打包器证明不了没有副作用的调用，
//      它够得着的东西就都摇不掉。打包用 tsup 自带的 esbuild，不另加依赖。
import { readFileSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'dist')
const require = createRequire(import.meta.url)
const ENTRIES = ['index', 'client', 'service', 'http', 'openalex']
// 只在服务端模块代码里出现的字符串（功能登记表里以数据形式出现的函数名不算，所以不用函数名当标记）
const SERVER_MARKERS = ['api.openalex.org', 'x-ratelimit-credits-used', '[evidence.service]', '[evidence.http]', '[evidence.openalex]']

let bad = 0
for (const entry of ENTRIES) {
  for (const file of [`${entry}.js`, `${entry}.mjs`, `${entry}.d.ts`, `${entry}.d.mts`]) {
    if (!existsSync(join(dist, file))) { console.log(`❌ 缺产物 dist/${file}`); bad++ }
  }
  // 只验加载得起来（加载失败会直接抛错）
  require(join(dist, `${entry}.js`))
  await import(pathToFileURL(join(dist, `${entry}.mjs`)).href)
}
for (const entry of ['index', 'client']) {
  for (const file of [`${entry}.js`, `${entry}.mjs`]) {
    const code = readFileSync(join(dist, file), 'utf8')
    for (const m of SERVER_MARKERS) if (code.includes(m)) { console.log(`❌ 浏览器入口产物 dist/${file} 里有服务端代码：${m}`); bad++ }
  }
}
// ③ 词典摇得掉：拿内置词典里所有够长的文案当标记（从产物里现取，不在这里抄一份）
const strings = (value, out = []) => {
  if (typeof value === 'string') out.push(value)
  else if (value && typeof value === 'object') for (const v of Object.values(value)) strings(v, out)
  return out
}
const { EVIDENCE_MESSAGES } = require(join(dist, 'index.js'))
const copy = [...new Set(strings(EVIDENCE_MESSAGES).filter(s => [...s].length >= 12))]
if (copy.length < 100) { console.log(`❌ 内置词典里够长的文案只找到 ${copy.length} 句，摇树这一条没东西可比`); bad++ }
const { build } = createRequire(require.resolve('tsup')).call(null, 'esbuild')
/** 把一段接入方代码打成一个包，回打出来的文本 */
const bundle = async contents => {
  const r = await build({ stdin: { contents, resolveDir: dist, loader: 'js' }, bundle: true, write: false, format: 'esm', platform: 'neutral', charset: 'utf8', logLevel: 'silent' })
  return r.outputFiles[0].text
}
// 词典之外的代码里碰巧有同一句话的（比如某个设置的缺省值）不算漏：漏了是整本都在，所以按「一成以上」判
const out = await bundle(`import { formatMessage } from './index.mjs'\nconsole.log(formatMessage('{a}', { a: 1 }))`)
const leaked = copy.filter(s => out.includes(s))
if (!out.includes('formatMessage')) { console.log('❌ 摇树的样本没把 formatMessage 打进去，这一条没查着东西'); bad++ }
if (leaked.length > copy.length / 10) {
  console.log(`❌ 只引 formatMessage 时，打出来的包里还带着词典的 ${leaked.length} 句文案（共 ${copy.length} 句，如「${leaked[0]}」）：`
    + 'dist/index.mjs 的模块顶层有摇不掉的调用，多半是少了 /* @__PURE__ */（见 src/messages/builtin.ts）')
  bad++
}
// 对照：真用到词典时文案要在包里——不然上面那一条查的是空气
const used = await bundle(`import { getMessages } from './index.mjs'\nconsole.log(getMessages('zh').view)`)
if (copy.filter(s => used.includes(s)).length < copy.length * 0.9) { console.log('❌ 引了 getMessages 的包里找不到词典的文案，摇树这一条的标记取错了'); bad++ }
if (bad) process.exit(1)
console.log(`✅ 产物齐全，浏览器入口的产物里没有服务端代码，只引一个与词典无关的函数时包里没有词典的文案（核对了 ${copy.length} 句）`)
