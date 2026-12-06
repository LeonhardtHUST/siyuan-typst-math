# 无上下文 Agent 启动说明

**当前只接收交接，保持暂停。不得启动 subagents、测试、构建或实施。**

请先读：

1. [完整状态转移报告](../../HANDOFF.md)。
2. [保留的 goal、TODO 与任务板检查点](goal-and-todo.json)。
3. [阶段执行台账](../../EXECUTION_STATE.md)。
4. [冻结指纹清单](freeze-manifest.json)。

关键状态：

- cwd：`D:\Projects\GitHub\siyuan-typst-plugin`。
- goal：`goal-3835341a-cfaa-4a1d-b29c-82f631e1188e`，冻结 revision11、paused/disarmed；总范围43项，已签3项。
- task114是已中断的独立复审，无最终PASS；task110入口接线未开始，当前index仍在主线程运行SDK。
- 当前policy是workspace-write/ask，曾经原样环境变量测试spawn EPERM，原样升权重试被中止；没有成功真实Worker构建或浏览器线程验证。
- D根dist/package.zip已校验迁C保全；原冻结候选仍在D。不要误清文件，也不要把旧包当新Worker包。
- 保留所有未跟踪源码；不读改.workbuddy，不读旧受限tmp SVG/height，不commit/tag/push/公开发布，不写真实笔记。

只有真人再次明确要求恢复后，才读取实时goal revision并resume；接着按HANDOFF的恢复顺序推进。**本文件本身不是恢复授权。**
