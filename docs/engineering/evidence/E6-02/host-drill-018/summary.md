# 0.1.8 宿主级升级/回退演练（发布门禁收据）

- 时间：2026-12-10 12:59–13:04 (CST)｜宿主 root@ts.leonhardt.tech:2026
- 容器：`typst-test-20261210-125928`（id `ecf6c10afb54`），`127.0.0.1:16992 -> 6806`，镜像 `ghcr.io/leonhardthust/siyuan:v3.8.12-p8`，workspace `/opt/typst-test-20261210-125928/workspace`；`bazaar.trust=true`；**演练后已 `docker rm -f` + 删目录**
- 既有容器 `siyuan`、`typst-p8-dark`、`hustradio-*` 全程未触碰，清理后复核仍 Up

## 包
| 角色 | 路径 | sha256 | 文件 |
|---|---|---|---|
| 候选 0.1.8 | `tmp/release-candidate-018/package.zip` | `61dc350e…bd` | 78（brotli） |
| 上一版 0.1.7 | `/tmp/prev017/package.zip` | `a2ea38b4…17` | 73（raw） |

## 步骤（8/8 ok）
1. baseline-install-0.1.7：73 文件 raw，version 0.1.7；restart #1 + 启用 restart #2
2. host-load-0.1.7：loadPetals → `siyuan-typst-math:0.1.7`，782,706 JS bytes；kernel `loaded petals [… petals=[siyuan-typst-math]]`
3. render-0.1.7：块/行内 SVG 各 1（4.1s）；25 fonts/wasm 全部 200；packed-assets 请求 0；0 错误
4. upgrade-to-0.1.8：清空后装 78 文件 brotli（25 .br.bin + vendor/brotli-dec.wasm 208,439B），version 0.1.8；restart #3
5. host-load-0.1.8：loadPetals → `siyuan-typst-math:0.1.8`，816,285 JS bytes
6. render-0.1.8：块/行内 SVG 各 1（2.7s）；asset-storage 200/10,576B；25/25 .br.bin 200；decoder 200/208,439B；0 4xx/5xx/pageErrors；transport sha `7e59b872…` 三方一致
7. rollback-to-0.1.7：清空后装回 73 文件 raw，version 0.1.7；restart #4；loadPetals → 0.1.7
8. render-after-rollback：块/行内 SVG 各 1（4.1s）；25 fonts/wasm 200；packed-assets 请求 0（无残留 404）；stale .br.bin 与 decoder 404；0 错误

容器人工重启共 4 次（`docker inspect RestartCount=0`，手动重启不计）。

## 收据
- 收据：`/tmp/host-drill-018/host-upgrade-rollback-20261210.json`
- 校验：`validHostDrill=true`、`gateWouldPass=true`（候选 sha 与 final-candidate.json 一致）→ 记录 `receipt-validation.json`
- 注：仓库现有 `docs/engineering/evidence/E6-02/host-upgrade-rollback-20261210.json` 绑定 0.1.7（a2ea38b4），故 host gate 仍为 MISS；把本收据落到 evidence 路径后即可满足门禁条件（本次未写仓库）。

## 证据
`/tmp/host-drill-018/evidence/`（32 文件）：step1/2/3 的 observation JSON、loadPetals JSON、截图（full/initial/mathblock）、http 检查、restarts.log、各 run 日志；另含首次失败尝试 `step1-017-observation-FAILED-wrong-port.json`（harness 旧默认端口 16991 导致，非产品失败）。

## 限制
- 单宿主、browser-desktop（Playwright 1.48/Chromium 130），未覆盖 Electron/mobile
- 新 workspace 需先 `bazaar.trust=true` + 一次 `setPetalEnabled`（环境初始化，非版本行为）
- 渲染以 shadow DOM SVG 存在性 + 截图为证据，非 golden 像素对比；未做全 78 文件树哈希、preset 降级、导出/主题/CJK 缺字
