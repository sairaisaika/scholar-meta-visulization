# Scholar Meta：SMV / SMT 共享 Wiki

Scholar Meta 把论文标签、可追溯的标签裁决、主题绑定与研究证据视图连成一条链：先说明论文为什么属于某个标签，再按真正具备的数据选择图形。本文档以当前代码为依据，README 只作导航参考。

## 从哪里开始

**要改代码或制定改进计划，先看[工程入口](Engineering-entry.md)**：按“外部接口 / 依赖接口 / 标签接口 / 接口规则”直接找到声明、实现、下游影响与窄测试。使用项目本身的操作说明再读下表。

| 你要做什么 | 读哪一页 |
|---|---|
| 理解两个仓库的关系和实际进度 | [项目与实现状态](Project-status.md) |
| 本地运行、接入最小服务 | [项目状态的「本地怎么搭」](Project-status.md#本地怎么搭)；[接入指南](../integration.md)第 0–4 节与第 12 节的最小例子 |
| 核对六视图与实际运行边界 | [六视图](System-views.md) |
| 理解模块和数据流 | [架构专题](../architecture.md) |
| 给论文打标签、处理分歧 | [标签方法](../tags.md)、[打标签与账本](../tagging.md) |
| 判断数据能画什么 | [图种专题](../charts.md) |
| 接服务、读口、客户端 | [接入指南](../integration.md) |
| 配置、缓存、外部源预算 | [接入指南](../integration.md)第 6、7、13 节；[外部源约定](Provider-contract-matrix.md) |
| 排查失败 | [接入指南](../integration.md)第 11 节 |

## 共同文档的归属

共享正文只维护在 SMV 的 `docs/wiki/`，SMT 的 README 指向这一入口，避免两份正文漂移。SMV 的完整仓库名是 `scholar-meta-visulization`（沿用仓库的现有拼写），SMT 是 `scholar-meta-tags`；当前实际安装包名是 `scholar-meta`。

怎么用只有一套说明：[README](../../README.md) 加五篇专题——[标签方法](../tags.md)、[打标签](../tagging.md)、[架构](../architecture.md)、[接入](../integration.md)、[图种](../charts.md)。Wiki 不再另写一份使用说明，只放现状、计划与证据、工程入口；具体接口以源码和测试为准。

这份 Wiki 是随代码一起审阅的 Markdown 文件，没有另外发布成 GitHub 的独立 Wiki（2026-10-14 查过，两仓的 Wiki 仓库都读不到）。

[开发 TODO](TODO.md)

**从这里接手。** [交接：换到本地接着做](Handoff.md)：现在到哪了、本地怎么搭、接下来按什么次序做。原先等维护者点头的事项都已有结论，见[待定事项的决定](Decisions.md)。

**现在最优先（P0）。** [仓库洁净与代码可读可改](Repository-readability.md)：重构成什么样、按什么顺序、每一步怎么算做完。进度记在[交付计划](Delivery-plan.md)的 P0 一节。

**进行中：等独立核对。** [架构可行性设计](Architecture-feasibility.md)与[交付计划](Delivery-plan.md)这一组页面里的可行性结论，还在等另一方独立做一遍再对表；核对做完之前，这组页面不合并、不删。做独立核对的一方先看[任务书](Feasibility-brief.md)顶上的规矩：写下自己的结果之前不要打开这两页。

- [多结局与复合指标](Outcome-synthesis.md)
- [标签模型：一条标注怎样变成一张图](Tagging-model.md) · [社区标注平台：GitHub 当数据库，引擎当裁判](Community-annotation.md)
- [文刊功能交接（给接入方）](Publication-integration-handoff.md)
- [外部源约定（端口矩阵与 OpenAlex 现行数值）](Provider-contract-matrix.md)
- [检测基本盘（上规模之前）](Verification-baseline.md) · [第一批真实规模的模型打标签](Tagging-at-scale.md)
- [研究框架：按角色分槽的多级标签](Study-frames.md) · [下一轮目标：第一张真实的候选森林图](Next-round.md)
- [可行性调研对表](Feasibility-research.md) · [可行性调研任务书（给独立核对的一方）](Feasibility-brief.md)
- [结果式客户端与错误诊断](Client-diagnostics.md)

## 改代码时查的页

- [四类接口改动入口](Interface-change-playbook.md) · [接口影响地图](Interface-map.md)
- [路由快照](route-index.md)：由 `pnpm wiki` 生成，列出每条路由现在指向的源码位置，不手改
- [仓库地图](Repository-map.md)：仓根每个文件与目录是什么、谁读；新加顶层文件先在那里登记
