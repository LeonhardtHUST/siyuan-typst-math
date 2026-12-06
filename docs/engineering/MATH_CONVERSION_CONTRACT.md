# R1 原子公式转换契约

状态：proposed。task-66 已完成固定源码定位；本文件确定后续实现约束，不代表转换、CAS 或宿主验收已经通过。菜单扩展与事务转换分开验收。

## 基线与已有事实

- SiYuan 固定 `v3.8.10` / `be17ed1e0510bb6371cb8a162e16898a697fa118`，Lute 为该版本模块锁定的 `18fb7e8f8a9f`。当前菜单补丁依赖已有数学 registry 补丁；stock 3.8.8 的键盘测试不能替代此基线。
- [同步事务入口](<../../tmp/r1-fixed-kernel-contract/kernel/model/transaction.go#L225>)持有 `flushLock`，先执行已入队事务，再开始目标事务。仅前端 `awaitResponse` 或 API 返回成功，不能把普通异步提交变成原子条件更新。
- [同次文档读取](<../../tmp/r1-fixed-kernel-contract/kernel/model/transaction_source.go#L188>)及[登记原文件](<../../tmp/r1-fixed-kernel-contract/kernel/model/transaction_source.go#L210>)能够绑定实际读取的 `original`；[最终写前比较](<../../tmp/r1-fixed-kernel-contract/kernel/filesys/tree.go#L650>)核验 `recorder.before`，用于拒绝执行锁之外的文件变化。转换必须接入这条来源日志，不能只在 HTTP handler 中先读后比较。
- 现有 `collectionRemovalSourceVersions` 属于来源删除语义，不复用为公式转换字段。Undo 在提交之后记录；一笔独立转换应形成一个撤销单元。
- Markdown/Kramdown 投影会格式化，Lute 数学块解析会 trim，行内解析对换行和未转义 `$` 有限制。拼接 `$...$` 或 `$$...$$` 后重新解析不足以证明源字节无损。

## 专用操作与提交顺序

采用新的 `convertMath` 单操作同步事务。内核读取目标 AST、执行原子条件检查、生成正反向快照；客户端不能注入 undo 快照。操作不改变既有 `.sy` 格式，不转换 KaTeX 与 Typst 语法，也不增删现有 `\t{}` / `\traw{}` 源包装。

提交数据至少包含 notebook/box、rootID、blockID、方向、预期根来源版本、内核给出的目标 AST 路径和预期公式内容。预期版本绑定 box/root/path 与实际原文件字节摘要，不用 `updated` 时间戳或格式化 Markdown。缺失、过期、目标不唯一或路径类型不符均拒绝，不允许客户端选择“忽略冲突”。

执行顺序固定为：

1. 验证调用权限、加密笔记本 lease、文档及祖先 readonly。
2. 在执行锁中排空旧队列，读取 tree 与同次 `original`，比较来源版本。
3. 在未修改的树中验证 blockID、路径、节点类型、原源与相邻结构指纹。
4. 在独立 AST 副本规划转换，检查来源字节、身份与支持范围，生成内核自有 before/after 快照。
5. 将预期来源接入文档来源日志，执行持久化及最终写前比较；发生异常走原有回滚链。
6. 仅提交成功后记录 undo、广播、返回成功与焦点 ID。失败不广播未提交操作，不增加撤销记录，也不先改客户端 DOM。

需要独立只读 snapshot 接口返回受认证的版本及内核目标描述。该读取也必须在一致状态下完成；最终提交仍重新检查。不得用“flush 完后另读”替代锁内同次读取。

## 目标定位

行内公式没有独立块 ID。内核目标使用 blockID + AST 子索引路径 + 节点类型 + 精确原源 + 相邻结构指纹，支持原生 `NodeInlineMath` 和仅含 `inline-math` 的 `NodeTextMark` 两种表示。不得按源字符串搜索第一个匹配项。

DOM 路径不是 AST 路径。前端选中 span 与内核 snapshot 的映射必须先证明所属块结构一致，再接受内核返回的路径。只比较公式列表和 ordinal 不足以发现尚未保存的正文变化；指纹必须覆盖整个段落的有序正文、标记及公式位置。重复同源公式按已验证的结构位置一一对应，不按值搜索。

候选协议由内核用锁定 Lute 生成 canonical BlockDOM，再用不执行脚本或加载资源的解析器抽取结构化展示签名；前端对实际 DOM 做同规则有界遍历。直接比较解析后的原始 `data-content` 属性表示，不先双重 unescape。公式渲染子树可作为终端节点排除，但只排除已证明的运行时装饰；不能全局剥离用户 U+200B/U+2060、空白或实体，也不把服务器 HTML 注入页面。内核需要验证渲染公式全序与原 AST path 全序对应，前端只有在完整结构一致时才接受目标 ordinal。此协议及双端同构 fixtures 尚未实现；无法区分用户内容与派生边界时返回 unsupported，不自行改选目标。

## ID、属性和正文

- 仅包含目标公式的段落转数学块，以及数学块转仅含行内公式的段落，保留原 outer block ID 与完整持久 IAL。
- 混合段落拆分保留目标外 AST，不全文重解析。原 paragraph ID 归首个仍存在的文字片段：有 before 则归 before，否则归 after；新数学块和另一个文字片段由内核生成新 ID。
- 原 IAL 只归原 ID。新片段仅复制经过列举和测试的展示属性；数据库条目绑定、书签等身份属性不复制。首版不确定的属性组合应拒绝，而非静默丢弃。
- 不把包装在链接、粗体、颜色或复合 TextMark 内的目标自动提取为块。必须先支持并测试其属性分配，或向用户解释不能转换。
- 原源按内容字节复制到新 AST。JSON 保存重载及 BlockDOM 往返必须保持公式内容；CRLF、首尾空白、未转义 `$` 等若在必经路径变化，应拒绝并指出原因。不能声称恢复宿主历史解析时已丢失的字节。

Undo/redo 重用内核快照中的新 ID，恢复前检查位置、内容及 ID 占用。发生身份冲突拒绝，不调用普通 insert 的自动换 ID 逻辑掩盖问题。[块交换恢复](<../../tmp/r1-fixed-kernel-contract/kernel/model/transaction_block_swap.go#L230>)可参考，但其顶层约束不能直接推广到嵌套容器。

## 前端桥

菜单动作先从队列外 await 原生 flush，再把 snapshot 和单操作提交作为同一 protyle 的队列任务执行；任务内不能再 flush 或等待队尾，避免等待自身。[flush 实现](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/index.ts#L724-L734>)会等正文和事务，但[队尾等待](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/util/transactionQueue.ts#L68-L75>)吞掉旧任务 rejection，所以 flush 返回不是上一笔保存成功的证明，仍需完整块结构比对。

进入队列、snapshot 返回、提交前和 callback 都核验当前实例、editor 连接状态、rootID、目标及可写性。还需明确支持原生输入的短时编辑租约或等效保护，避免 await 网络期间新输入尚未入队而被成功刷新覆盖；不能只看公式源是否相同。IME 无可靠状态、活动公式输入未保存、目标被重建或结构变化时先拒绝。内核 CAS 负责拒绝提交前已持久化的跨窗口版本变化，不把它宣称为能观察其他客户端全部未保存输入。上述本地输入保护及真实并发 fixtures 仍未实现。

菜单动作不预改 DOM、不预加 undo。提交失败保留当前视图。若已经提交但 callback 对应视图过期，不把结果写到新打开的文档；只更新正确 root 的历史状态，并通过已有刷新链展示已提交状态。

## 实现与测试拆分

1. **纯 AST planner**：实现两方向、sole/mixed、精确源、ID/IAL 分配及 unsupported 结果。输入副本零污染，使用锁定 Lute，隔离 Go 回归，不包含持久化或权限证明。
2. **来源快照与内核操作**：新增专用来源版本字段、同步 action 分流、来源日志接线、内核生成的 inverse；覆盖多窗口旧版本、读后写前文件冲突、写失败零广播/零历史、readonly 和加密兼容。
3. **类型契约与前端队列桥**：从 `kernel/apicontract` 源生成 schema 与声明，不能手改 generated；核既有 Petal 同步规则后完成随补丁的声明产物及维护说明。
4. **菜单接线与合成宿主**：两个原生“转换为”入口、重复公式、混合正文、撤销重做、冲突及禁用清理全部真实验收。

固定源码规则禁止编译/替换产品内核二进制或重启开发者实例；当前只做隔离测试与契约生成。后续 patched 运行时验证必须使用符合该规则的构建交付，不能擅自重建或替换正在使用的内核。

原43项及 R1 的完整验收范围保持，单个 planner 或菜单测试通过不关闭父任务。
