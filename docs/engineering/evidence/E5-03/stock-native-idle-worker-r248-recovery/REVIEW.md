# E5-03：r248 原版 Linux 桌面空闲回收证据

- 日期：2026-12-03（Asia/Shanghai）。判定：**Linux 桌面子门禁 PASS，E5-03 父项未签收。**
- 宿主：SiYuan 3.8.12 / Electron 44.11.5，Linux x86_64。候选 SHA-256 `ecd62b726b46743a586e7dd9d5df5600b0a9ae7b581da68393d03e78bea3300e`，35,955,678 B；已存在的根发行包未替换。
- [原始报告](report.json#L153-L211)：首次预览创建 Worker，确认编辑器可见时空闲约 30 s（29,997 ms）且 Worker 已消失；缓存 PNG 在 Worker 不存在时下载完成，256×144、4,531 字节，经 PNG 签名、块 CRC、IDAT 和像素复核。后续栅格与 PDF 重新编译得到不同的 Worker。下载本身不重建 Worker。
- [隔离报告](report.json#L1579-L1643)与[运行器](run.sh#L20-L33)：进程非 root，隔离 mount/PID/网络命名空间，仅回环接口，只读挂载输入、单独 HOME/XDG。合成文档未变；原生 Safe Quit 退出 0，无残留。因此不推论一般安装环境的对外网络行为。
- [运行日志](run.log)记录通过；[退出回执](exit.txt)由包装层记录，非独立测量。经独立 reviewer 只读复核：12/12 哈希一致，运行报告和 PNG 与原夹具输出逐字节相同，实际服务入口/Worker 字节与固定候选一致；独立重跑核验器通过。仓库归档再次复算通过。校验：在本目录执行 `sha256sum -c SHA256SUMS` 和 `python3 verify.py .`，不需要启动宿主。[哈希清单](SHA256SUMS)自身 SHA-256 `e2672b09df91c9529a7b186bd9eaa2b427741b06c20370e20fbde1fa4b42c59a`。
- `stage.sh`、`run.sh`、`gate.mjs` 等为实际执行脚本原样留证。`stage.sh` 保护原证据目录并使用运行当时路径；不要直接从本归档启动或覆盖原 stage。旧 attempt-a 的空文件没有作为证据使用。
- 不覆盖 Android/iOS、真实后台/内存压力与 RSS、离线冷暖移动启动、移动端恢复、其他宿主或发布门禁；E5-02 仍为依赖。文件已归入项目证据目录，未提交、未上传。
