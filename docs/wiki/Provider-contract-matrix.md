# 外部源约定

上半是外部源端口的能力与失败语义矩阵，下半是 OpenAlex 这一个实现现行的数值。两部分都是 2026-10-21 核对的。

## 端口能力与失败语义

入口为 ExternalEvidenceSource（src/ports.ts），由 createEvidenceService 消费；OpenAlex 实现经 createOpenAlexSource 装配。先查询 external-source / host-ports，再核对引用测试。这一轮完成的是现有端口的可复用服务消费端套件与边界盘点，不是所有适配器认证，也不是第二源已实现。

| 维度 | 约定与已验证案例 | 可直接定位的测试 |
|---|---|---|
| 必需能力 | id、suggestTopics、nodeBundle、sampleWorks；类型约束不等于不可信运行时对象验形 | src/ports.ts ExternalEvidenceSource；test/service.test.ts 标签级研究图谱 |
| 未配置源 | 站内仍可用，外部 not_queried；节点 not_configured | test/service.test.ts “没配外部源”与“节点 id 验形” |
| null / 空 | 没问成不缓存、下次重问；成功查无缓存；并发合并 | test/service.test.ts “② 「没问成」不缓存、下次再问；「查无」缓存；并发合并” |
| partial bundle | 仍可展示，响应标 `siblings_partial`、不进公共缓存；进程里记半分钟，过后重取 | test/service.test.ts “兄弟没取全的缩放包” |
| children 可选 | 方法不存在省略字段；失败 null，非成功空；partial 不长缓存 | test/service.test.ts “外部源没有 children 方法”与“上级三级问外部树并缓存” |
| counts | 外部格子缓存，站内层现算 | test/service.test.ts “⑤ 计数” |
| 宿主抛错 | 文章源异常成为 unavailable；不能报告空图 | test/service.test.ts “文章源抛错” |
| 缓存故障 | get/set 抛错仍取外部结果 | test/service.test.ts “缓存抛错” |
| HTTP 失败 | 非成功/坏正文为失败；429 预算与等待行为另见 transport | test/openalex.test.ts “429 退避”与“标签解析三态” |

## 可执行矩阵与复用

运行：`pnpm exec jest --runInBand test/provider-contract.test.ts test/service.test.ts test/openalex.test.ts test/openalex-counts.test.ts`。

`test/provider-contract.ts` 导出 `providerContract(name, make)`。make 接受 Partial<ExternalEvidenceSource> 方法替换，构造可受控适配器；每个测试有独立服务、缓存和固定时钟，不依赖真实网络。`test/provider-contract.test.ts` 执行20个案例（含共享缓存隔离）；fixture 的零计数与空数组是合法成功，不是缺数据替身。

| 能力 | null | 空/零 | 抛错 | 缺可选方法 | 缓存/partial |
|---|---|---|---|---|---|
| suggestTopics | unavailable且再问 | no_match且缓存 | service unavailable且再问 | 必需，缺失不支持 | 既有并发合并测试保留 |
| nodeBundle | service unavailable且再问 | 无合法“空节点”；实现了可选的 nodeLookup 时，明确没有 ⇒ service not_found 并在进程里记十分钟 | service unavailable且再问 | 必需 | partial可显示、标出来，半分钟后重取 |
| sampleWorks | 图仍可用，external_match unavailable | []成功matched | service unavailable且再问 | 必需 | 成功空也缓存 |
| children | children:null且再问 | []成功且缓存 | service unavailable且再问 | 字段省略 | partial:true不长缓存，半分钟后重取 |
| counts | unavailable且再问 | total:0成功 | service unavailable且再问 | not_configured | 并发/后续成功读合并；get/set故障仍取数 |
| topicsForDois | 名字候选仍在，cited:null且再问 | []成功且缓存 | service unavailable且再问 | 保留名字候选 | get/set故障仍取数 |

表里的「再问」不是立刻：一次没问成（null 或抛错）之后，同一个键 30 秒内不再出网，照那一次的样子回，过后才再问；只记在进程里，不进宿主缓存。

当前 service 对某个方法返回 null 与抛错不一定相同（例如 DOI null 允许名字候选降级，而抛错使整个 suggestBindings unavailable）。这是观察到并钉住的边界，不擅自把异常转换成“零”或更宽成功。自定义适配器应按端口将预期上游失败转换为 null；任意 JSON 必须先验形，不能把 TypeScript 声明当运行时安全保证。

共享缓存以source.id隔离：测试分别使用openalex/crossref命名空间与相同节点ID，确认不串缓存。第二命名空间只是受控fixture，**不是Crossref真实适配器**。接入新源时可复用此套件并提供其受控factory；还须独立验证实际请求/响应映射、来源ID与节点形状、协议字段、错误处理和真实服务。OpenAlex 的现行数值见下一节。

范围外：任意坏缓存值的通用验形、跨实例原子预算/锁、TTL过期时钟与无限故障笛卡尔积不是本次认证结论；新组合有具体故障再补测试。第二源选择属于R07，不把受控套件通过当作上线。

## OpenAlex 现行数值

这里的“核对完成”指当前 REST 适配器范围内的官方合约核对、离线保护与有界真实验收，不表示全局额度协调，也不表示永久兼容上游未来版本。

| 合约 | 现行来源与处理 | 验收 |
|---|---|---|
| 普通列表页长 | [paging](https://help.openalex.org/api/paging/) 支持 1–100；200 为废弃兼容。兄弟/子节点用 100，页码翻页与 partial 保留 | 离线 224 节点三页；真实请求页长 100 与第 2 页 |
| 分组页长/完整性 | [grouping](https://help.openalex.org/api/grouping/) 仍支持 200；group 数不是总组数；后续页走 cursor，不走 page | 布尔/数值 key 兼容，数值未知哨兵 -111 归为 unknown；最多 20 页；重复 cursor/key、计数漂移、页失败、满页无结束证据均返回 null，不能伪造全量。9 个离线测试 |
| DOI 批量 | [authentication](https://help.openalex.org/api/authentication/) OR 最多 100 值；现有保守批量 50 和 per_page 50 合法 | 保留 50 分批、任一失败返回 null 的测试；真实请求两个 DOI |
| 计费单位 | [pricing](https://help.openalex.org/access/pricing/)、[errors](https://help.openalex.org/api/errors/) 与响应头分开核对 | 核对时列表 1 credit 对应 cost-usd 0.0001；主题实体 0、错误 400 为 0。只记录观测，不把换算当永久价格 |
| 预算 | 实例按 UTC 日累计实际有效计费头；每次尝试前重查；坏正文也可能已计费 | 无跨实例/全局硬限额；并发和未知的下一次成本可越预算；onCredits 回调不是原子预留 |
| 429 | 官方可能表示速率或日额度；明确零 remaining 停止，长 Retry-After 交宿主；其余最多重试两次 | 零 remaining 仅说明上游报告无剩余，不能保证细分所有计费/速率方案；没有解析任意错误正文。日志只记 status 与有限原因 |
| 密钥/身份 | Bearer 头；无 key 允许基础查询；cursor 后续页需要 key | 不把 key 放 URL、日志或回执；不自动获取 key 或买额度 |

### 最近一次真实核对

2026-10-21，[live 39550342810](https://github.com/sairaisaika/scholar-meta-visulization/actions/runs/39550342810) 成功。

- 有界探针 `node scripts/probe-openalex.mjs <output.json>`：最多 6 次请求、无重试，只留白名单响应头与形状，不保存正文、账户身份或 meta.notice。那一次匿名运行 6/6 通过，合计 4 credits：主题实体（200，0 credit）、页长 100 的列表（16 行，1 credit）、列表第 2 页（1 credit）、两个 DOI 的 OR 查询（2 行，1 credit）、页长 200 的分组（24 组，1 credit）、坏过滤器（400，0 credit）；观测到的日限额头为 1000。另有先期 3 次诊断请求 2 credits，不计入这 6 次。
- 完整 live：测试 harness 串行、间隔 250ms、最多 80 次实际请求，12/12 通过，实际 32 次、30 credits（含成功、零费用与计数查询）。不限速直接跑时曾是 11 通过 / 1 失败（429 且零 remaining，一项重叠查询没取到）。这说明限速能避免自己造成的突发请求，不足以解释更早那次 CI 失败（提交 `665b890` 的 [live 39057903925](https://github.com/sairaisaika/scholar-meta-visulization/actions/runs/39057903925) 为 11 失败 / 1 通过，原日志没有 429 提前返回的原因，不能据此断言是密钥、出口还是源服务的问题）。旧注释里“约 25”的费用是历史数字，不作承诺。
- live 工作流每次先跑 6 次探针并把脱敏回执作为 artifact 上传，再跑有界完整 live；探针失败会让该工作流失败，离线 check 仍单独报告。共享的匿名出口可能被别的调用用尽，不能用假成功掩盖。上游变了或受控测试失败时，重新核对这一节并在 [TODO](TODO.md) 里立项，不删断言。

### 没有验证的

没有强行制造真实 429 或耗尽账户；HTTP 日期、长等待、零 remaining 与预算行为用受控响应测试。没有验证 100 个 OR 值的上限压力、付费账户、多实例额度、所有 group_by 组合或深游标的极端页数；只实现了现有适配器用到的路径。嵌套分组的下级截断若上游不提供结束证据，仍需单独评估；不把这份约定当成任意查询或全量导出的能力。

### 更早一轮：传输修复

基线 `a764c2b`。加了 5 个案例：很长的秒数与日期形式的等待、明确的零剩余、失败响应也计费与重试预算、坏正文也计费；相关三套测试 54/54 通过，完整 `pnpm check` 440 通过 / 12 跳过、14 个快照。那一轮没有跑真实接口，不算作真实核对。
