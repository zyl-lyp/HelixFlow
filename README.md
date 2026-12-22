# HelixFlow 0.4.1

DeepSeek Harness 的科研工作流画板 · A scientific workflow canvas for DeepSeek Harness.

- [详细中文说明 / Chinese guide](README.zh-CN.md)
- [English guide](README.en.md)
- [验证记录与明确边界 / Verification and boundaries](TESTS.md)

本版把右侧工作台整理为五个明确区域：顶部工具栏、左侧科研节点库、中央工作流画板、右侧配置与 AI 助手、底部运行面板。0.4.1 新增**移动整个工作流**工具：点击画布底部工具栏的四向箭头，或在画布聚焦时按住空格、使用鼠标中键，然后拖动任意非按钮区域，即可平移整张工作流；`Esc`/松开空格退出。平移只改变视口，不改节点坐标、不产生未保存修改；「适应窗口」可复位。继续在同一已保存 DAG 上统一自然语言提案、可视化编辑、预检确认、运行监控及可追溯模板复用；内置的「复合物结构证据」等七类模板保留。未内置通用 Agent/MCP/数据库/LLM 节点或实际 RFdiffusion 执行；不附带科研软件、数据、模型与密钥。安装目录名 `HelixFlow-0.1.0` 是兼容既有路径，包版本为 `0.4.1`。

Version 0.4.1 keeps the five-region workbench and adds a **Move entire workflow** tool. Click the four-way arrow in the canvas toolbar, or hold Space on a focused canvas / use the middle mouse button, then drag any non-button area to pan the whole graph. Esc or releasing Space exits; the view-only pan never edits node coordinates or the saved DAG, and Fit resets it. One shared saved DAG backs proposals, canvas edits, confirmed execution, monitoring and reusable templates. General agent/SQL/LLM nodes and actual RFdiffusion execution are not included. No software, datasets, models or credentials are bundled.
