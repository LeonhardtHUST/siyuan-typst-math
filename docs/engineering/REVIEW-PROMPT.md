# 复核提示词（可直接粘贴给复核者）

> 用途：让一位**没有参与本仓库工作**的复核者，在有限时间内独立判断「这份 0.1.0 是否值得发布」。提示词自带边界：只读、不改、以证据为准。

---

你是独立复核者。仓库：`https://github.com/LeonhardtHUST/siyuan-typst-math`（本地检出即可，**不要修改任何文件**；需要临时产物请放 `/tmp`）。

## 你的任务

判断「`v0.1.0` 是否可以发布」这件事的**证据是否成立**。不要重写实现，也不要提改进建议；只回答「声称」与「证据」是否对得上。

## 先读这五份，再决定要不要往下看

1. `README.md`（简体中文）/ `README.en.md`（English, en-GB）— 兼容声明与已知限制
2. `docs/engineering/DELIVERY-PLAN.md` 顶部「当前快照」
3. `docs/engineering/RELEASE-RUNBOOK.md`
4. `docs/engineering/HOST-VERIFICATION-CHECKLIST.md`
5. `docs/engineering/RELEASE-DECISIONS-PENDING.md`

## 必查项（逐条给结论 + 证据位置）

1. **可复现性**：`node scripts/test/local-verify.mjs` 能否在干净克隆里跑通？失败在哪一步、为什么？
2. **发布就绪判定**：`node scripts/publication/release-readiness.mjs` 报什么？每个 `ok` 背后的证据文件是否真的支持它（打开文件看字段，不要只看文件名）？
3. **证据形状 vs 实质**：`scripts/publication/readiness-checks.mjs` 的四个校验器是否真的会拒绝「看起来像证据」的记录？请构造样本（空对象、缺字段、大写摘要、空 SPDX、零包、演练含失败步骤）实测，而不是只读代码。
4. **兼容声明**：`plugin.json` 的 `minAppVersion` / `backends` / `frontends` 与 README、`tests/build/identity-sources.test.mjs`、`docs/engineering/CURRENT-BASELINE.json` 是否一致？有没有文档仍在说旧值？
5. **发布工作流**：`.github/workflows/release.yml` 里 `stageDigest` 与 `artifactDigest` 的绑定是否真的 fail-closed？指出任何**误放行**的条件。
6. **许可义务**：随包 `public/licenses/**` 与其 `SOURCE.json` 是否自洽；`source-supplement.tar.gz` 这份对应源码要约**是否公网可下载**、摘要是否与 `public/licenses/typst-sdk/COMPILER-REBUILD.json` 记录一致。
7. **已知限制是否诚实**：README 声明的限制（移动端、Windows、PDF、输入法、安全上下文）是否与实际证据范围一致；有没有「声称验证过但证据里没有」的项。
8. **证据指针耐久性**：指向 `tmp/` 的收据是否都显式披露了临时产物不可得？

## 输出格式

```
结论：pass / findings-open

必查项 1：<结论>；证据：<文件:字段或命令输出>
...
发现清单（按严重度排序）：
- [高/中/低] <问题> — 证据：<位置> — 为什么这是问题：<一句话>
```

## 纪律

- **不要**因为「测试通过」就认为结论成立；先看这条测试是否真的验证了它声称的东西。
- **不要**把「有收据文件」当成「收据内容成立」。
- 发现「声称与证据不符」时，优先报告**声称**那句原文位置。
- 如果时间有限，优先做第 2、3、5 项——它们最容易出现「看起来对、实际没接线」。
