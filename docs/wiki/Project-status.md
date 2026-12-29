# 项目与实现状态

核对日期：2026-12-28。这一页只写现在的状态与怎么接着做；每一版改了什么看 [CHANGELOG](../../CHANGELOG.md)，每一轮的证据看各计划页的结束对照，没做完的事看 [TODO](TODO.md)。

## 两个仓

| 仓 | 是什么 | 现在 |
|---|---|---|
| 引擎 `scholar-meta-visulization`（SMV） | TypeScript 引擎：标签与账本、证据阶梯与图种判据、外部源适配、服务 / 读口 / 客户端、社区标注的读回与对齐。安装包名 `scholar-meta` | 包版本 0.6.18（推上 main 后发版），契约版本 0.6.18 |
| 平台 `scholar-meta-tags`（SMT） | 公开的标注平台：仓库就是数据库，规则与形状都来自引擎。入库、导出、重放、静态标注页 | 主干 `d17a29a`，钉引擎 0.6.15 的发布安装包 |

平台依赖引擎，引擎不依赖平台。平台与任何接入方之间没有直接接口：接入方只通过引擎读平台的静态导出。

平台的数据规模（2026-12-15 的导出清单）：2623 篇作品、20682 条断言，其中模型建议 20172 条。细目见[第一批真实规模的模型打标签](Tagging-at-scale.md)。

## 已经有的

- 引擎：标签归一与主题绑定、可替换的打标签端口、裁决账本、文章验形与审阅门槛、证据阶梯与汇总、14 种图的可用性判据、中英文视图模型、四个读口与两种客户端、设置与清单、多结局证据表、社区导出的读回 / 增量刷新 / 分片存储、研究框架与「同议题」对齐、打标签质量度量。用法见 [README](../../README.md) 与五篇专题（[接入](../integration.md)、[标签方法](../tags.md)、[打标签](../tagging.md)、[架构](../architecture.md)、[图种](../charts.md)）。
- 平台：标注 issue 入库、批量贡献包入库、只追加闸、每日存档、每周重放、导出发布到静态站点、作品页显示「模型建议 · 不计票」、读摘要的本地流程（[步骤](Next-round.md)）。

## 如实没有的

- **没有真人标注**。按账号的断言只有一条 issue 的 2 条，是代理受维护者委托用其账号代提的，按管理员层级裁决。两人以上的比例裁决只被测试走过，没有被真人走过。
- **没有标准答案**，所以没有任何准确率数字。现有的「模型参考标注」是模型之间的一致程度，不要当准确率引用。
- 分片存储、宿主插件层没有任何接入方实地用过。
- 外部源只有一个实现；它不给效应量，森林图靠站内作者申报或社区复录。
- 引擎不带数据库、账号、权限、后台界面与绘图组件，这些由接入方提供。

前两件维护者已决定延后 / 现在不做（2026-11-26），不要去催；真要做时的步骤在[检测基本盘](Verification-baseline.md)页末。

## 本地怎么搭

两个仓并排克隆（平台仓的文档用相对路径指向这里的 Wiki）：

```bash
git clone https://github.com/sairaisaika/scholar-meta-visulization
git clone https://github.com/sairaisaika/scholar-meta-tags
cd scholar-meta-visulization && pnpm install && pnpm check          # 要几分钟；Node 用 .nvmrc 里的 22（最低 20）
cd ../scholar-meta-tags && pnpm install && pnpm typecheck && pnpm test && pnpm check
pnpm exec playwright install chromium && pnpm site:test             # Linux 上缺系统库时加 --with-deps
bash scripts/check-private-terms.sh                                 # 平台仓的私有词闸要单独跑
```

- 两个仓根各有一个被忽略的 `local/`，实验与草稿放那里。
- 私有词表要自己建：两个仓根各放一份 `.private-terms`（已忽略，每行一个正则）。内容问维护者，不写进任何会进仓的文件。没有它，私有词闸什么都拦不住。
- 改了 Wiki 要另外过 Wiki 的闸（要 Python 3）：在引擎仓根跑 `pnpm wiki`，重建出来的 `route-index.*` 一起提交。
- 平台仓要求提交用 GitHub 的 noreply 邮箱，先设好本地的 git 身份。
- 提交规矩在引擎仓 `CONTRIBUTING.md`：提交前 `pnpm check`；提交信息、分支名、PR 文字里不出现接入方的任何名字，不写会话链接。
- 每完成一块实质改动，推送前找一个独立的评审挑错——以往每次都挑出了真问题。
- 本机能直接访问线上站点时，可以跑 `pnpm site:live https://<账号>.github.io/<仓库>` 做线上冒烟。

## 踩过、值得带走的

- 机器人开的 PR 不会真的触发 `check`（那条运行没有任何作业、显示失败）。写入的工作流自己带检测节点，开 PR 后再手动触发一次 `check`。
- 机器人的推送不触发别的工作流。要核机器人写入的那一段只追加，手动触发 `check` 并给基准提交。
- 外部索引的匿名请求不让用游标翻页（第二页 401）。取名片用的是「从今年往回、每年取被引最高的一页」。
- 平台仓 `imports/` 里的包是模型当前的回答。改了词表、置信门槛、每篇标签上限或所钉的引擎版本，要在同一个提交里 `pnpm tag` 重新出包，否则 `pnpm tag --check` 不过。
- `pnpm import` 是 pnpm 的内置命令；贡献包入库的脚本叫 `pnpm bulk`。
- 只改引擎版本的平台推送不会重新导出，钉了新引擎后要手动触发一次 `export`。
- 定时触发实测每天约 4 次，不是写的每小时；issue 事件仍然即时触发入库。
- 引擎的 `typescript` 留在 6 给测试与打包工具用，类型检查用别名 `typescript-7`；工具链支持 7 之后再合并（经过见[下一轮目标](Next-round.md)）。
- Windows 上跑安装包闸曾遇到 pnpm 可执行文件解析与 tar 输出换行两个问题，已在脚本里修掉（见[客户端诊断](Client-diagnostics.md)的结束对照）。
- `pnpm check` 里有三道闸是 shell 脚本（边界、私有词、本地文件），要 Bash。Windows 上用 Git Bash；命令行默认找到的是 WSL 的 bash 而它又不可用时，把当前进程的 PATH 指到 Git Bash 即可，不用改系统配置。

## 不要做的

- 不手改平台仓 `data/assertions/`（只追加）；不把模型的标注放进 `data/gold/`，不把人的账号写进 `data/model-reference/`。
- 不存摘要、原文段落、邮箱。
- 不替任何人提交标注 issue 或标标准答案。已有的那一条代提是维护者明确要求的一次例外，不是先例。
- 外部源没问成不等于没有数据：保留上一份、如实报告。

这套共享 Wiki 最早写于 2026-10-14，当时的代码基线是引擎 `9e1899a50864032141fb4b95445715cf2473d583`、平台 `cb9780603d1059ee9187ba9d3d3b4a80b6805cec`。
