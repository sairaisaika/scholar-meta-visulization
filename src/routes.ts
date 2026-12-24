/**
 * 读口路由表：路由名 → 挂在前缀后面的路径。全仓只有这一处写路径的字面量（结构闸查）。
 * 这是一个不引任何别的文件的叶子：服务端读口（http.ts）与浏览器客户端（client.ts）各自以原来的名字把它转出，
 * 谁也不必为了拿路径去引对方。不管每条路由怎么验参数、调服务的哪个方法（那在 http-routes.ts），也不管回来的东西怎么验形。
 */
export const EVIDENCE_ROUTES = {
  map: '/map',
  counts: '/counts',
  tag_counts: '/tags/counts',
  tag_graph: '/tags/graph',
} as const
export type EvidenceRoute = keyof typeof EVIDENCE_ROUTES
