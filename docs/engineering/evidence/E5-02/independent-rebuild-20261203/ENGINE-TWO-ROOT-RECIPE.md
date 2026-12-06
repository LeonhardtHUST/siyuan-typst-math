# E5-02：两根目录引擎重建口径 v1

只读审计 task-70 的落地契约；不是已经成功的构建。依据[独立重建](CHECKPOINT.md)、[差异定位](PATH-ATTRIBUTION.md)和[合成 Rust 路径探针](../canonical-path-probe-20261203/REPORT.md)。旧产物保留，不由此恢复旧摘要。

## 已核实的构建输入

- Rust 源位置会进入数据段；Crossbeam 是直接实例。还存在合法的预构建标准库逻辑路径 `/rustc/<commit>/…`、`/rust/deps/…`，不等于安装目录泄露。过去的有限扫查不能证明没有别的产生点。
- [wasm-bindgen-shared 构建脚本](../../../../../tmp/e502-matching-source-rebuild/source/typst.ts-6b489ea8-corresponding-source/vendor/wasm-bindgen-shared-0.2.100/build.rs#L7-L34)读环境中的 `git rev-parse HEAD`；[收据](../../../../../tmp/e502-matching-source-rebuild/target/release/build/wasm-bindgen-shared-a30af870dc02e306/output)实际嵌入了 `WBG_VERSION=7082c6cbb`，另有正确的 `SCHEMA_FILE_HASH=6242250402756688161`。路径映射不会改写 Git 字符串。应阻断 Git 父树发现、保持 schema hash，不伪造同一版本后缀，也不改 vendor 源。
- `CARGO_MANIFEST_DIR` 和 `OUT_DIR` 保持真实路径以便文件读写与 `include!`；映射编译器记录的路径，而不是改环境中的真实文件名。Bindgen 后端可能写出供后处理读取的 `package_json` 绝对路径，在已查样本没见目标模式，不预设不会出现。内容扫描失败即停止，不以修改表面字符串冒充匹配。

## 两根目录构建

1. 两个物理目录长度不同、无符号链接祖先、无共享 target/Cargo cache；每根各有相同相对布局的源、vendor、target、HOME、TMPDIR 和 XDG。复核 task-55 包和嵌套基准包、固定工具、Cargo 锁及三份 typst.ts 补丁、单独 Typst XMP overlay。宿主 linker/cc、Git、wrapper 解释器需记录确切路径、版本或摘要。
2. 清空环境，`LANG=LC_ALL=C.UTF-8`、`TZ=UTC`、`CARGO_INCREMENTAL=0`、`CARGO_NET_OFFLINE=true`，明确单一 vendored Cargo config、在中性目录启动。拒绝额外 Cargo config、未知 flags/环境。Git ceiling 为两根的共同新父目录，禁用系统/全局 Git config；验证实际 vendor 脚本目录的 `git rev-parse HEAD` 返回非零且 stdout 空，构建收据无 `WBG_VERSION`，raw bindgen 元数据版本只为 `0.2.100`。
3. 两个不重叠的 compiler 映射：每根 → `/__e502_engine_v1`；固定物理 Rust sysroot → `/__e502_rust_1_88_0`。WASM 使用目标专用 rustflags；本机 build script/proc macro 用窄 wrapper。要求 `cargo -vv` 与真实 `rustc` 参数相符，目标类型检查、每对映射恰一次。无 target 的 host 构建、主动指定 probe target 的构建脚本与普通版本查询分开审核，不能把 wrapper 的失败当成功能探针正常阴性。
4. 保持固定 `--locked --offline --no-default-features --features web,misc` 及 bindgen、wasm-opt、debundle；两次都显式 `BINARYEN_CORES=4`。未经归一化比较 11 个阶段输出，扫描物理根、sysroot、项目、工具路径；校准已有阳性，检查合法虚拟路径正对照和 `package_json` 等元数据。首次差异、未经解释的泄露、调用类型或工具异常保留证据并停。日志和内部 dep-info 不入分发身份。

只有全部匹配才产生可复验的**新候选身份**。仍须复验 Typst 警告/错误路径和行列、嵌套导入、PDF 页段/XMP/时钟，再验证严格 CSP 与真实宿主、最终工件的对应源码；不据此关闭 OBL-15。
