# E5-01 — 原版 SiYuan 3.8.12 附件条件写入只读查证

**结果：已查的公开操作中未找到符合首版原地覆盖工程契约的接口。** 这不是运行二进制的结果，也不推及其他版本或所有依赖内部；E5-01 未签收。

源为官方 [`v3.8.12` 固定提交](https://github.com/siyuan-note/siyuan/tree/c901a60323f3ad22867145f16ace0cface627b5a) `c901a60323f3ad22867145f16ace0cface627b5a`、树 `d8026ba716d504bcca556a108fbe7d8985080974`，经 HTTPS 单标签获取并通过 Git 对象完整性检查。接收 pack SHA-256 `0057ee57be97128eb1f87b1aa75f4e3d718bb11fa33f38eafe59652b0de6486c`；标签无单独签名对象，提交签名因缺公钥未验证。该摘要不绑定发布二进制。

| 真实上游入口 | 已核对边界 |
|---|---|
| [原生上传](https://github.com/siyuan-note/siyuan/blob/c901a60323f3ad22867145f16ace0cface627b5a/kernel/model/upload.go#L465-L521) | 可按内容复用或生成新路径，不提供对既有附件身份的版本条件替换。 |
| [通用文件写入](https://github.com/siyuan-note/siyuan/blob/c901a60323f3ad22867145f16ace0cface627b5a/kernel/api/file.go#L755-L797) | 按路径写字节，再设置传入的 `modTime`；它不是提交前比较的版本令牌。 |
| [工作区 WebDAV](https://github.com/siyuan-note/siyuan/blob/c901a60323f3ad22867145f16ace0cface627b5a/kernel/server/serve_dav.go#L139-L190) | 参与 WebDAV 写入的请求有服务器端条件检查，但 ETag 由修改时间和大小派生；未证明它与其他原生、通用及同步写入共享附件事务边界，也无附件范围的持久操作回执和条件恢复。 |

需具备：[附件事务契约](../../TYPST_ATTACHMENT_TRANSACTION_CONTRACT.md)要求读取同一已授权身份的字节与版本、提交时原子比较版本并正确协调写入参与者，以及丢失回执后的可核验结果和按已提交版本精确恢复。未找到适用操作，因此没有运行 stock 覆盖试验，也不以普通上传、PUT、WebDAV 或历史恢复替代。浏览器下载工作副本继续独立可用，覆盖保持禁用；变更宿主或部署不在本次查证授权内。
