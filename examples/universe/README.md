# Typst Universe 离线示例

- [几何：CeTZ](geometry.typ) 绘制三角形和内点。
- [流程：Fletcher](flow.typ) 绘制 Collect → Review → Publish。
- [科学曲线：Lilaq](curve.typ) 读取同目录的 [measurements.csv](measurements.csv)。交换 CSV 中间两个读数，曲线应随数据改变；恢复文件后应恢复原图。

在能联网的环境预先下载 [锁定清单](packages.lock.json)中的原版归档。每个地址为 `registry` 加上 `<name>-<version>.tar.gz`。校验长度和 SHA-256；不要重新压缩、替换归档或忽略摘要。按清单自上而下、选择同一作用域安装：`oxifmt` → `cetz` → `fletcher`，`tiptoe` 与 `zero` 先于 `lilaq`。只需运行其中一个示例时，可只安装它和所需依赖。归档由各自项目发布，不随插件分发。

插件安装后需重载。几何和流程可作为独立 `typst` 代码块预览。曲线需要附件解析：将 CSV 放在公式文档的存储目录，或在公式中使用该文件的工作区相对路径；将 [curve.typ](curve.typ) 内容放进块公式的 `\traw{…}` 内。当前代码块预览不注入项目附件，不能把仅在独立 Worker 递交 CSV 的测试当成原生代码块附件成功。

维护者可在仅回环网络环境运行 [离线门禁](../../scripts/test/universe-examples-gate.mjs)，参数依次为冻结构建目录、已下载的锁定归档目录和一个未创建的 `tmp/e307-*` 输出目录。门禁用生产安装器接纳归档，运行真实 Worker runtime，产出各示例的 SVG，并验证 CSV 等长更新与恢复、缺包后同一编译器仍可渲染普通公式。
