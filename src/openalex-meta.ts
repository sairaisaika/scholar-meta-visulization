/**
 * OpenAlex 适配器各文件共用的小东西：出处常量、短编号、带名字的实体、日志里用的请求类别。
 * 不发请求、不认任何一组具体的查询；单独成文件是为了让各组查询与传输都能引它而不互相引。
 */

/** OpenAlex 的出处常量（适配器与计数装配共用）。 */
export const OPENALEX_PROVENANCE = {
  source_label: 'OpenAlex',
  license: 'CC0 1.0',
} as const

/** `https://openalex.org/T10537` → `T10537`；已是短 id 时原样回。 */
export function shortId(url: string | null | undefined): string | null {
  if (typeof url !== 'string' || url.length === 0) return null
  const tail = url.split('/').pop()
  return tail && tail.length > 0 ? tail : null
}

/**
 * 日志里只写请求的是哪一类，不写完整路径：查询串里有读者在看的标签，路径里有节点编号与文献编号。
 * `/autocomplete/topics?q=…` → `/autocomplete/topics`；`/topics/T123` → `/topics/:id`；`/works?filter=…` → `/works`。
 */
export function routeOf(path: string): string {
  const parts = path.split('?')[0]!.split('/').filter((p) => p.length > 0)
  const first = parts[0] ?? ''
  if (first === 'autocomplete') return `/${parts.slice(0, 2).join('/')}`
  return parts.length > 1 ? `/${first}/:id` : `/${first}`
}

interface RawNamed { id?: unknown; display_name?: unknown }
export const named = (v: unknown): { id: string; name: string } | null => {
  if (!v || typeof v !== 'object') return null
  const r = v as RawNamed
  const id = shortId(typeof r.id === 'string' ? r.id : null)
  const name = typeof r.display_name === 'string' ? r.display_name : null
  return id && name ? { id, name } : null
}
