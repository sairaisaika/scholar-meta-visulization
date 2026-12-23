# 结果式客户端：错误、状态和重试提示

2026-10-17 新增源码能力，尚未据此宣布新版本发布。`scholar-meta/client` 现在导出两套五方法工厂，均使用原有四条只读路由和相同数据 guard：

- `createEvidenceClient`：保持成功 data、失败 null。
- `createEvidenceResultClient`：成功 `{ ok: true, data, status }`；失败 `{ ok: false, error, status, retryAfterSeconds }`。

不使用额外运行依赖，不自动重试或订阅，不修改标签政策、HTTP 响应正文或 `src/types.ts` 的领域数据契约。该扩展复用既有图谱/计数的生产端与载荷，只增加客户端诊断消费方式，因此没有新领域功能 ID 或 manifest 数据能力。

## 使用

```ts
import { createEvidenceResultClient } from 'scholar-meta/client'

const api = createEvidenceResultClient({ baseUrl: '/api/evidence' })
const result = await api.getTagCounts('sleep')
if (result.ok) {
  // 显示 result.data；成功空集也在此分支。
} else {
  // 由宿主映射 result.error，不把失败渲染成零研究。
  // result.status 和 result.retryAfterSeconds 可用于提示。
}
```

五方法：getTagMap、getNodeMap、getCounts、getTagCounts、getTagGraph；参数和原工厂相同，默认 baseUrl、headers 和注入 fetch 也相同。移动端可提供绝对宿主 URL；浏览器仍只请求宿主。

## 返回边界

| 场景 | error / status | 提示与限制 |
|---|---|---|
| 2xx 且数据 guard 通过 | ok=true，data 和 status | 成功空结果与失败区分 |
| 已知错误且正文代码与状态对应 | invalid_input/400、not_found/404、method_not_allowed/405、internal/500、not_configured/501、unavailable/503 | 只有相符的受支持组合会细分 |
| 非成功状态但未知/不匹配代码，或坏 JSON | http_error，保留实际 status | 不透传未知 error、异常文本或服务器正文；401/403/429 等仍能看 status |
| fetch 拒绝 | network / null | 不把网络异常文本暴露给调用方；不自动重试 |
| 2xx 坏 JSON 或不合形状 | invalid_response，保留 status | HTTP 成功不等于有效数据 |
| 查询参数含无法编码的孤立 Unicode 代理项 | invalid_input / null | 不发请求；旧接口在此场景由 URIError 改为 null |

真实 Response 有数值 status；不完整的宿主 fetch mock 缺 status 时为 null。Retry-After 在非成功响应解析为秒数：支持非负整数与运行时 Date.parse 能识别的 HTTP 日期；日期相对接收时的本机时钟，过期为 0；非法/负数/小数/溢出或缺失为 null。它是等待提示，不是可重试保证，宿主仍要结合业务/状态决定。服务器日期与本机时钟偏差、跨域响应头可见性由宿主评估。

**章节来源**：`src/client.ts::createEvidenceResultClient/EvidenceClientResult/EvidenceClientError/retryAfterSeconds/createEvidenceClient`，路由 `client-diagnostics` 解析当前行号。`retryAfterSeconds` 和内部 get 为私有实现，公开的是两工厂及类型。原客户端通过共用私有请求核心只发送一次请求；非成功状态仍直接返回 null，不额外等待错误正文。

检查：`test/client-result.test.ts` 使用真实内存 service/handler 验证成功/缺配置/503；覆盖五方法的错误及坏形状、状态代码一致、未知正文不回显、秒数/日期、编码与无自动重试。原 `http/integration` 测试保持旧调用回归。安装包脚本验证新工厂导出、真实已安装包的 501 结果及两种模块/类型消费；这些不是在线宿主或真实 provider 验收。

## 设计取舍与出处

下面的取舍是 2026-10-17 对照当日官方页面定的（源码基线 `e745744`）；外部页面可能变化，当时没有做真实付费查询，也没有验证这些服务的全部返回。

- **为什么加一套结果式工厂，而不是改旧工厂**：服务端已有四类 ServiceError，HTTP 也保留了状态与 error，旧客户端却把所有失败折成 null，接入者分不清参数错误、缺端口和外部不可用。新工厂只识别受支持的错误，不回显未知的服务器正文；旧工厂保持 data/null，不破坏已有调用。
- **Retry-After**：按 [RFC 9110 §10.2.3](https://www.rfc-editor.org/rfc/rfc9110.html#name-retry-after)，它可以是秒数，也可以是 HTTP 日期。客户端只保留可解释的等待提示，不自行重试，更不无限重试。
- **机器可读的错误格式**：[RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html) 是以后扩展 HTTP 的一个选项。没有为了客户端诊断就把现有的 `{error}` 响应换掉，那会破坏已有调用者；当前实现不宣称支持 application/problem+json。
- **429 不只是瞬时拥塞**：外部源的日预算与每秒速率是两种约束，超了都可能回 429；出处与现行处理见[外部源约定](Provider-contract-matrix.md#openalex-现行数值)。

还没做的后续见 [TODO](TODO.md)。

## 结束对照（2026-10-17）

这一轮做了结果式客户端与 Windows 上的安装包验收。研究基线 `e74574404ce9dfeddb98eaeae5ece879064dd8bc`。下面是当时本机看到的，不是今天的状态。

| 检查 | 看到什么 | 说明不了什么 |
|---|---|---|
| `pnpm check` | 完整通过：类型、边界、Jest、构建与产物、清单、安装包、演示页 | 私有词表是空的，那道闸明确跳过；没有新的真实外部源验收 |
| Jest | 435 通过 / 12 跳过，14 个快照通过；新增 16 个结果式客户端案例 | 跳过的 12 个是要出网的，没有当成通过 |
| 安装包 | 临时目录里真的打包再安装；五个入口 CJS / ESM；两种 TS 解析；旧客户端成功、新客户端 501 联调通过 | 是当时源码打的候选包，不代表已发版或接入方已装 |
| API 快照 | 只多了 `createEvidenceResultClient` 一个运行时导出 | 契约文件没变，行为快照没有重写 |

- Windows 上改了两处：用当前脚本提供的 pnpm 命令行与参数数组起子进程（不把 `.cmd` 当原生可执行文件）；tar 的列表按 CRLF / LF 都能分行。没有删验收，也没有跳过安装。
- 案例覆盖：内存处理函数上的成功、没配置、503 带 60 秒；受控 `fetch` 上的已知状态与正文一致、未知正文不透传、网络失败、坏 JSON、形状不对、`Retry-After` 的秒数与日期、Unicode 编码、不自动重试。
- 兼容审查补的一条：旧工厂遇到非成功状态仍直接回 `null`，不去读也不等错误正文；只有新工厂解析错误详情。这条有单独的回归测试。
- 没做：新的真实外部源预算验收、第二个外部源、接入方真实数据库与并发、陌生读者的采用实验。
