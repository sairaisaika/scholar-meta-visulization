/**
 * 仓库卫生：根目录不堆东西、每一项都登记过、文档找得到点得开、路由不指向空处、脚本都有人用。
 * 场景在 spec/hygiene.feature；分类表在 docs/wiki/Repository-map.md（本测试解析那两张表）。
 *
 * 只看「在不在、链没链上、登没登记」，不看内容对不对。
 * 文件清单取自 git：已跟踪的加上还没加进去、也没被忽略的（它们下一步就会被提交），再去掉工作区里已经删掉的。
 * 「存在」一律按这份清单判，不看本机磁盘：被忽略的本机文件（local/、dist/、node_modules/ 等）别人检出后拿不到，链到它们算断。
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'

const root = join(__dirname, '..')

/** 根目录的文件数上限。要加文件：先想能不能放进已有目录；确实要加，改这里并在 CHANGELOG 写为什么。 */
const MAX_ROOT_FILES = 16
/** 目录页：它们是出发点，不要求被别人收录。 */
const NAV_PAGES = new Set(['docs/wiki/Home.md', 'docs/wiki/_Sidebar.md'])
const HOME = 'docs/wiki/Home.md'
const MAP = 'docs/wiki/Repository-map.md'

const listed = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 })
const files = [...new Set(listed.stdout.split('\0').filter((f) => f !== '' && existsSync(join(root, f))))].sort()
const read = (file: string) => readFileSync(join(root, file), 'utf8')
const markdown = files.filter((f) => f.endsWith('.md'))
const tracked = new Set(files)
/** 清单里有这个文件，或有文件在这个目录下。 */
const inRepo = (path: string) => path === '.' || tracked.has(path) || files.some((f) => f.startsWith(`${path}/`))
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * 一篇 Markdown 里的相对链接（含图片），解析成相对仓根的路径；代码块与行内代码里的不算。
 * 三种写法都收：行内的 `](目标)`、HTML 的 `src="目标"` / `href="目标"`、引用式定义 `[标签]: 目标`（脚注 `[^1]:` 不是链接）。
 */
const LINK_FORMS = [
  /\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g,
  /\b(?:src|href)\s*=\s*["']([^"'\s>]+)["']/gi,
  /^ {0,3}\[(?!\^)[^\]\n]+\]:[ \t]*<?([^\s>]+)>?/gm,
]
function relativeLinks(file: string): { raw: string; target: string }[] {
  const text = read(file).replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '')
  const out: { raw: string; target: string }[] = []
  for (const m of LINK_FORMS.flatMap((form) => [...text.matchAll(form)])) {
    const raw = m[1]
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('#') || raw.startsWith('//')) continue
    const path = decodeURIComponent(raw.split('#')[0].split('?')[0])
    if (path === '') continue
    out.push({ raw, target: normalize(join(dirname(file), path)).replace(/\\/g, '/').replace(/\/$/, '') })
  }
  return out
}
const linkedFrom = (file: string) => new Set(relativeLinks(file).map((l) => l.target))

/** 仓库地图里某个小节下的表：第一格是反引号包着的路径。 */
function mapTable(heading: string): { path: string; cells: string[] }[] {
  const lines = read(MAP).split(/\r?\n/)
  const start = lines.findIndex((l) => l.trim() === `## ${heading}`)
  if (start < 0) return []
  const rows: { path: string; cells: string[] }[] = []
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('## ')) break
    const cells = line.split('|').slice(1, -1).map((c) => c.trim())
    const m = /^`([^`]+)`$/.exec(cells[0] ?? '')
    if (m) rows.push({ path: m[1].replace(/\/$/, ''), cells })
  }
  return rows
}

const rootFiles = files.filter((f) => !f.includes('/'))
const topLevel = [...new Set(files.map((f) => f.split('/')[0]))].sort()
const routes: { id: string; sources?: { path: string }[]; docs?: string[]; tests?: string[] }[] = JSON.parse(read('docs/wiki/routes.json')).routes

describe('仓库卫生', () => {
  it('取得到文件清单（取不到时下面的检查都是空转）', () => {
    expect(listed.status).toBe(0)
    expect(files.length).toBeGreaterThan(50)
    expect(markdown.length).toBeGreaterThan(10)
    expect(routes.length).toBeGreaterThan(0)
  })

  // @spec SMV-HYGIENE-001
  it(`仓根的文件不超过 ${MAX_ROOT_FILES} 个`, () => {
    expect(rootFiles.length).toBeLessThanOrEqual(MAX_ROOT_FILES)
  })

  describe('分类表', () => {
    const rows = mapTable('仓根的每一项')
    const registered = rows.map((r) => r.path)

    // @spec SMV-HYGIENE-002
    it('仓根的每个文件与目录都登记在仓库地图里', () => {
      expect(rows.length).toBeGreaterThan(0)
      expect(topLevel.filter((entry) => !registered.includes(entry))).toEqual([])
    })

    // @spec SMV-HYGIENE-002
    it('登记的每一行都写了是什么、谁读，而且不重复', () => {
      expect(rows.filter((r) => r.cells.length < 3 || r.cells.slice(1, 3).some((c) => c === '')).map((r) => r.path)).toEqual([])
      expect(registered.filter((p, i) => registered.indexOf(p) !== i)).toEqual([])
    })

    // @spec SMV-HYGIENE-003
    it('表里登记的每一项都还在仓根', () => {
      expect(registered.filter((entry) => !topLevel.includes(entry))).toEqual([])
    })
  })

  // @spec SMV-HYGIENE-004
  it('仓里的每张图片都被某篇 Markdown 引用', () => {
    const referenced = new Set(markdown.flatMap((f) => [...linkedFrom(f)]))
    const images = files.filter((f) => /\.(png|jpe?g|gif|svg|webp|avif|bmp|ico)$/i.test(f))
    expect(images.length).toBeGreaterThan(0)
    expect(images.filter((f) => !referenced.has(f))).toEqual([])
  })

  // @spec SMV-HYGIENE-005
  it('docs/ 下每个 md 都能从 Wiki 首页或 README 一步到达', () => {
    const reachable = new Set([HOME, 'README.md', 'README.en.md'].flatMap((f) => [...linkedFrom(f)]))
    const pages = markdown.filter((f) => f.startsWith('docs/') && !NAV_PAGES.has(f))
    expect(pages.length).toBeGreaterThan(0)
    expect(pages.filter((f) => !reachable.has(f))).toEqual([])
  })

  // @spec SMV-HYGIENE-006
  it('全仓 Markdown 的相对链接没有断的', () => {
    const broken = markdown.flatMap((f) => relativeLinks(f).filter((l) => !inRepo(l.target)).map((l) => `${f} → ${l.raw}`))
    expect(broken).toEqual([])
  })

  // @spec SMV-HYGIENE-007
  it('docs/wiki 的文件名不带年月', () => {
    const wiki = files.filter((f) => f.startsWith('docs/wiki/'))
    expect(wiki.length).toBeGreaterThan(0)
    // 年份后面跟月份或季度，连写、用 - _ . 隔开都算，在文件名的哪一段都算（2026-12、202612、2026_12、2026-Q4）
    const dated = /(?<!\d)(?:19|20)\d{2}[-_.]?(?:0[1-9]|1[0-2]|q[1-4])(?!\d)/i
    expect(wiki.filter((f) => dated.test(f.slice('docs/wiki/'.length)))).toEqual([])
  })

  // @spec SMV-HYGIENE-008
  it('状态页写的包版本等于 package.json 的版本', () => {
    const version: string = JSON.parse(read('package.json')).version
    const written = [...read('docs/wiki/Project-status.md').matchAll(/包版本\s*(\d+\.\d+\.\d+)/g)].map((m) => m[1])
    expect(written.length).toBeGreaterThan(0)
    expect(written.filter((v) => v !== version)).toEqual([])
  })

  // @spec SMV-HYGIENE-009
  it('每条路由指向的文档、源码与测试文件都存在', () => {
    const missing = routes.flatMap((r) =>
      [...(r.sources ?? []).map((s) => s.path), ...(r.docs ?? []), ...(r.tests ?? [])]
        .map((ref) => ref.split('#')[0])
        .filter((path) => !inRepo(path))
        .map((path) => `${r.id} → ${path}`))
    expect(missing).toEqual([])
  })

  // @spec SMV-HYGIENE-010
  it('docs/wiki 下每个 md 都被至少一条路由或首页收录', () => {
    const indexed = new Set([...routes.flatMap((r) => (r.docs ?? []).map((d) => d.split('#')[0])), ...linkedFrom(HOME)])
    const pages = markdown.filter((f) => f.startsWith('docs/wiki/') && !NAV_PAGES.has(f))
    expect(pages.filter((f) => !indexed.has(f))).toEqual([])
  })

  describe('脚本', () => {
    const scripts = files.filter((f) => /^scripts\/[^/]+$/.test(f))
    const manual = mapTable('只手动跑的脚本')
    // 调用＝一条命令：解释器（node / bash / sh）后面跟着这个脚本的路径。注释里提到、路径只是别的名字的一段、
    // 工作流里当触发路径列出来的，都不算。脚本里用变量拼出仓根的写法（"$scripts/x.mjs"、./scripts/x.sh）算。
    const withoutComments = (file: string) => {
      const text = read(file)
      return /\.(ya?ml|sh)$/.test(file)
        ? text.replace(/(^|\s)#.*$/gm, '$1')
        : text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')
    }
    const calls = (text: string, script: string) =>
      new RegExp(`(?:^|[\\s;&|(\`'"])(?:node|bash|sh)(?:\\s+-[\\w-]+)*\\s+["']?(?:\\$|\\./)?${escapeRegExp(script)}(?![\\w.-])`, 'm').test(text)
    const entryText = [
      ...Object.values(JSON.parse(read('package.json')).scripts as Record<string, string>),
      ...files.filter((f) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f)).map(withoutComments),
    ].join('\n')
    // 有人调用＝包的脚本入口或工作流调用了它，或被一个已经有人调用的脚本调用（一层层往下找）。
    const used = new Set(scripts.filter((f) => calls(entryText, f)))
    for (let grew = true; grew;) {
      grew = false
      const text = [...used].map(withoutComments).join('\n')
      for (const f of scripts) if (!used.has(f) && calls(text, f)) { used.add(f); grew = true }
    }

    // @spec SMV-HYGIENE-011
    it('scripts/ 顶层每个文件都有人调用，或登记在手动表里', () => {
      expect(scripts.length).toBeGreaterThan(0)
      const exempt = manual.map((r) => r.path)
      expect(scripts.filter((f) => !used.has(f) && !exempt.includes(f))).toEqual([])
    })

    // @spec SMV-HYGIENE-011
    it('手动表里的每一项都存在、写了原因，而且确实没人调用', () => {
      expect(manual.filter((r) => !scripts.includes(r.path) || (r.cells[1] ?? '') === '' || used.has(r.path)).map((r) => r.path)).toEqual([])
    })
  })
})
