# Brotli 候选 + 冷启动/升级回滚 宿主验证（第二轮）

- 时间：2026-12-10 12:32–12:38 (CST)｜同一新容器 `typst-test-20261210-122204`（`127.0.0.1:16991→6806`，镜像 `ghcr.io/leonhardthust/siyuan:v3.8.12-p8`）
- 全程未触碰既有 `siyuan`、`typst-p8-dark`、`hustradio-*`（复核仍全部 Up）

## 三个本地候选包（sha256 已记录）
| 候选 | 文件数 | 安装字节 | zip 字节 | sha256 |
|---|---|---|---|---|
| gzip `/tmp/packed-f2/package.zip` | 74 | 40,929,722 | 36,001,573 | `757f71430546caf7e5610e9dc099fa93d09858428628e3716caab053f0d99d69` |
| brotli `/tmp/packed-br/package.zip` | 78 | 33,816,520 | 28,790,366 | `b7e92f02c43ad7ca23d269d8371791e6bb422c87b2651670160863958d6aa942` |
| raw `/tmp/raw-f2/package.zip` | 73 | 62,475,383 | 36,053,514 | `4f516d0357f6aec2fe7fc74cab765cee7750521d5a7923b5bc1e6227c326b761` |

brotli 布局：25 个 `packed-assets/*.br.bin`、`vendor/brotli-dec.wasm`(208,439B)、`vendor/typlet-mathml.js`、3 个 brotli 许可；`fonts/`、`wasm/` 目录不存在；manifest `transport.sha256` = `.br.bin` 文件 sha（已验证）。raw 布局：无 `asset-storage.json`，含 `fonts/`(23) + `wasm/`(2)。

## 1) Brotli 安装与真实渲染（通过）
- 先备份原插件目录：`backup/plugin-gzip-packed-20261210-122204.tar.gz`；清空后装入 78 文件；**仅重启新容器**（ready_after_attempts=4）
- 插件加载：`[typst] 已注册数学渲染器（KaTeX 零开销模式）`；kernel 日志 `loaded petals [frontend=browser-desktop … petals=[siyuan-typst-math]]`
- 同一文档 `20261210122349-8asyqsl`：块公式 `\t{x^2+1}` 与行内 `\t{e^{i\pi}+1=0}` 均渲染，block/inline shadow SVG 各 1；全页截图与第一轮 gzip 截图 **byte 级相同**（sha256 `03e5d5c5…`）
- 网络：`asset-storage.json` **200 / 10576B**；`vendor/brotli-dec.wasm` **200 / 208,439B**；**25/25 个 `.br.bin` 全部 200**（`.gz.bin` 请求 0）、`loadPetals` 200、`index.js`/`typst-worker.mjs` 200；`fonts/`、`wasm/` 目录请求 **0 次**（curl 直测均 404，残留旧 `.gz.bin` 路径也 404）；插件 4xx/5xx **0**、pageErrors **0**、requestFailures **0**
- transport 三方一致：manifest `7e59b8725b87e8c804be011b7bcf04f70bb54ae1213bec95f86c121e132609a2` = 远程文件 sha = 本地 zip 成员 sha，size 167,426，HTTP 200；安装树 78/78 文件 sha 与本地 zip 全一致

## 2) 冷启动对比（各 3 次，交替顺序；每次新浏览器 context + CDP 禁缓存 + 仅重启新容器清内核缓存）
同一文档同一公式；`firstSvgMs` = 文档 `performance.now()` 到第一个 Typst SVG（shadowRoot 内）出现。

| 指标 | brotli (med) | gzip (med) | 差值 |
|---|---|---|---|
| 首 SVG 出现 (ms) | **6216.6** | 6800.3 | −583.7 ms（−8.6%） |
| 插件资源总字节 | **27,861,014** | 35,083,599 | −7,222,585（−20.6%） |
| 25 个 transport 字节 | **27,689,011** | 35,014,084 | −7,325,073（−20.9%） |
| 插件资源最晚 responseEnd (ms) | **4507** | 5750 | −1243 ms |
| asset-storage.json 耗时/字节 | 19 ms / 3048 B | 20 ms / 3048 B | ≈0 |
| 最大 transport（NotoSerifCJK .br/.gz） | 16,719,297 B / 961 ms | 20,127,156 B / 782 ms | 字节 −17%，耗时 +179 ms |
| 资源请求数 / nav loadEventEnd | 29 / 1233 ms | 28 / 1302 ms | − |

原始样本：brotli 6614.2 / 6161.9 / 6216.6 ms；gzip 6527.4 / 6800.3 / 6958.6 ms。6/6 次均渲染成功、0 错误；均在 10s 内（最慢 6958.6ms）。
注：禁缓存冷启动含 wasm 编译，首 SVG 要 6–7s；brotli 最大字体块解码耗时略升但在总线上仍更快。

## 3) 升级 / 回滚（通过）
| 步骤 | 文件数 | 渲染 | 资源与错误 |
|---|---|---|---|
| brotli → **raw 回滚** | 73（fonts 23 + wasm 2，无 asset-storage.json） | 块/行内 SVG 各 1 | 25 个 fonts/wasm 请求全 **200**；`packed-assets` 请求 **0**（无残留 404）；插件 4xx/5xx 0、pageErrors 0 |
| raw → **brotli 升级回** | 78 | 块/行内 SVG 各 1 | asset-storage 200；25/25 `.br.bin` 200；brotli wasm 200；fonts/wasm 目录请求 0；0 错误 |

## 失败点 / 未完成
- 无阻塞失败；未出现 10s 未渲染。
- 唯一 Console 警告仍为良性 `[typst] 预设数据无法识别，已忽略（不改写原数据）: 预设数据不是对象`。
- 冷启动首 SVG 偏低但非网络瓶颈（wasm 编译主导），未做 CPU profiling；主题/dark、CJK 缺字、导出未覆盖。

## 证据
- 远程：`/opt/typst-test-20261210-122204/evidence-brotli/`（36 文件：http-checks-brotli.txt、br-functional/raw-functional/br-restored observation JSON、cold-{br1..3,gz1..3}-cold.json、cold-suite.log、cold-analysis.json、截图、remote-brotli-plugin-sha256.txt、final-state.txt；另有 `backup/` 备份与 `packages/` 三个包副本）
- 本地：`/tmp/host-evidence-brotli/`（summary.md / summary.json / cold-analysis.json + evidence/ 全量副本）

## 最终状态与清理
- 容器 `typst-test-20261210-122204` **仍运行**（Up，127.0.0.1:16991→6806），当前安装 **brotli 78 文件**，`bazaar.trust=true`、petals 已启用
- 清理：`docker rm -f typst-test-20261210-122204 && rm -rf /opt/typst-test-20261210-122204`
