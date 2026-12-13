# 回滚兼容性（ROLLBACK COMPATIBILITY）

> 0.1.13 回到 0.1.12 时，两版都能读取 v4 预设。降到更早版本前，先核对目标版本支持的数据格式，并保留升级前的原始备份。

## 1. 插件私有数据文件

`src/features/resources/plugin-private-json.ts` 管理 `/data/storage/petal/<plugin-name>/` 下的五个 JSON 文件。公式历史等其他数据另行存储。

| 文件 | 大小上限 | 格式 |
|---|---|---|
| `presets.json` | 1 MiB | 当前 `presetSchemaVersion = 4`，v4 新增 `processor` 字段 |
| `packages.json` | 64 MiB | 无统一的 schema 版本号 |
| `fonts.json` | 48 MiB | 无统一的 schema 版本号 |
| `settings.json` | 64 KiB | 无统一的 schema 版本号 |
| `snippet-preferences.json` | 8 KiB | 无统一的 schema 版本号 |

## 2. 预设能否读取取决于目标版本的读取器

`migratePresetPayload` 对 `version > presetSchemaVersion` 的处理是**拒绝猜测**：

```ts
if (typeof version === "number" && version > presetSchemaVersion) {
  return { ok: false, reason: `未知的更高版本 ${version}（当前支持到 ${presetSchemaVersion}），拒绝猜测` };
}
```

0.1.11、0.1.12 和 0.1.13 都支持 v4。只有当目标读取器支持的最高版本低于 4 时，v4 才会超出它支持的范围。即使版本号匹配，读取器仍会校验内容。

当前插件遇到无法识别的预设时，会提示用户并保留原文件。保存时会重读原文件，无法识别就停止写入。不要手改 `version`。无版本格式只接受单个 `preamble` 或 `globalPreamble` 字段，去掉版本号无法把 `layers` 转成这种格式。

### 公式历史的变化

0.1.13 在行内公式检查点中增加了同一块内其他公式的定位信息。旧记录仍可查看和复制。回滚到 0.1.12 后，旧版会按序号恢复行内公式。段落里增删或移动过公式时，请复制源码并核对目标，避免覆盖另一条公式。回滚前请关闭其他窗口，另存重要草稿。

## 3. 升级和回滚步骤

1. 升级前在「设置 → 预设 → 导出预设备份」另存文件，保留原件。确认升级结果前，尽量不要改预设。
2. 回滚前再单独备份当前设置和预设。安装目标版本后检查预设和依赖这些预设的公式。
3. 需要恢复时，优先使用升级前导出、目标版本能读取的原始备份。恢复会整体替换预设。如果目标版本无法读取当前文件或备份，请保留两者，回到能正常读取的插件版本。
4. 核对已安装的包、导入的字体、设置与片段偏好。它们能否沿用取决于目标版本的字段和校验规则。升级中断还可能留下部分更新的文件，插件没有跨文件事务。

## 4. 已验证的范围

[0.1.13 原版宿主演练](evidence/releases/0.1.13/host-upgrade-rollback.json)和[安装包演练](evidence/releases/0.1.13/package-upgrade-rollback.json)覆盖全新安装、从 0.1.12 升级到 0.1.13，以及回滚到 0.1.12。Linux x86_64 上的思源 3.8.12 浏览器桌面端在每一步都能渲染行内和块级公式，合成笔记、设置和预设的字节保持一致。这次演练未涵盖旧版写入新版公式历史的情况。

[0.1.13 导出菜单实测](evidence/releases/0.1.13/browser-menu-3.8.12-zh-CN.json)在同一版思源的中文浏览器桌面端完成。原生 HTML 菜单与未装插件时一致。测试文档通过浏览器打印得到 8 页 PDF，通过固定排版下载得到 5 页 PDF。固定排版提示部分布局属性无法保留、复杂表格按阅读顺序展开。

[0.1.12 升级与回滚演练](evidence/releases/0.1.12/host-upgrade-rollback.json)使用 Linux x86_64 上的思源 3.8.12 和 Chrome 无头浏览器桌面端。在隔离的合成工作空间中，0.1.11 升到 0.1.12 再回到 0.1.11 后，笔记、设置和预设的字节保持一致，依赖预设的公式正常渲染。该记录只覆盖这组版本和环境。

`tests/build/rollback-compatibility.test.mjs` 核对当前预设版本、未知高版本的拒绝分支和私有文件名。其他平台、版本组合和升级中断场景仍需分别验证。
