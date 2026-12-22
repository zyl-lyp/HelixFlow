# v0.1.0 测试记录

- 实际用 @deepseek-ai/dsh 0.3.0-rc.4 的 web --patch 加载 plugin.mjs，打印三个注册工具和两个服务地址。另用真实 defineTool 与模拟上下文直接测试三个工具执行、模型提案暂存且不会替代已保存图。
- 无头 Chromium 测试了画板选择参数、断开重连、添加节点、拖线、JSON 提交和接受、运行预检、启动、取回 FASTA 并核实包含 v1。画板预览.png 为测试时截图。
- 本机和回环 OpenSSH 使用临时测试密钥，双组学 8 节点执行完成，5 对，r=0.95692。蛋白模板完成。故意要求 50 对产生 match 失败并阻断下游。验证拒绝缺少确认凭据、旧版本提案、重复提交、循环、端口错配、未知工具和未知参数。服务器主机与 SSH 进程在同一隔离环境，未用真实远程 GPU。
- 使用 Open Babel wheel 3.1.1.23 完成两条 SMILES 转换，Gemmi 0.7.5 合成测试返回距离 3/5/7 Å。Foldseek 与 SeqKit 仅检查了定义，没有在此环境运行。没有使用付费密钥，AI 请求以模拟提案和工具调用验收，真实模型的输出质量、费用和连通性未测。
- 可重复执行 node --test tests/workflow.test.mjs。已安装宿主后另执行 TEST_DSH=1 node --test tests/plugin.test.mjs。外部适配器测试需要 PATH 中有 obabel 和 helix-pocket，且后者对应环境可导入 gemmi，然后执行 TEST_ADAPTERS=1 node --test tests/adapters.test.mjs。测试中的 TEST_SSH 只用于同机回环且要求共享临时目录，不要将其用作跨主机验收。真实远程请在网页上按 README 的预检和取回流程检查。
