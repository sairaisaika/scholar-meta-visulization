/**
 * 路由表与两张以路由名为键的表（服务端的分发表、客户端的验形表）：
 *   ① 路由表只有一份，服务端与客户端以各自原来的名字转出的是同一份；插件清单里的路由也取自它；
 *   ② 分发表逐条对得上路由表与设置里的开关；按路径认路由只认整段；
 *   ③ 路由表加了一条而分发表或验形表没写：真的编一遍，类型检查失败（场景要的就是这个）。
 */
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import ts from 'typescript'
import { EVIDENCE_ROUTES } from '../src/routes'
import { EVIDENCE_ROUTES as HTTP_ROUTES } from '../src/http'
import { EVIDENCE_CLIENT_ROUTES } from '../src/client'
import { READ_ROUTES, isRouteClosed, readRouteAt } from '../src/http-routes'
import { buildPluginManifest } from '../src/manifest'
import { EVIDENCE_SETTINGS, defaultSettings } from '../src/settings'

const repo = resolve(__dirname, '..')
const source = (file: string) => readFileSync(join(repo, 'src', file), 'utf8')
/** 去掉注释之后的源码（注释里提到的不算） */
const code = (file: string) => source(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

describe('路由表只有一份', () => {
  it('四条读口的名字与路径', () => {
    expect(EVIDENCE_ROUTES).toEqual({ map: '/map', counts: '/counts', tag_counts: '/tags/counts', tag_graph: '/tags/graph' })
    expect(Object.keys(EVIDENCE_ROUTES)).toEqual(['map', 'counts', 'tag_counts', 'tag_graph'])
  })

  it('服务端与客户端转出的就是这一份；插件清单里的路由是它的一份拷贝', () => {
    expect(HTTP_ROUTES).toBe(EVIDENCE_ROUTES)
    expect(EVIDENCE_CLIENT_ROUTES).toBe(EVIDENCE_ROUTES)
    const manifest = buildPluginManifest({ version: '0.0.0' })
    expect(manifest.routes).toEqual(EVIDENCE_ROUTES)
    expect(manifest.routes).not.toBe(EVIDENCE_ROUTES)
  })

  it('路由表文件是叶子：不引任何别的文件', () => {
    expect(code('routes.ts')).not.toMatch(/\b(?:import|require)\b|\bfrom\s+['"]/)
  })

  it('功能登记表与插件清单从路由表文件拿，不绕到服务端读口或客户端', () => {
    for (const file of ['features.ts', 'manifest.ts']) {
      expect(code(file)).toMatch(/from '\.\/routes'/)
      expect(code(file)).not.toMatch(/from '\.\/(?:client|http)'/)
    }
  })
})

describe('服务端的分发表', () => {
  // @spec SMV-READABILITY-015
  it('键与路由表一一对应、次序相同；每条写明由哪个开关管、由谁处理', () => {
    expect(Object.keys(READ_ROUTES)).toEqual(Object.keys(EVIDENCE_ROUTES))
    expect(Object.fromEntries(Object.entries(READ_ROUTES).map(([name, r]) => [name, r.enabledBy]))).toEqual({
      map: 'http.route.map', counts: 'http.route.counts', tag_counts: 'http.route.tagCounts', tag_graph: 'http.route.tagGraph',
    })
    for (const r of Object.values(READ_ROUTES)) expect(typeof r.handle).toBe('function')
  })

  // @spec SMV-READABILITY-015
  it('开关与设置注册表对得上：每个 http.route.* 开关恰好管一条读口，都是布尔、缺省开着', () => {
    const defs = EVIDENCE_SETTINGS.filter((d) => d.key.startsWith('http.route.'))
    expect(defs.map((d) => d.type)).toEqual(defs.map(() => 'boolean'))
    const switches: string[] = defs.map((d) => d.key)
    expect(Object.values(READ_ROUTES).map((r) => r.enabledBy).sort()).toEqual(switches.sort())
    const settings = defaultSettings()
    for (const r of Object.values(READ_ROUTES)) {
      expect(settings[r.enabledBy]).toBe(true)
      expect(isRouteClosed(r, settings)).toBe(false)
      expect(isRouteClosed(r, { ...settings, [r.enabledBy]: false })).toBe(true)
    }
  })

  it('一条读口关了，不连带别的', () => {
    const settings = { ...defaultSettings(), 'http.route.counts': false }
    expect(Object.entries(READ_ROUTES).filter(([, r]) => isRouteClosed(r, settings)).map(([name]) => name)).toEqual(['counts'])
  })

  // @spec SMV-READABILITY-015
  it('按路径认路由：只认整段路径；不在表里的、对象自带的名字、没落在前缀下的（null）都不是', () => {
    for (const [name, path] of Object.entries(EVIDENCE_ROUTES)) expect(readRouteAt(path)).toBe(READ_ROUTES[name as keyof typeof READ_ROUTES])
    for (const path of ['/', '', '/MAP', '/map/', '/map/x', 'map', '/tags', '/tag_counts', 'constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      expect(readRouteAt(path)).toBeNull()
    }
    expect(readRouteAt(null)).toBeNull()
  })

  // @spec SMV-READABILITY-015
  it('读口入口里没有按路由的分支，也不再自己列开关：认路由、看开关都交给分发表', () => {
    const http = code('http.ts')
    expect(http).not.toMatch(/\bswitch\s*\(|\bcase\s/)
    expect(http).not.toMatch(/http\.route\./)
    expect(http).toMatch(/readRouteAt\(route\)/)
    expect(http).toMatch(/await target\.handle\(/)
  })

  it('处理函数只靠交进来的那几样：参数对象只要 get 与 has 两个方法', async () => {
    const seen: unknown[] = []
    const service = { getTagGraph: async (q: unknown) => { seen.push(q); return { ok: true, data: 'graph' } } }
    const params: Record<string, string> = { focus: 'sleep', max_nodes: '7' }
    const response = await READ_ROUTES.tag_graph.handle({
      q: { get: (name) => params[name] ?? null, has: (name) => name in params },
      service: service as never,
      done: (r) => new Response(JSON.stringify(r)),
      bad: () => new Response('bad', { status: 400 }),
    })
    expect(await response.json()).toEqual({ ok: true, data: 'graph' })
    expect(seen).toEqual([{ focus: 'sleep', minSupport: undefined, maxNodes: 7 }])
  })
})

/**
 * 场景要的是「类型检查失败」，所以真的编一遍：把路由表文件在内存里换成多了一条路由的版本（磁盘上的文件不动），
 * 用 `src/` 自己的编译选项查分发表与客户端两个文件的类型。
 */
// @spec SMV-READABILITY-015
describe('路由表加了一条却没写分发与验形：类型检查失败', () => {
  const routesFile = join(repo, 'src', 'routes.ts')
  const dispatchFile = join(repo, 'src', 'http-routes.ts')
  const clientFile = join(repo, 'src', 'client.ts')
  const routes = readFileSync(routesFile, 'utf8')
  const config = ts.parseJsonConfigFileContent(ts.readConfigFile(join(repo, 'tsconfig.src.json'), ts.sys.readFile).config, ts.sys, repo)
  /** 用给定的路由表正文查两个文件的类型，回「文件名: 报错文字」 */
  const diagnose = (routesText: string): string[] => {
    const host = ts.createCompilerHost(config.options)
    const read = host.readFile.bind(host)
    const same = (file: string) => resolve(file) === routesFile
    host.readFile = (file) => (same(file) ? routesText : read(file))
    const getSourceFile = host.getSourceFile.bind(host)
    host.getSourceFile = (file, languageVersion, ...rest) =>
      (same(file) ? ts.createSourceFile(file, routesText, languageVersion, true) : getSourceFile(file, languageVersion, ...rest))
    const program = ts.createProgram({ rootNames: [dispatchFile, clientFile], options: config.options, host })
    return ts.getPreEmitDiagnostics(program)
      .filter((d) => d.file && [dispatchFile, clientFile].includes(resolve(d.file.fileName)))
      .map((d) => `${resolve(d.file!.fileName) === dispatchFile ? 'http-routes.ts' : 'client.ts'}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`)
  }
  const LAST = "  tag_graph: '/tags/graph',\n"

  it('对照：路由表原样时，两个文件都没有类型错误', () => {
    expect(diagnose(routes)).toEqual([])
  })

  it('路由表多了一条：分发表与验形表都报错，并点出少的是哪一条', () => {
    // 这一行在路由表里恰好出现一次，换错了地方这里先红
    expect(routes.split(LAST).length - 1).toBe(1)
    const errors = diagnose(routes.replace(LAST, `${LAST}  tag_export: '/tags/export',\n`))
    const dispatch = errors.filter((e) => e.startsWith('http-routes.ts: '))
    const client = errors.filter((e) => e.startsWith('client.ts: '))
    expect(dispatch).toHaveLength(1)
    expect(dispatch[0]).toMatch(/Property 'tag_export' is missing/)
    expect(client.length).toBeGreaterThan(0)
    expect(client.join('\n')).toMatch(/tag_export/)
  })
})
