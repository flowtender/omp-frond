# 参与贡献 omp-frond

[English](../CONTRIBUTING.md)

本仓库包含 omp-frond，它是 [omp (oh-my-pi)](https://github.com/can1357/oh-my-pi) 编码智能体的浏览器前端。

## 改动应该提交到哪里

- **Frond 的界面、服务端和文档**：请在 `flowtender/omp-frond` 提交 issue 或 PR。超出 bug 修复范围的改动请先开 issue。
- **OMP SDK 的行为**（会话、工具、提示词、重试或 SDK API）：请反馈到 [can1357/oh-my-pi](https://github.com/can1357/oh-my-pi)。本仓库以精确锁定的包版本使用 SDK。
- **SDK 版本变更**：版本号变化不能证明兼容性。SDK 升级遵循 [docs/upstream-maintenance.md](./upstream-maintenance.md) 中的流程。

## 提交 PR 之前

- **新功能请先开 issue**，说明使用场景。
- **一个 PR 只做一件事**，不相关的修复请分开提交。
- **修 bug 时写清楚**如何在基础分支上复现，以及为什么这个改动修的是根因而不是症状。
- **运行检查**：`bun run typecheck`、`bun run lint`、`bun run test`。开发期间不要运行 `bun run build` 或 `next build`（见 [AGENTS.md](../AGENTS.md)）。
- **新增界面文字要做翻译**，应用支持的每种语言都要加上（见 [国际化](./i18n.md)）。
- **阅读相关的参考文档**：[架构](../architecture.md) 说明代码布局，[docs/reference/](./README.md#reference) 记录各部分的行为；改动哪些部分，就读对应的文档，并在同一次改动中更新它们。
- **尽量不引入新的运行时依赖**；确实需要时请说明理由。
