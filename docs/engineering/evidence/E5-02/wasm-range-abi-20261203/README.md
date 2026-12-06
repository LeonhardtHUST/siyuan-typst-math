# E5-02：固定 WASM 页段 ABI 构建与独立复验

**通过：固定编译器 WASM + 原始 ESM 的本地 Node 层。未验收：浏览器 Worker/CSP、SiYuan 插件、根包或分发。**

- [构建说明](build/REPRODUCE.md)与[产物清单](build/outputs.sha256)绑定已验证的匹配 [WASM](../../../../tmp/e502-wasm-range-resume/artifact/pipeline/pkg/typst_ts_web_compiler_bg.wasm) `050b787f…7159f`、[ESM](../../../../tmp/e502-wasm-range-resume/artifact/pipeline/pkg/typst_ts_web_compiler.mjs) `76ce52d3…6ff0`、[声明](../../../../tmp/e502-wasm-range-resume/artifact/pipeline/pkg/typst_ts_web_compiler.d.ts) `55a24869…fa3`。工件与编译缓存留在临时目录，未入包；归档内历史绝对路径仅指原记录，不是通用运行入口。
- [独立复验](independent/REPORT.md)：62 项原工件/输入/测试证据摘要通过，25,184 个本地 vendor 文件校验一致；未独立重建。独立 Node 24 合成运行使同一胶水收到真实范围 PDF 与结构化诊断，五种模式、整篇与全范围字节一致、子集与错误行为已验证，运行期零网络请求尝试。[作者合成结果](build/smoke.jsonl)另含未由复验者重复运行的嵌入文件、增量等对照；[PDF 读回](build/pdf-readback.jsonl)与[独立六对复核](independent/pdf-parity.log)区分 WASM/原生语义与像素一致和文件逐字节一致。
- [归档清单](SHA256SUMS)重算通过。未经确认不提升候选。不关闭 OBL-14/15；尚缺对应新产物的确切来源包、生产配对、严格 CSP 和真实宿主验证。
