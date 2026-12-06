# M1 模板与宿主适配回归证据

本批次抽取源模板，并在固定回环 mock 中分别执行 stock（DOM 观察器）和 registry（显式注册回调）两条适配路径。真实 SiYuan、完整生命周期、两层缓存与共享调度不属于本次验证范围。

- 机器证据：[adapter-regression.json](adapter-regression.json)，由当前构建、测试日志和本批新建浏览器结果采集，已获 task-24 独立 PASS。该结论只接受本子批次，E1-01 仍未签收。
- 抽取前的 24 组模板基线：`tests/fixtures/prepared-source-baseline.json`，源指纹绑定 E0-04 候选输入。
- 保留首轮沙箱失败与 API 不匹配失败，不以新结果覆盖旧失败。没有调用夹具的 `unload()`。

registry 夹具以 1600ms 时间门槛避开启动兜底扫描，并在 `canRender` 前后检查零资产请求。这不是“兜底扫描已完成”的独立观测信号，更不证明真实宿主两条路径互斥；本证据只证明注册回调确实被调用，结果正确。
