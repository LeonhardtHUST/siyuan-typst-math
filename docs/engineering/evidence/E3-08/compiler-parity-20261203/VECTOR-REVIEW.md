# E3-08：原始矢量字节差异及候选替换门禁

**已独立只读复核，未运行编译器或宿主。** [对照矩阵](audit2-matrix.json)的 5 份原始矢量样本都在等长前提下有字节差异，但同一冻结渲染器产生逐字节相同的 SVG；整篇 PDF 是独立分支，也逐字节相同。样本未保存原始矢量载荷，不能从摘要、差异偏移或序列化源码推断具体变化字段。SVG 路径与归一化 SVG 摘要不代表原始矢量摘要。

- [实际文档编译路径](../../../../../src/typst/worker-runtime.ts#L674-L740)：矢量数据在 Worker 作业内输入刚重置的渲染会话；SVG 与直接 canvas PNG 消费它，PDF 直接返回，不消费它。行内基线来自[编译器查询](../../../../../src/typst/worker-runtime.ts#L775-L798)。[Worker 线协议](../../../../../src/typst/worker-protocol.ts#L93-L139)发送最终 SVG/PNG/PDF、诊断及几何等，不发送原始矢量或其摘要。
- [服务缓存](../../../../../src/typst/worker-service.ts#L537-L591)和[便携导出缓存](../../../../../src/features/formula-export/document-export-job.ts#L82-L88)持有已渲染/可导出的内容。文件名[指纹](../../../../../src/features/formula-export/svg-export.ts#L124-L130)基于 SVG 文本；[Agent API](../../../../../src/features/agent-api/session.ts#L22-L38)不输出矢量。没有发现跨版本读取私有矢量归档的路径。不能用这项审查代替实际直接 PNG 读回。
- [引擎身份](../../../../../src/typst/runtime-assets.ts#L36-L53)以及[编译服务键](../../../../../src/typst/worker-service.ts#L264-L276)含 SDK、编译器/渲染器 WASM、字体与锁的摘要，未单列胶水摘要。候选晋级必须验证同包正确胶水配对，不能假定只换胶水会隔离缓存。

**下一运行验收：** 在精确候选包和真实宿主上验证严格 CSP、既有公式 SVG/基线/警告、整篇 SVG、直接 canvas PNG 与逐页 ZIP（不是从 SVG 临时代制），以及资源/输出预算。以同一输入做热旧版 → 冷候选 → 恢复旧版，加迟到回包，要求零跨配对缓存命中或旧挂载；同配对温缓存/正常轮换独立检验。配对失败、跨版本陈旧结果或用户可观察回归即停，不把私有二进制逐字节相同变为产品门禁。尚未证明正式包、宿主或回退行为。
