# 工程入口：从改动目标找到接口、规则和检查

这页面向要改代码的人。使用说明和概念解释仍从 [Home](Home.md) 进入。

**同时改外部接口、依赖、标签与规则时，先读[四类接口改动入口](Interface-change-playbook.md)**：一页展开 10 个工作面和具体接缝。整句查询只返回前两条时不是完整影响清单，按该表选择路由。

在 SMV 仓库根运行：

```sh
python tools/wiki.py query "外部源端口"
python tools/wiki.py query "HTTP 错误"
python tools/wiki.py query "模型贡献"
python tools/wiki.py query "标签裁决"
python tools/wiki.py list
```

每次只返回最相关的两条路由：当前源码位置、局部说明、检查命令、证据边界。查询读取已登记的文件以解析位置，不是全仓搜索；人工不用猜文件名。需要完全不读源码的计划阶段，直接用下表和[接口影响地图](Interface-map.md)；准备编辑时再定点打开列出的符号。

| 改动问题 / 稳定路由 ID | 声明 → 实现 → 影响 | 说明 |
|---|---|---|
| 换/加外部文献源 `external-source` | ExternalEvidenceSource → createOpenAlexSource → createEvidenceService | [外部源端口](Interface-map.md#external-source) |
| 超时、限流、预算 `external-transport` | OpenAlexOptions → createOpenAlexClient → 外部读口 | [外部请求](Interface-map.md#external-transport) |
| 数据库、缓存、依赖注入 `host-ports` | OnsiteArticleSource / TagBindingStore / EvidenceCache / WorkTagSource / CertaintySource → createEvidenceService | [宿主依赖](Interface-map.md#host-ports) |
| HTTP / SDK 错误、路由 `public-api` | EvidenceService / ServiceResult → createEvidenceHandler → createEvidenceClient / guards | [公共读口](Interface-map.md#public-api) |
| 标签归一、主题绑定 `tag-normalization` | normalizeTag / resolveTagBinding → 服务筛选 / 绑定 | [标签与主题](Interface-map.md#tag-normalization) |
| 模型接口、交换包 `tagger-contribution` | EvidenceTagger → runTagger / validateTagContribution → 账本 | [模型贡献](Interface-map.md#tagger-contribution) |
| 社区标注、分层标签、作品名片 `community-annotation` | parseWorkRef / WorkCardResolution / normalQuantile → resolveWorkTags（按层比例裁决）→ buildSynthesisTable | [标签模型](Tagging-model.md) · [社区标注平台](Community-annotation.md) |
| 信任层级、审核规则 `ledger-policy` | LedgerPolicy → resolveWorkTags / checkAssertion / decideChangeRequest | [裁决规则](Interface-map.md#ledger-policy) |
| 标签计数漏项、争议排除 `ledger-integration` | WorkTagSource → applyWorkTags → createEvidenceService | [标签应用](Interface-map.md#ledger-integration) |
| 设置默认值、热更新 `settings-contract` | EVIDENCE_SETTINGS → validateSettings / createLiveSettings → 各入口 | [设置](Interface-map.md#settings-contract) |
| 包导出、契约、兼容性 `compatibility` | EVIDENCE_CONTRACT_VERSION / 五入口 → API 快照 / 安装包 | [兼容性](Interface-map.md#compatibility) |

## 怎样判断路由够不够精细

读完一条就应能写出：修改哪层、哪个声明和实现、影响谁、哪条规则不能破坏、跑哪个测试、还有什么未知。如果只有一个文件名，没有这些信息，路由仍不合格。

位置快照在 [route-index.md](route-index.md)，机器清单在 `routes.json`；查询会重新解析当前行号，快照用于审阅而非永久行号承诺。`build` 更新快照，`check` 检查位置、链接、锚点和快照漂移，漂移时以非零退出码失败；CI 同时运行导航验收。内容哈希统一 LF，避免 Windows/Linux 换行差异造成假漂移。它不证明描述的行为正确，也不证明接口计划已经实现。

遇到未登记问题，查询返回无路由；不要硬套“最像”的接口。定点搜索后补路由是兜底，不能声称 Wiki 已覆盖所有未来任务。

## 分层导航与维护

- 系统边界 → [六视图](System-views.md)：架构、部署、数据模型；局部问题选流程、时序或状态。
- 功能接口 → [影响地图](Interface-map.md)：源端口、HTTP/SDK、标签与账本、设置与兼容。
- 还没做的工作 → [开发 TODO](TODO.md)：没勾选的条目是计划，不算已实现。
- 审查证据 → 每次现算，不另存分数：`python tools/wiki.py audit` 给结构报告，`python tools/wiki.py evaluate --tasks docs/wiki/navigation-tasks.json` 给导航报告。两者只查结构、位置与登记题，不证明语义正确，也不做图的渲染检查。

`tools/wiki.py` 支持 schema 2 契约/规则/证据与六视图覆盖。`python tools/wiki.py audit` 看结构缺口；`python tools/wiki.py evaluate --tasks docs/wiki/navigation-tasks.json` 跑导航自测。`build` 后用 `check` 检查漂移；CI 不自动修复快照。改了 Wiki 或路由，在仓根跑 `pnpm wiki`（要 Python 3.10 以上）：它先重建快照，再跑 CI 的那几条检查。

### 工具出处与历史核对

- **出处**：`tools/wiki.py` 是 projectWikiSkill 仓 `project-wiki/scripts/wiki.py` 的原样副本，只用 Python 3.10+ 标准库，没有运行依赖。首次引入的是上游提交 `26f550bf97cf0292001df37c8a1ce3d0a2fa8c7f`（2026-10-15），当前副本对应上游提交 `337ab5d369a5499b18f56a1d67434044bde653e6`（加了 task_maps、`task` 命令、工作面完整性用例与 `edit_for` / `visibility`）。
- **升级办法**：先审阅上游差异，再整文件替换并更新上面的提交号，然后跑 `pnpm wiki`；不自动拉取或执行远程版本，也不在本仓改 `wiki.py` 本体。
- **只有一套工具**：早先另有一个旧式定位工具 `tools/wiki_route.py` 与它的快照 `agent-index.*`，为兼容历史调用留过一阵；现在已删，它守的五件事（声明挪行、缺失或重复、错锚点被拒、未知问题不猜、快照漂移与换行可移植）改由 `tools/test_wiki_route.py` 在 `wiki.py` 上守着。原来的 `python tools/wiki_route.py "…"` 改用 `python tools/wiki.py query "…"`。
- **图的渲染只人工核对过一次**：[六视图](System-views.md)的六张图在 2026-10-15、[多结局](Outcome-synthesis.md)的一张图在 2026-10-21 用 Mermaid 11.17.2 在浏览器里实际渲染并逐张看过。之后图改了没有自动提醒：测试只钉这两页的图数（6 与 1），改图的人要自己重新渲染看一遍。
- **导航题是自测**：登记题由熟悉代码的作者编写（2026-10-14 首次演练的代码基线 `8f55892`，10-15 验收的基线 `3758459`，同日演练核对的基线 `4b42414`）；没有做过陌生执行者的盲测，也没有量过采用率或速度。支持「不读源码写出第一版计划」，不支持「不核对源码就实施」。

跨接口任务先运行 `python tools/wiki.py task interface-change`，一次列全四类工作面和十二条路由。此命令只读取清单/文档；选定 route 后再 query 定点解析源码。地图是声明范围，不能当作自动推断的全项目影响图。

[开发 TODO](TODO.md)

[结果式客户端与错误诊断](Client-diagnostics.md)

多结局/复合指标 → [结构化提取与合成边界](Outcome-synthesis.md)（`synthesis-table`）；[外部源约定](Provider-contract-matrix.md)（端口矩阵与 OpenAlex 现行数值）；[网站文刊交接](Publication-integration-handoff.md)。
