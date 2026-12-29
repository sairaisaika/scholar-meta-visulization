# 规格追溯表

由 `node scripts/check-spec.mjs --write` 生成，不要手改。每个场景对到哪些测试文件；「计划」是已定要做、还没有实现的行为。

场景 213 个：已实现 213，计划 0。

## 公开接口与边界（`spec/api.feature`）

| 编号 | 场景 | 状态 | 测试 |
|---|---|---|---|
| SMV-API-001 | 入口清单与公开导出有快照，变了测试会红 | 已实现 | `test/api-surface.test.ts` ×2 |
| SMV-API-002 | 主要入口的行为有快照 | 已实现 | `test/regression.test.ts` |
| SMV-API-003 | 每个功能的生产端与消费端都登记在册 | 已实现 | `test/features.test.ts` |
| SMV-API-004 | 缺配置、服务不可用各有各的状态码 | 已实现 | `test/http.test.ts` |
| SMV-API-005 | 服务内部出错不向外泄露细节 | 已实现 | `test/http.test.ts` |
| SMV-API-006 | 旧客户端失败一律回「没有」；结果式客户端说得清是哪种失败 | 已实现 | `test/client-result.test.ts`、`test/http.test.ts` |
| SMV-API-007 | 浏览器入口够不到服务端代码，只有两个文件可以发网络请求 | 已实现 | `scripts/check-boundary.sh`、`test/boundary-gate.test.ts` |
| SMV-API-008 | 打出来的安装包，在空目录里装上就能用 | 已实现 | `scripts/check-package.mjs` |
| SMV-API-009 | 发布说明取自变更记录里这一版的一节 | 已实现 | `test/release.test.ts` ×2 |

## 研究框架：圈出做同一件事的研究（`spec/frame.feature`）

| 编号 | 场景 | 状态 | 测试 |
|---|---|---|---|
| SMV-FRAME-001 | 同药、同人群、同结局、设计同档才进核心圈 | 已实现 | `test/frames.test.ts` ×2 |
| SMV-FRAME-002 | 结局不知道，进不了核心圈 | 已实现 | `test/frames.test.ts` |
| SMV-FRAME-003 | 儿童研究与成人研究进不了核心圈 | 已实现 | `test/frames.test.ts` ×2 |
| SMV-FRAME-004 | 人人都有的概念不决定圈 | 已实现 | `test/frames.test.ts` ×2 |
| SMV-FRAME-005 | 作为对照的药不算干预 | 已实现 | `test/frames.test.ts` ×2 |
| SMV-FRAME-006 | 泛泛列了一串干预的综述，不因为其中一样对上就进核心 | 已实现 | `test/frames.test.ts` |
| SMV-FRAME-007 | 试验对综述进相近圈；做同一件事的试验照样进缺数字的队列 | 已实现 | `test/frames.test.ts` ×2 |
| SMV-FRAME-008 | 社区说没有的标签，模型再建议也不进框架 | 已实现 | `test/frames.test.ts` |
| SMV-FRAME-015 | 社区说没有的概念，模型换一个别名再建议也不进框架 | 已实现 | `test/frames.test.ts` ×2 |
| SMV-FRAME-009 | 每个邻居写明哪一组对到了哪一级，不给相似度分数 | 已实现 | `test/frames.test.ts` |
| SMV-FRAME-010 | 池里作品的顺序不影响结果 | 已实现 | `test/frames.test.ts` ×2 |
| SMV-FRAME-011 | 概念词表有环、过深或一个写法指向两个概念，都报出来 | 已实现 | `test/frames.test.ts` |
| SMV-FRAME-012 | 整池一次对齐的结果，与逐篇对齐逐字相同 | 已实现 | `test/frames.test.ts` ×4 |
| SMV-FRAME-013 | 邻居关系是对称的：甲的邻居里有乙，乙的邻居里就有甲，而且在同一圈 | 已实现 | `test/frames.test.ts` ×2 |
| SMV-FRAME-014 | 同一个概念两种写法、其中一种写法人人都有时，两边看到的仍是同一圈 | 已实现 | `test/frames.test.ts` |

## 宿主读社区导出（`spec/host.feature`）

| 编号 | 场景 | 状态 | 测试 |
|---|---|---|---|
| SMV-HOST-001 | 导出里带了摘要会被清掉并报出来 | 已实现 | `test/community.test.ts` |
| SMV-HOST-002 | 契约版本对不上就不读 | 已实现 | `test/community.test.ts` |
| SMV-HOST-018 | 读回不造出读者会看到的假内容 | 已实现 | `test/community-read.test.ts` ×2 |
| SMV-HOST-019 | 不认识的问题码与种类照样保留，显示时印代码原文 | 已实现 | `test/community-read.test.ts`、`test/read-back-and-source.test.ts` ×3 |
| SMV-HOST-026 | 社区名片里不合格的全文链接按没有处理 | 已实现 | `test/read-back-and-source.test.ts` |
| SMV-HOST-020 | 数值超出范围的当没有，标签缺键的报对问题码 | 已实现 | `test/community-read.test.ts` ×2、`test/read-back-and-source.test.ts` ×3 |
| SMV-HOST-021 | 附带文件不是数组要点出来 | 已实现 | `test/community-read.test.ts` |
| SMV-HOST-003 | 任何一步不成，原样交回上一份 | 已实现 | `test/community-plugin.test.ts`、`test/community-shards.test.ts` |
| SMV-HOST-004 | 没变就不下载 | 已实现 | `test/community-plugin.test.ts`、`test/community-shards.test.ts` |
| SMV-HOST-005 | 改了一篇，只下载它所在的那一片 | 已实现 | `test/community-shards.test.ts` |
| SMV-HOST-006 | 写到一半出错，读的人看到的仍是上一版完整数据 | 已实现 | `test/community-shards.test.ts` |
| SMV-HOST-023 | 一次没成的刷新，存储一个字不写、一个键不删 | 已实现 | `test/community-shards-concurrency.test.ts` ×2 |
| SMV-HOST-024 | 刷新期间别的刷新已换成新版，后动手的停手，不写回旧版 | 已实现 | `test/community-shards-concurrency.test.ts` ×5 |
| SMV-HOST-025 | 清理旧键时，不删这一版马上要用的键，也不删别的刷新刚记下的键 | 已实现 | `test/community-shards-concurrency.test.ts` ×3、`test/community-shards.test.ts` |
| SMV-HOST-007 | 按分片存与整份快照，装配出的记录逐字段相同 | 已实现 | `test/community-shards.test.ts` ×2 |
| SMV-HOST-022 | 社区作品的主键就是 DOI、DOI 那一栏空着时，也认得出同一篇 | 已实现 | `test/community-records.test.ts` |
| SMV-HOST-016 | 社区作品用别的编号记着外部索引里的同一篇时，也只留社区那条 | 已实现 | `test/community-plugin.test.ts`、`test/community-service.test.ts` |
| SMV-HOST-017 | 并进图谱的社区记录不算进外部示例，也不说成只有站内文章 | 已实现 | `test/community-service.test.ts` |
| SMV-HOST-008 | 读不到社区数据时，外部示例原样返回，函数从不抛异常 | 已实现 | `test/community-shards.test.ts` ×2 |
| SMV-HOST-009 | 社区功能缺省是关的 | 已实现 | `test/community-plugin.test.ts`、`test/community-service.test.ts` |
| SMV-HOST-010 | 社区端口抛错是「不可用」，不是「没有」 | 已实现 | `test/community-service.test.ts` |
| SMV-HOST-012 | 存储里缺一片时，体检写明缺的是哪一片 | 已实现 | `test/community-shards.test.ts` ×2 |
| SMV-HOST-013 | 存储里的一片与索引记的对不上时，体检写明是哪一片、哪里对不上 | 已实现 | `test/community-shards.test.ts` |
| SMV-HOST-014 | 体检只读不写 | 已实现 | `test/community-shards.test.ts` |
| SMV-HOST-015 | 体检时一片没读成，不算缺 | 已实现 | `test/community-shards.test.ts` |
| SMV-HOST-011 | 合成表说不能汇总的社区数字，标签图也不画菱形 | 已实现 | `test/community-service.test.ts`、`test/present.test.ts` ×2 |

## 仓库保持洁净（`spec/hygiene.feature`）

| 编号 | 场景 | 状态 | 测试 |
|---|---|---|---|
| SMV-HYGIENE-001 | 根目录的文件数有上限 | 已实现 | `test/repo-hygiene.test.ts` |
| SMV-HYGIENE-002 | 仓根多出一项没登记的，检查失败 | 已实现 | `test/repo-hygiene.test.ts` ×2 |
| SMV-HYGIENE-003 | 表里登记的东西已经不在了，检查失败 | 已实现 | `test/repo-hygiene.test.ts` |
| SMV-HYGIENE-004 | 没有孤儿图片 | 已实现 | `test/repo-hygiene.test.ts` |
| SMV-HYGIENE-005 | 每页文档都能一步点到 | 已实现 | `test/repo-hygiene.test.ts` |
| SMV-HYGIENE-006 | 文档里的相对链接没有断的 | 已实现 | `test/repo-hygiene.test.ts` |
| SMV-HYGIENE-007 | Wiki 的文件名不带年月 | 已实现 | `test/repo-hygiene.test.ts` |
| SMV-HYGIENE-008 | 状态页写的版本就是现在的版本 | 已实现 | `test/repo-hygiene.test.ts` |
| SMV-HYGIENE-009 | 路由指向的文档、源码与测试都存在 | 已实现 | `test/repo-hygiene.test.ts` |
| SMV-HYGIENE-010 | Wiki 的每一页都有路由或首页收录 | 已实现 | `test/repo-hygiene.test.ts` |
| SMV-HYGIENE-011 | 每个脚本都有人调用，或登记为手动 | 已实现 | `test/repo-hygiene.test.ts` ×2 |
| SMV-HYGIENE-012 | 仓库说明里的最小例子粘贴就能跑 | 已实现 | `scripts/check-package.mjs`、`test/doc-examples.test.ts` ×2 |
| SMV-HYGIENE-013 | 接入指南的示例配上宿主自己的占位后通得过严格的类型检查 | 已实现 | `test/doc-examples.test.ts` ×2 |
| SMV-HYGIENE-014 | 源码子目录里的文件发网络请求，边界检查失败 | 已实现 | `scripts/check-boundary.sh`、`test/boundary-gate.test.ts` ×2 |
| SMV-HYGIENE-015 | 新加的服务端文件按名字前缀认，不用登记 | 已实现 | `test/boundary-gate.test.ts` ×5 |
| SMV-HYGIENE-016 | 源码里出现运行时循环引用，入口依赖检查失败 | 已实现 | `test/boundary-gate.test.ts` ×4 |
| SMV-HYGIENE-017 | 源码子目录里不放目录入口文件 | 已实现 | `test/boundary-gate.test.ts` |
| SMV-HYGIENE-018 | 一条行为变化没标「稳定」或「试行」，检查失败 | 已实现 | `test/release.test.ts` ×3 |

## 站内文章入库验形（`spec/intake.feature`）

| 编号 | 场景 | 状态 | 测试 |
|---|---|---|---|
| SMV-INTAKE-001 | 申报的方向与点估计矛盾时，两个都不信 | 已实现 | `test/onsite.test.ts` |
| SMV-INTAKE-002 | 比值的区间不能小于等于零 | 已实现 | `test/onsite.test.ts` |
| SMV-INTAKE-003 | 自报的显著性或 p 值与区间矛盾时只标记，不改原值 | 已实现 | `test/onsite.test.ts` ×2 |
| SMV-INTAKE-004 | 词表之外的研究设计、结果类型、方向被指出 | 已实现 | `test/onsite.test.ts` |
| SMV-INTAKE-005 | 链接只收 http 与 https | 已实现 | `test/onsite.test.ts` ×2 |
| SMV-INTAKE-007 | 端口超出范围的链接按无效处理 | 已实现 | `test/url.test.ts` |
| SMV-INTAKE-006 | 开了审阅门槛，没审阅过的文章不进统计，但数得出有几篇在等 | 已实现 | `test/onsite.test.ts`、`test/service.test.ts` |

## 图种阶梯：数据够到哪一级，就画哪一级（`spec/ladder.feature`）

| 编号 | 场景 | 状态 | 测试 |
|---|---|---|---|
| SMV-LADDER-001 | 有点估计和区间才画森林图 | 已实现 | `test/ladder.test.ts` |
| SMV-LADDER-002 | 没有区间落到估计值图，并说明缺方差 | 已实现 | `test/ladder.test.ts` |
| SMV-LADDER-003 | 信天翁图要方向、样本量和精确的 p 值 | 已实现 | `test/ladder.test.ts` |
| SMV-LADDER-004 | 只有作者自报的「显著」，不构成任何一级 | 已实现 | `test/ladder.test.ts` |
| SMV-LADDER-005 | 一条记录都没有也给得出答案 | 已实现 | `test/ladder.test.ts` |
| SMV-LADDER-006 | 到上一级还差什么，说的是缺得最少的那几条记录各补什么 | 已实现 | `test/ladder.test.ts` ×3 |

## 按层级裁决的标签账本（`spec/ledger.feature`）

| 编号 | 场景 | 状态 | 测试 |
|---|---|---|---|
| SMV-LEDGER-001 | 人压过模型，每个人只算最新一次表态 | 已实现 | `test/ledger.test.ts` |
| SMV-LEDGER-002 | 最高一级内部意见不一就是争议，不靠人数取胜 | 已实现 | `test/community.test.ts`、`test/ledger.test.ts` ×2 |
| SMV-LEDGER-003 | 模型对自己最新的判断没把握，就等于没有立场 | 已实现 | `test/ledger.test.ts` |
| SMV-LEDGER-004 | 层级顺序由接入方排 | 已实现 | `test/ledger.test.ts` |
| SMV-LEDGER-005 | 低一级不能直接推翻高一级的结论 | 已实现 | `test/ledger.test.ts` |
| SMV-LEDGER-006 | 不能审自己的申请，审核人的层级要够 | 已实现 | `test/ledger.test.ts` |
| SMV-LEDGER-007 | 低一级想改高一级的结论：被拒、提申请、审核，全程查得到 | 已实现 | `test/ledger.test.ts` |
| SMV-LEDGER-008 | 计数按裁决后的标签算；账本取不到时如实报不可用 | 已实现 | `test/ledger.test.ts` |

## 打标签质量度量（`spec/quality.feature`）

| 编号 | 场景 | 状态 | 测试 |
|---|---|---|---|
| SMV-QUALITY-001 | 没有标准答案时结果是「没有」，不是 0 | 已实现 | `test/quality.test.ts` |
| SMV-QUALITY-002 | 只评标准答案里有的作品 | 已实现 | `test/quality.test.ts` |
| SMV-QUALITY-003 | 标准答案里写明「一个标签都不该有」的作品也被评 | 已实现 | `test/quality.test.ts` |

## 贡献者层的比例裁决（`spec/quorum.feature`）

| 编号 | 场景 | 状态 | 测试 |
|---|---|---|---|
| SMV-QUORUM-001 | 一个人说有，只是待定 | 已实现 | `test/ledger.test.ts` ×2 |
| SMV-QUORUM-002 | 第二个人认可后成立，结论里写明是按比例定的 | 已实现 | `test/community.test.ts` |
| SMV-QUORUM-003 | 要求的把握越大，需要的人越多 | 已实现 | `test/ledger.test.ts` ×2 |
| SMV-QUORUM-004 | 模型的建议只记不算 | 已实现 | `test/community.test.ts` |
| SMV-QUORUM-005 | 反对的人不到门槛，只标「有人质疑」 | 已实现 | `test/ledger.test.ts` |
| SMV-QUORUM-006 | 编辑一票定，并压过贡献者的比例结论 | 已实现 | `test/community.test.ts` ×2、`test/ledger.test.ts` |
| SMV-QUORUM-007 | 被拉黑的账号留档不计 | 已实现 | `test/community.test.ts` ×2 |
| SMV-QUORUM-008 | 参数不合法按缺省算，不抛错 | 已实现 | `test/ledger.test.ts` |
| SMV-QUORUM-009 | 不开比例规则时，结果与以前的版本逐字相同 | 已实现 | `test/ledger.test.ts` |
| SMV-QUORUM-010 | 方法文档与 Wiki 的算例与实际裁决一致 | 已实现 | `test/doc-examples.test.ts` ×2 |
| SMV-QUORUM-011 | 编辑只点认可或只点反对，研究设计的结论仍在 | 已实现 | `test/community-adjudication.test.ts` |
| SMV-QUORUM-012 | 没说认可哪个值的认可，算给它发出之前单独领先的那个值 | 已实现 | `test/community-adjudication.test.ts` |
| SMV-QUORUM-013 | 标签与绑定的结论指到提出内容的那一条，不看交进来的先后 | 已实现 | `test/community-adjudication.test.ts` |
| SMV-QUORUM-014 | 编辑给同一个标签绑了不同的主题，算争议 | 已实现 | `test/community-adjudication.test.ts` |

## 整理代码时公开的东西不跟着变（`spec/readability.feature`）

| 编号 | 场景 | 状态 | 测试 |
|---|---|---|---|
| SMV-READABILITY-001 | 入口导出的名字多了或少了一个，检查失败 | 已实现 | `test/type-surface.test.ts` |
| SMV-READABILITY-023 | 多了一个不相干的导出，已有各行的类型面不变 | 已实现 | `test/type-surface.test.ts` |
| SMV-READABILITY-002 | 两种语言的词典有一本多了或少了一个键，检查失败 | 已实现 | `test/messages-keys.test.ts` ×3 |
| SMV-READABILITY-003 | 新写的函数超过行数上限，检查失败 | 已实现 | `test/structure-gate.test.ts` ×5 |
| SMV-READABILITY-004 | 源文件的代码行超过上限，检查失败 | 已实现 | `test/structure-gate.test.ts` ×4 |
| SMV-READABILITY-005 | 多了一行超宽的行，检查失败 | 已实现 | `test/structure-gate.test.ts` ×3 |
| SMV-READABILITY-006 | 已经达标的项还留在欠账清单里，检查失败 | 已实现 | `test/structure-gate.test.ts` ×4 |
| SMV-READABILITY-009 | 欠账清单比上一版放宽，检查失败 | 已实现 | `test/structure-gate.test.ts` ×9 |
| SMV-READABILITY-020 | 因为性能不拆的函数没写明原因与基准数据，检查失败 | 已实现 | `test/structure-gate.test.ts` ×5 |
| SMV-READABILITY-024 | 一次推送把欠账清单放宽，推上主干之后的检查也会失败 | 已实现 | `test/structure-gate.test.ts` ×3 |
| SMV-READABILITY-021 | 要改账本的裁决或研究框架的分圈，打开规则那一处就能改 | 已实现 | `test/frames.test.ts`、`test/ledger-frames-structure.test.ts` ×2 |
| SMV-READABILITY-007 | 登记过的规则出现第二处定义，检查失败 | 已实现 | `test/structure-gate.test.ts` ×3 |
| SMV-READABILITY-010 | 契约加了一种效应量却没填它的内部性质，类型检查失败 | 已实现 | `test/effects.test.ts` |
| SMV-READABILITY-015 | 路由表加了一条读口，却没写它怎么分发、回来的东西怎么验形，类型检查失败 | 已实现 | `test/routes.test.ts` ×5 |
| SMV-READABILITY-016 | 读口路径的字面量写在路由表文件之外，检查失败 | 已实现 | `test/structure-gate.test.ts` ×8 |
| SMV-READABILITY-017 | 给社区导出的类型加了一个字段，却没写它怎么读，类型检查失败 | 已实现 | `test/community-structure.test.ts` ×4 |
| SMV-READABILITY-018 | 要改裁决里的一个门槛，打开裁决文件就找得到是哪一段 | 已实现 | `test/community-structure.test.ts` ×2 |
| SMV-READABILITY-019 | 宿主文章要多收一个字段，不用改别的字段的检查函数 | 已实现 | `test/onsite-structure.test.ts` |
| SMV-READABILITY-022 | 要改某一类界面的视图，打开与它同名的文件就够 | 已实现 | `test/present-structure.test.ts` |
| SMV-READABILITY-008 | 只做转出的文件里出现别的语句，检查失败 | 已实现 | `test/community-structure.test.ts`、`test/onsite-structure.test.ts`、`test/structure-gate.test.ts` ×3 |
| SMV-READABILITY-013 | 改缓存规则或配置的合成规则，不用把整个服务装起来就能测 | 已实现 | `test/service-cache.test.ts` ×14、`test/service-config.test.ts` ×10 |
| SMV-READABILITY-014 | 服务的每个方法只收一个写明类型的上下文，不靠外层函数里的变量 | 已实现 | `test/service-context.test.ts` ×6 |
| SMV-READABILITY-011 | 词典的一片只有一种语言，或长得一眼看不完，检查失败 | 已实现 | `test/structure-gate.test.ts` ×7 |
| SMV-READABILITY-012 | 两个文件互相引用，哪怕只引类型，检查失败 | 已实现 | `test/structure-gate.test.ts` ×5 |

## 公开仓的卫生（`spec/repo.feature`）

| 编号 | 场景 | 状态 | 测试 |
|---|---|---|---|
| SMV-REPO-001 | 私有词出现在要提交的文件里，闸失败 | 已实现 | `test/private-terms.test.ts` |
| SMV-REPO-002 | 先加后删、还没推送的，照样失败 | 已实现 | `test/private-terms.test.ts` |
| SMV-REPO-003 | 公开的日志里不印命中的内容 | 已实现 | `test/private-terms.test.ts` |

## 结果行：数字要两个人各抄一遍（`spec/row.feature`）

| 编号 | 场景 | 状态 | 测试 |
|---|---|---|---|
| SMV-ROW-001 | 一个人抄的数字只是待定 | 已实现 | `test/community.test.ts` |
| SMV-ROW-002 | 两个人盲抄一致才成立 | 已实现 | `test/community.test.ts` |
| SMV-ROW-003 | 两个人抄的不一致，自动变成不认可 | 已实现 | `test/community.test.ts` |
| SMV-ROW-004 | 一致的标准写死：点估计与区间有容差，样本量与 p 值要精确 | 已实现 | `test/community.test.ts` ×3 |
| SMV-ROW-005 | 一个人抄的数字，缺省不交给宿主 | 已实现 | `test/community-plugin.test.ts`、`test/community.test.ts` |
| SMV-ROW-006 | 研究设计没有贴出处，最多待定 | 已实现 | `test/community.test.ts` |
| SMV-ROW-007 | 同一个位置上两条成立的行数字不同，两条都是争议 | 已实现 | `test/community.test.ts` ×2 |
| SMV-ROW-008 | 同一个位置上三条数字，不论先后，冲突的结论相同 | 已实现 | `test/community.test.ts` |
| SMV-ROW-009 | 两条数字的差落在容差边上时，谁先谁后结论都一样 | 已实现 | `test/community.test.ts` |
| SMV-ROW-010 | 编辑核过一条结果行之后，贡献者再提不同的数字，生效的仍是编辑核过的那份 | 已实现 | `test/community-adjudication.test.ts` ×8 |
| SMV-ROW-011 | 两位贡献者对同一行提出不同的数字，不算互相支持 | 已实现 | `test/community-adjudication.test.ts` ×5 |
| SMV-ROW-012 | 编辑要改已经核过的数字，得自己提交这一行并写理由 | 已实现 | `test/community-adjudication.test.ts` ×13 |
| SMV-ROW-013 | 换一个行号再提，也打不掉编辑核过的数字 | 已实现 | `test/community-adjudication.test.ts` ×4 |
| SMV-ROW-014 | 以「不认可」提交、附的复录对不上，标出冲突，状态照挑战规则走 | 已实现 | `test/community-adjudication.test.ts` |
| SMV-ROW-015 | 差恰好等于容差，算一致 | 已实现 | `test/community-adjudication.test.ts`、`test/community.test.ts` |
| SMV-ROW-016 | 模型抄的数字不影响人的结论 | 已实现 | `test/community-adjudication.test.ts` |
| SMV-ROW-017 | 编辑在冲突之后重抄一致，或写明理由重新提交，冲突标记去掉 | 已实现 | `test/community-adjudication.test.ts` |
| SMV-ROW-018 | 编辑回应之后又出现不同的数字，重新算冲突 | 已实现 | `test/community-adjudication.test.ts` |

## 外部文献源（`spec/source.feature`）

| 编号 | 场景 | 状态 | 测试 |
|---|---|---|---|
| SMV-SOURCE-001 | 出错与查无是两回事 | 已实现 | `test/openalex.test.ts`、`test/tags.test.ts` |
| SMV-SOURCE-002 | 没问成的不缓存，查无的才缓存 | 已实现 | `test/service.test.ts` |
| SMV-SOURCE-003 | 结果残缺时照用，但不长期缓存 | 已实现 | `test/service.test.ts` ×2 |
| SMV-SOURCE-004 | 文章源抛错是「不可用」，不是一张空图 | 已实现 | `test/service.test.ts` |
| SMV-SOURCE-008 | 缓存说「没有这一条」时照常去问，不当成一次没问成 | 已实现 | `test/service.test.ts` |
| SMV-SOURCE-009 | 带着「这次没取到」的图谱不许进公共缓存 | 已实现 | `test/http.test.ts` ×2 |
| SMV-SOURCE-010 | 外部索引明说没有这个节点，是「不存在」，不是「暂时取不到」 | 已实现 | `test/http.test.ts`、`test/openalex.test.ts`、`test/service.test.ts` ×2 |
| SMV-SOURCE-014 | 外部索引刚刚没问成，半分钟内不再为同一件事出网 | 已实现 | `test/service.test.ts` ×2 |
| SMV-SOURCE-015 | 标签对应的主题已经不在外部索引里，是「没有对应的主题」，不是「这次没连上」 | 已实现 | `test/http.test.ts`、`test/service.test.ts` |
| SMV-SOURCE-022 | 同级节点没有取全时照实标出来，不进公共缓存 | 已实现 | `test/filters.test.ts`、`test/http.test.ts` ×2、`test/present.test.ts`、`test/service-cache.test.ts` ×3 |
| SMV-SOURCE-023 | 一页恰好放满而没有总数，算没取全 | 已实现 | `test/openalex.test.ts` ×2 |
| SMV-SOURCE-005 | 被限流时按对方给的等待时间重试，超过次数就交回没问成 | 已实现 | `test/openalex.test.ts` ×2 |
| SMV-SOURCE-006 | 读者随手输入的标签不出网 | 已实现 | `test/service.test.ts` |
| SMV-SOURCE-007 | 密钥只进请求头 | 已实现 | `test/integration.test.ts` ×2、`test/openalex.test.ts` |
| SMV-SOURCE-012 | 日志里没有读者在看的话题 | 已实现 | `test/openalex.test.ts` |
| SMV-SOURCE-011 | 同一层的兄弟按篇数从多到少，没有篇数的排最后 | 已实现 | `test/service.test.ts` |
| SMV-SOURCE-013 | 接入指南里的假响应例子原样能跑通 | 已实现 | `test/doc-examples.test.ts` |
| SMV-SOURCE-016 | 总数是负数、小数或无穷大时，当作这次没问成 | 已实现 | `test/read-back-and-source.test.ts` ×2 |
| SMV-SOURCE-017 | 按 DOI 取主主题，交回来的写法与发出去的相同 | 已实现 | `test/read-back-and-source.test.ts` |
| SMV-SOURCE-018 | 节点本身没问成，就不再为它多花请求 | 已实现 | `test/read-back-and-source.test.ts` |
| SMV-SOURCE-019 | 绑定的主题在外部索引里查不到了，照实说，不说成没有对应主题 | 已实现 | `test/read-back-and-source.test.ts` ×2 |
| SMV-SOURCE-020 | 改了账本怎么套、站内来源名或许可，下一次读共现图就按新设置算 | 已实现 | `test/read-back-and-source.test.ts` |
| SMV-SOURCE-021 | 缓存时长不到半天，设置里显示 1 天，不显示 0 天 | 已实现 | `test/read-back-and-source.test.ts` ×2 |

## 规格追溯闸（`spec/spec.feature`）

| 编号 | 场景 | 状态 | 测试 |
|---|---|---|---|
| SMV-SPEC-001 | 场景、测试标记与追溯表都对得上时通过 | 已实现 | `test/spec-trace.test.ts` |
| SMV-SPEC-002 | 标着已实现却没有测试引用，失败 | 已实现 | `test/spec-trace.test.ts` |
| SMV-SPEC-003 | 标着计划却已有测试在跑，失败；只被待办引用则通过 | 已实现 | `test/spec-trace.test.ts` |
| SMV-SPEC-004 | 测试引用了不存在的编号，失败 | 已实现 | `test/spec-trace.test.ts` |
| SMV-SPEC-005 | 场景缺「当」或「那么」、缺状态、编号重复或放错文件，逐条报 | 已实现 | `test/spec-trace.test.ts` |
| SMV-SPEC-006 | 追溯表过期，失败 | 已实现 | `test/spec-trace.test.ts` |
| SMV-SPEC-007 | 本仓自己的规格通过追溯闸 | 已实现 | `test/spec-trace.test.ts` |
| SMV-SPEC-008 | 标记写得不成形，或下面不是测试，都报 | 已实现 | `test/spec-trace.test.ts` |
| SMV-SPEC-009 | 被跳过的测试不算在跑 | 已实现 | `test/spec-trace.test.ts` |
| SMV-SPEC-010 | 换行与文件头的不可见字符不影响结果 | 已实现 | `test/spec-trace.test.ts` |
| SMV-SPEC-011 | 标记词写错、配置里的测试目录不存在，都报 | 已实现 | `test/spec-trace.test.ts` |
| SMV-SPEC-012 | 选项里写了跳过的测试不算在跑；标记下面的测试被注释掉，报 | 已实现 | `test/spec-trace.test.ts` |

## 汇总的闸：什么时候才能画汇总菱形（`spec/synth.feature`）

| 编号 | 场景 | 状态 | 测试 |
|---|---|---|---|
| SMV-SYNTH-001 | 不足五项、度量混排或缺方差，都不画菱形并说明原因 | 已实现 | `test/ladder.test.ts` |
| SMV-SYNTH-002 | 结局、人群、对照、时间点、单位、分析方式任何一项不同，就分开放，永不合成一个菱形 | 已实现 | `test/synthesis.test.ts` |
| SMV-SYNTH-003 | 共用样本的研究不能当成互相独立的研究来合并 | 已实现 | `test/synthesis.test.ts` |
| SMV-SYNTH-004 | 综述与设计不明的研究不能凑数 | 已实现 | `test/synthesis.test.ts` |
| SMV-SYNTH-005 | 重复的行看得见，不会悄悄加权 | 已实现 | `test/synthesis.test.ts` ×2 |
| SMV-SYNTH-006 | 结局「越高越好还是越低越好」没申报齐，不汇总 | 已实现 | `test/ladder.test.ts` |
| SMV-SYNTH-007 | 比值在对数尺度上汇总，结果与独立参考实现一致 | 已实现 | `test/ladder.test.ts`、`test/stats.test.ts` |
| SMV-SYNTH-008 | 文献计量永不进效应量轴 | 已实现 | `test/ladder.test.ts` |
| SMV-SYNTH-009 | 效应量度量不认识，只有那一行标成不支持，合成表照样出 | 已实现 | `test/effects.test.ts`、`test/read-back-and-source.test.ts` |
| SMV-SYNTH-010 | 分格前去掉多余空格，只有分析方式不分大小写 | 已实现 | `test/read-back-and-source.test.ts` ×2 |
| SMV-SYNTH-011 | 解析到的干预不同，不合成一格 | 已实现 | `test/read-back-and-source.test.ts` |
| SMV-SYNTH-012 | 图里混进一条带数字的社区记录，整张图就不合起来算 | 已实现 | `test/ladder.test.ts` |
| SMV-SYNTH-013 | 合成表核过的社区数字，照旧可以合 | 已实现 | `test/ladder.test.ts`、`test/synthesis.test.ts` |
| SMV-SYNTH-014 | 一格里有没解决的抄录冲突，这一格不汇总 | 已实现 | `test/community.test.ts`、`test/synthesis.test.ts` |

## 标签键与作品键（`spec/tag.feature`）

| 编号 | 场景 | 状态 | 测试 |
|---|---|---|---|
| SMV-TAG-001 | 繁体与简体、不同语言的写法不会被合并 | 已实现 | `test/tags.test.ts` |
| SMV-TAG-002 | 空的、不是字符串的、超长的标签不收 | 已实现 | `test/tags.test.ts` |
| SMV-TAG-004 | 制表符与换行当空白，不把两个词粘在一起 | 已实现 | `test/tags.test.ts` |
| SMV-TAG-003 | 同一篇的不同写法落到同一个键，认不出的拒收 | 已实现 | `test/ledger.test.ts` |
| SMV-TAG-005 | DOI、外部索引编号、PubMed 编号三种作品键都能反解 | 已实现 | `test/workref.test.ts` ×2 |
| SMV-TAG-006 | 归一后超过 100 个字符的标签，读口回参数不合法 | 已实现 | `test/doc-examples.test.ts` ×2 |

## 打标签器与贡献包（`spec/tagger.feature`）

| 编号 | 场景 | 状态 | 测试 |
|---|---|---|---|
| SMV-TAGGER-001 | 按整词匹配，不按子串 | 已实现 | `test/tagging.test.ts` |
| SMV-TAGGER-002 | 被否定的命中不算 | 已实现 | `test/tagging.test.ts` ×3 |
| SMV-TAGGER-003 | 很长的标题照样参与匹配 | 已实现 | `test/tagging.test.ts` |
| SMV-TAGGER-004 | 模型调用失败回「没有结果」，不回空标签 | 已实现 | `test/tagging.test.ts` |
| SMV-TAGGER-005 | 打包再收包：收包方词表里有的原样收到 | 已实现 | `test/tagging.test.ts` |
| SMV-TAGGER-006 | 不可信的包逐条报问题 | 已实现 | `test/tagging.test.ts` |
| SMV-TAGGER-007 | 收进来的贡献包进模型层 | 已实现 | `test/tagging.test.ts` |

## 还没挂到任何场景的测试文件

这些文件里的测试照常在跑，只是还没有对应的场景（20 个）——补场景时从这里挑：

- `test/appraisal.test.ts`
- `test/charts.test.ts`
- `test/community-decide.test.ts`
- `test/community-ports.test.ts`
- `test/contract-tables.test.ts`
- `test/demo.test.ts`
- `test/docs.test.ts`
- `test/doi.test.ts`
- `test/http-dispatch.test.ts`
- `test/ledger-frames-pins.test.ts`
- `test/onsite-intake-order.test.ts`
- `test/openalex-counts.test.ts`
- `test/openalex-paging.test.ts`
- `test/openalex.live.test.ts`
- `test/orthography.test.ts`
- `test/ports.test.ts`
- `test/provider-contract.test.ts`
- `test/service-gaps.test.ts`
- `test/settings.test.ts`
- `test/sync.test.ts`
