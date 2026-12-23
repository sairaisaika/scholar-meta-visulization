# Working in Scholar Meta

For interface, dependency-port or tagging changes, start with the short
[engineering entry](docs/wiki/Engineering-entry.md). It maps concrete questions
to declarations, implementations, callers, rules and focused tests, which is
usually faster than guessing filenames.

Query from this repository: `python tools/wiki.py query "外部源端口"`.
Use `python tools/wiki.py list` for supported questions. Routes resolve current source positions;
verify the cited implementation before editing. If a route is missing or stale,
use a targeted source search and repair that route. Source wins over stale docs.
No full-wiki reading requirement.

Read [CONTRIBUTING.md](CONTRIBUTING.md) before edits; its public-engine boundaries
apply. Interface or behavior changes require the relevant contract/version,
CHANGELOG, snapshots and documentation updates described there. Run `pnpm check`
before committing; report platform limitations accurately.

跨接口任务先运行 `python tools/wiki.py task interface-change`，一次列全四类工作面和十二条路由。此命令只读取清单/文档；选定 route 后再 query 定点解析源码。地图是声明范围，不能当作自动推断的全项目影响图。

## Cross-checking feasibility research

If you are asked to independently cross-check the feasibility research, start from
[docs/wiki/Feasibility-brief.md](docs/wiki/Feasibility-brief.md) and follow the rules at
its top. It contains only the questions, the method and empty result columns. Until you
have written down your own results, do not open `docs/wiki/Feasibility-research.md`,
`docs/wiki/Delivery-plan.md`, or the correction note at the top of
`docs/wiki/Architecture-feasibility.md`: they contain the other side's conclusions.
