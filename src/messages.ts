/**
 * 消费端词典——引擎下发的每一个**键**（图注限定、画不了的原因、降级原因、绑定状态、入库问题……）在这里都有一句人话。
 * ─────────────────────────────────────────────────────────────────────────────
 * 【完整性是编译期保证的】每一节都是 `Record<某个契约联合类型, string>`：契约里加一个键而词典没跟上，`tsc` 直接红。
 * 这就是「每个生产出来的键都有消费端」的最底层一环（功能级的见 features.ts）。
 * 【宿主要更多语言】照 `EvidenceMessageCatalog` 写一份（类型会逼你写全），传给 present.ts 的任何函数（`{ messages }`）；
 * 或者 `mergeMessages(EVIDENCE_MESSAGES.zh, { caveat: { … } })` 只改几句。
 * 【占位符】`{name}` 形式；中英两份模板的占位符集合必须相同（测试钉着）。
 *
 * 【文件】这里只做逐名转出：类型在 messages/catalog.ts，文案按主题分在 messages/sections/ 与 messages/text/（同一组键的中英上下相邻），
 * 拼成整本在 messages/builtin.ts，三个小工具在 messages/format.ts。
 */
export { BINDING_BADGES } from './messages/catalog'
export type { BindingBadge, EvidenceLocale, EvidenceMessageCatalog, EvidenceMessageTemplates } from './messages/catalog'
export { EVIDENCE_MESSAGES, getMessages } from './messages/builtin'
export { formatMessage, mergeMessages, placeholders } from './messages/format'
