# HelixFlow 0.2.0 ｜ DeepSeek Harness 科研工作流画板

## DSH 桌面侧栏

打开会话，点击左下方双螺旋图标，或在右侧新标签页选择 HelixFlow。所有会话共用一张已保存画板。切换标签可保留编辑，关闭标签前请先保存或导出草稿。

1. 点底部 **＋** 搜索工具或数据。选中上游节点后，如果新节点只有一个输入且上游只有一个匹配的输出，画板会自动连线。也可从右端口拖到目标左端口。
2. 选中后点铅笔或双击节点，在设置中修改标题、参数和输入。圆圈减号移除节点并断开关联输入，撤销可恢复。放大镜调整缩放，四角图标显示全图。
3. 点 **对话修改**，写下需求，填入当前对话后核对并发送。收到提案后，点 **审核提案** 展开节点对照，选择应用或放弃。模型读取已保存的版本。未保存的编辑不会被提案覆盖。
4. 右侧编辑器通过 DSH 的所有者认证读写画板。计算仍在下方介绍的独立页面预检并确认。桌面插件已启动时不要再启动第二个服务。下文独立版安装与测试记录基于 0.1.0。

开发时修改 ui 目录或通信模块后执行 `node build.mjs`，再重新加载插件。发行目录已包含生成的客户端。

单用户预览版 · Ubuntu / Linux · 2026-12-20

通过画板、Harness 对话或 DeepSeek API 构建文件驱动的多软件 DAG。使用已有的 Python、命令行程序或管理员登记的包装脚本。可在插件所在主机运行，也可通过 OpenSSH 投递到另一台 Linux 主机。源码和画板资源都在本包内，安装不需要 npm run build。不是 DeepSeek 官方插件，未内置科研工具、模型权重或数据库。

**先看这三项**

- 只想试画板，按第 1 节。安装 Node 和 Python 后，默认示例不需要联网、密钥或 DeepSeek Harness。
- 要让 DeepSeek Harness 参与构建，按第 2 节。浏览器开两个标签页，分别显示 Harness 和工作流画板。不要同时用独立模式启动同一工作区。
- 要调用已有软件，按第 5–7 节。最容易的方式是在已有软件的 Ubuntu 上运行插件，Windows 只转发端口。

## 1　第一次打开画板

假设 ZIP 已上传至服务器的 ~/Downloads。以下命令均在远程 Ubuntu 执行，Windows 命令单独标出。建议使用独立的非 root 账户和新目录。

```bash
mkdir -p ~/apps
cd ~/apps
unzip ~/Downloads/HelixFlow_DeepSeek_Harness_v0.1.0.zip
cd HelixFlow
node --version
python3 --version
command -v sort
node admin.mjs check
node --test tests/workflow.test.mjs
bash start.sh
```

独立版要求 Node.js 22+、Python 3.10+，默认示例调用 GNU sort。首次试用推荐直接用已验证的 Node 24.24.0。看到终端打印的私人链接后保持服务运行。不要把带 # 访问码的 URL 转发给他人。在 Windows PowerShell 执行以下命令，SERVER 换成主机地址或 SSH 别名。

```powershell
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18766:127.0.0.1:18766 liangyp@SERVER
```

复制 Ubuntu 终端输出的完整 http://127.0.0.1:18766/#… 到 Windows 浏览器，按回车。页面会清除地址栏的访问码并在本标签页保留会话。服务重启后使用新链接。不要公开监听 0.0.0.0。建议在 tmux 中保持进程，关闭页面不影响仍在运行的后端。

**第一次成功的标准**　默认模板 → 点击右上「预检并运行」→ 看到 sort 路径、两组内置示例、目标目录、并行数及参数 →「确认运行 8 个节点」→ 右侧历史显示「完成」→ 点击该记录 → 找到汇总报告的「取回」。预期 n=5，Pearson r=0.95692，左右各一个样本未配对。数据为人工生成的两列特征，不能用来做真实生物学结论。

## 2　在 DeepSeek Harness 中注册

### 2.1 新建独立的插件宿主环境

先用 Ctrl+C 停止独立画板，确认无运行任务。当前适配并验证的是 npm 发布的 @deepseek-ai/dsh 0.3.0-rc.4。该版本的 Node 范围是 ^24.22.3 或 >=26.13.1。普通 Node 22 可用来体验独立画板，但不足以运行该宿主版本。安装需连接 npm，可能下载数百 MB 依赖。

```bash
cd ~/apps/HelixFlow
npm install --no-save --no-audit --no-fund @deepseek-ai/dsh@0.3.0-rc.4 @deepseek-ai/dsh-tools@0.3.0-rc.4
TEST_DSH=1 node --test tests/plugin.test.mjs
bash start-harness.sh
```

脚本先检查配置，再生成含本机插件绝对路径的 cordis.yml，使用 dsh web --patch 加载。不修改用户的全局 Harness 配置。移动目录后重新运行脚本。已用源码安装 Harness 的用户，可将解压目录放在能解析同版本 @deepseek-ai/dsh-tools 的工作区，在插件目录执行 node patch.mjs，再在宿主仓库执行 pnpm dsh web --patch /实际绝对路径/cordis.yml --no-open。后一种布局未实测。

终端应出现 registered helix_canvas / helix_propose / helix_status、私人画板链接和 Harness Web 链接。若使用默认端口，在 Windows 先停掉上一个仅转发 18766 的隧道，再执行双端口转发。

```powershell
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:3080:127.0.0.1:3080 -L 127.0.0.1:18766:127.0.0.1:18766 liangyp@SERVER
```

分别打开终端打印的两个完整链接。3080 对应 Harness，18766 对应 HelixFlow。浏览器工作台是插件启动的独立页面，没有修改 Harness 核心前端。请通过 Harness 自身配置模型。先在画板点保存，再在 Harness 对话使用下面的要求。

> 请调用 helix_canvas 获取当前保存的流程、工具列表和 rev。将两路 scale 的 method 改为 rank，并把 merge 的 minPairs 设置为 5。保持节点 ID 和其余输入输出不变。解释这会在配对前对各自原始样本排序，与只在共有样本内计算 Spearman 相关的差别。以返回的 rev 为 revision，通过 helix_propose 提交带 reason 和 graph 的完整 JSON 字符串。只提交提案，不调用终端运行程序。

### 2.2 三个插件工具

|工具|模型可见内容|允许的操作|
|---|---|---|
|helix_canvas|已保存的画板、端口、参数范围、数据标签、rev|读取构建上下文|
|helix_propose|revision、proposal 字符串|校验整图并暂存一个提案|
|helix_status|最近运行 ID 和各节点状态|查看是否成功、失败或受阻|

工具自身不提供执行入口。回到画板的助手栏核对变更，点「核对前后定义」，再决定「应用提案并保存」或「放弃提案」。只有画板另行确认计算计划才会启动这套执行器。Harness 的其他终端/文件工具仍受宿主自身权限控制，请单独管理权限，勿让不可信代理改写已登记程序和服务配置。此机制不能防御拥有同账户任意代码执行权限的进程。

### 2.3 画板内直接对话

希望不用切换标签页，可在启动前设置专用环境变量。默认使用 DeepSeek Chat Completions 的 JSON 输出，模型名以账户实际支持为准。密钥与已有 oxo-flow、Harness 的凭据相互独立。没有读取它们的密钥库。

```bash
read -rsp 'DeepSeek API Key: ' HELIX_API_KEY
echo
export HELIX_API_KEY
export HELIX_MODEL=deepseek-flash
bash start.sh
```

在插件模式也可用同一设置再运行 bash start-harness.sh。建议使用独立低额度密钥。不要把密钥放入参数、命令模板或工作流文件。结束后执行 unset HELIX_API_KEY。开启直连后「复制请求」会变为「生成提案」。直连会将用户输入、节点定义、参数、流程名称、工具与数据标签发送到 api.deepseek.com，可能计费。文件内容和主机配置没有被自动加入请求，但不要在名称或描述中填敏感数据。

未配置直连时，插件模式点击「复制请求」将需求粘贴到 Harness 对话；独立模式将生成含目录的提示词供其他模型使用。拿到纯 JSON 后点「粘贴 JSON 提案」。可直接使用包内 example-proposal.json 测试离线审核。每次仅保留一个待审提案。若保存后版本变动，旧提案需放弃并重新生成。

## 3　画板操作和计算含义

|操作|结果|
|---|---|
|点击模板或新建空白画板|加载草稿。更换前建议先保存，误操作可撤销|
|添加节点|从已登记工具或数据选择，可按类别、名称检索|
|连线|从右侧输出拖至左侧输入，也可先后点击，或在节点设置中选择上游 ID.port|
|断开或换线|点击线或目标节点，将对应输入改为未连接或换成另一个输出|
|编辑节点|点击节点修改标题、参数和输入。橙色圆点表示还缺输入|
|移动、缩放与布局|拖动节点或空白处，滚轮缩放，自动布局按依赖层排列。图形位置不改变依赖|
|保存与恢复|Ctrl+S 保存，Ctrl+Z 撤销。左侧历史保留 30 个已保存的旧版本，载入以后重新保存才生效|
|导入与导出|顶部更多菜单导出 JSON。可跨机器复制流程定义，目标机器需要相同的工具和数据 ID|
|运行与取回|预检后确认。最近 15 条可见，状态库保留 50 条。服务器结果目录不会自动清除|

**运行规则**　每个节点的 inputs 把目标端口指向一个上游输出。一个输出可分给多条支路，汇合节点等所有前置成功才运行。禁止环路、重复 ID、非法参数和错误端口类型。草稿允许缺输入，预检和模型提案要求完整。一个工作区同时接受一个计算任务，作业内独立节点可并行。失败的下游标记为 blocked，独立分支可以继续。每次运行使用新目录，不复用上次输出。

默认模板的实际数据流：

```text
rna.file  → norm1.table ─┐                 ┌ corr.summary ───┐
                         ├ match.pairs ────┤                 ├ out.report
prot.file → norm2.table ─┘                 └ order.pairs ────┤
                           match.qc ─────────────────────────┘
```

要复现失败，将 match 的 minPairs 改为 50。真实交集只有 5 条，match 会报出原因，统计、排序和报告不会使用过期数据。恢复成 4 后重新运行。

## 4　五个模板与科学边界

1. **双组学关联分析**。输入两份单特征 TSV，第一行为 sample_id、value，用 Tab 分隔。要求 ID 唯一、数值有限。分支支持原值、总体标准差 Z-score、平均秩。样本 ID 取交集，再算 Pearson。秩转换在合并前发生，缺失不一致时不能直接称为配对样本上的 Spearman。此模板没有多重检验、批次校正或因果推断。
2. **蛋白设计候选复核**。输入 FASTA 和外部已有评分，按长度、标准氨基酸、ID 与分数筛选。样例阈值 80 仅为示例。v1 入选，v2 低于阈值，v3 含 X 未通过质控。它不直接生成蛋白，不代表已验证活性。可以另插 SeqKit 去重节点，需登记实际可执行程序。
3. **计算化学分子规范化**。用 Open Babel 将两条 SMILES 转为 canonical SMILES 并计算校验值。真实项目需逐个复核分子数、手性、电荷和组分。非空输出不保证每条都成功。
4. **结构生信 Foldseek**。需要已有 Foldseek、参考和候选 CIF。输出为无表头 query,target,evalue,bits,qcov,tcov，允许零命中。用于两文件试跑，未自动部署大型结构库。审计节点只统计文件，不能把结构同源当成功能验证。
5. **Gemmi 口袋距离**。需要安装 Gemmi 并登记 adapters/helix-pocket。测试件为合成的 3 个 Cα 和一个配体原子，坐标距分别 3、5、7 Å。切换 4/6/8 Å 应得到 1/2/3 个残基。它不等同于 3W5N 真结构。仅处理第一模型、已指定的一个配体实例、文件原始坐标及可识别的氨基酸，遇替代构象停止。没有对称扩展、催化功能推断或氢键判断。

## 5　接入已有 Ubuntu 软件

### 方案 A　插件直接安装在计算服务器

这里的 local 指启动 Node 服务的 Ubuntu 主机，浏览器仍然在 Windows。优先选择这种布局。下列命令在 HelixFlow 目录执行，路径替换为本机实际绝对路径。可以只配置需要的工具。

```bash
node admin.mjs exec local foldseek /mnt/software/foldseek/bin/foldseek
node admin.mjs bind local reference /mnt/workspace/inputs/reference.cif
node admin.mjs bind local candidate /mnt/workspace/inputs/candidate.cif
node admin.mjs exec local obabel /实际环境/bin/obabel
node admin.mjs exec local seqkit /实际环境/bin/seqkit
node admin.mjs check
```

每次修改会备份配置。全部登记好后重启服务，保持相同的 HELIX_HOME。预检查看展开的实际路径，工具必须能以服务账户运行。不要用 sudo 启动画板。

### 方案 B　从一台 Linux 工作站投递到另一台 Ubuntu

在运行插件的主机配置 ~/.ssh/config 中的 lab-ubuntu。示例如下。

```text
Host lab-ubuntu
  HostName SERVER
  User liangyp
  Port 22
  IdentityFile ~/.ssh/id_ed25519
  IdentitiesOnly yes
```

先手动连接并通过可信渠道核对主机指纹。需要密钥或 ssh-agent 允许 BatchMode。不要把私钥、密码写进工作流。随后在插件端执行：

```bash
ssh -o BatchMode=yes -o StrictHostKeyChecking=yes lab-ubuntu 'python3 --version && command -v sort'
node admin.mjs ssh ubuntu lab-ubuntu /mnt/workspace/helixflow-runs
node admin.mjs exec ubuntu foldseek /mnt/software/foldseek/bin/foldseek
node admin.mjs bind ubuntu reference /mnt/workspace/inputs/reference.cif
node admin.mjs bind ubuntu candidate /mnt/workspace/inputs/candidate.cif
node admin.mjs check
```

重启后在顶部切换到 ubuntu。示例 config.ssh.example.json 仅供参照，避免覆盖自己的配置。插件通过 SSH 标准输入传递执行计划，远端使用 python3 -I 启动工作进程。无需在远端另开 Web 端口。脚本、已安装的工具、外部数据及大库须提前放在计算主机。不会自动同步路径或上传真实文件。SSH 连接需保持，长任务建议直接在计算端用方案 A 和 tmux。连接中断后先查服务器进程与结果目录，不要立即重复提交。

### 方案 C　接入已有的 Gemmi 环境

在运算主机准备一个普通可执行包装器。按实际路径替换，尤其是已有 Python 环境和脚本位置。若计算端不同，先复制 ZIP 内的 adapters/helix-pocket 到该端。

```bash
mkdir -p ~/bin
cat > ~/bin/hf-pocket <<'SH'
#!/bin/sh
exec /实际环境/bin/python /实际插件目录/adapters/helix-pocket "$@"
SH
chmod 750 ~/bin/hf-pocket
~/bin/hf-pocket --help
node admin.mjs exec local pocket "$HOME/bin/hf-pocket"
```

方案 B 中的最后一条请在插件主机运行，并改为 node admin.mjs exec ubuntu pocket /home/liangyp/bin/hf-pocket。先跑合成测试件，再登记新 CIF，例如 node admin.mjs bind local myCif /mnt/workspace/inputs/3W5N.cif cif 参考复合物。在 registry.json 的 pocket.params.ligand.choices 追加人工核对的 链:组分:编号，保留合成值以兼容旧模板。重启后从节点库加入 myCif，替换 complex.file 的连接，再选择真实配体。不要把 A:LIG:101 用作真实配体编号。3W5N 需要区分催化域与非催化糖结合域，建议先在结构查看器中确认。

## 6　如何注册新工具

**插件允许扩展到有稳定命令行接口的软件。** 可将已有 Python、R、Conda、Apptainer、GROMACS 或 oxo-flow 流程包装为固定命令。优先单独在计算端试运行。请勿把任意 Shell、模型输出的命令或用户输入文本登记成可执行程序。

以下演示把任意文件转换为换行符统计。将这个对象增加到 registry.json 的 tools 内，与其他工具同级。JSON 中注意逗号。对应程序 wc 来自 GNU coreutils。

```json
"linecount": {
  "title": "统计换行数",
  "cat": "通用",
  "desc": "通过 wc 统计换行符",
  "inputs": {"file":"*"},
  "outputs": {"result":"text"},
  "argv": ["wc","-l","{in.file}"],
  "stdout": "result"
}
```

运行 node admin.mjs check，重启，连接任意文本输出到 linecount.file。stdout 会重定向到 result。二进制文件里的换行符统计没有记录数含义。需要多个文件时分别命名端口，程序用独立参数逐个接收。

|字段|使用约定|
|---|---|
|工具 ID、端口名、数据 ID|使用 ASCII 字母开头、数字和下划线，建议 40 字符以内|
|inputs / outputs|按短类型标记对应。table 为指定列的 TSV，pairs 为无表头三列，其余自定义类型须在上下游完全相同。* 输入接受任意文件|
|argv|固定的可执行程序和参数数组，支持 {in.端口}、{out.端口}、{param.参数}。外部节点通过 subprocess 启动，无 shell 管道展开|
|params|枚举用 choices 字符串数组和 default。数字用 min、max、default，默认整数，浮点数加 decimal=true|
|allowEmpty|允许空文件的输出端口数组。默认要求所有输出存在且非空|
|stdout|把标准输出写到指定输出端口。否则标准输出和错误写入该节点 tool.log|
|profiles.*.executables|同一个工具 ID 在不同计算端指向不同绝对路径|
|profiles.*.files|同一数据 ID 在不同计算端指向不同绝对路径；内置测试数据有样例回退，正式数据务必使用新 ID|

新增真实数据入口示例：

```bash
node admin.mjs bind local batchA /mnt/workspace/inputs/batchA.fasta fasta 第一批设计序列
node admin.mjs bind local batchScore /mnt/workspace/inputs/scores.tsv table 第一批评分
```

将两个新输入节点接到原来 qc 和 review 的输入，删除未用的示例节点。所有画板上的节点都会执行，包括未连入最终结果的独立分支。需要多个输出的程序，应使用受信任的包装脚本为每个输出指定路径。目录型软件可用清单作为输出并在脚本里验证目录内容。请不要把本机特有的绝对路径直接写在模型提示词中。

### 如何接入已有 oxo-flow 流程

先将一个已验证、固定版本的 .oxoflow 与脚本放在计算端。用包装器在当前节点独立目录准备所需相对路径、输入文件与脚本，将指定的输入复制到约定位置，调用绝对路径的 oxo-flow validate、dry-run 和 run，仅在成功后复制约定结果到 {out.result}。分别测试包装器和子工作流后再登记。当前未实现 .oxoflow 与画板 JSON 的双向转换。不要在两层同时无限放大并行数。

## 7　故障、权限及限制

- 运行目录默认 ~/helixflow-runs/run_时间戳_短ID/。内含各节点子目录、工具日志以及正常收尾时的 manifest.json。数据源节点对登记的文件使用符号链接，只有可信、不会改写输入的程序才可注册。建议给输入设置只读权限。结果记录包含绝对路径、摘要和部分错误文本，不要公开。
- 取回仅支持非输入节点、单文件 ≤5 MiB，在相同执行配置下读取并比对 SHA-256。大型结果用受控的 scp 或 rsync。变更主机别名前先转存旧结果。浏览器导出的图不含数据正文、程序及模型权重。
- HELIX_HOME 默认 ~/.helixflow，保存图、历史、提案与运行记录。不支持多个独立服务同时写同一目录。端口冲突可在启动前 export HELIX_PORT=18767，SSH 隧道两端使用相同新端口。访问码默认每次启动随机生成，保护好启动日志。
- 单用户、单工作区，使用该账户的普通权限。没有容器沙箱、团队 RBAC 或独立资源配额。使用可信目录、已审核程序和最小权限账户。启动前审查插件源码和 npm 依赖。避免将来历不明的 registry、配置或包装脚本接入运行环境。
- 并行上限是独立节点数。timeout 对单个外部进程生效，内置步骤、SSH 连接全程及全部节点总时长没有该限制。GPU 绑定、临时盘限制、作业队列、超长任务接管和自动恢复需外部管理。没有画板强制停止功能，失败后修订并新建一次运行。重启中断的记录显示待查。
- 预检验证图结构、文件可读性、外部程序路径和工作目录等基本条件。不能替代软件许可、版本、Python 依赖、数据格式、磁盘容量预算及科研结果验收。环境变量仅保留部分常用项，Conda 环境建议用绝对路径包装器。大规模数据宜使用分片和流式工具，内置示例会把表读入内存。
- 首版最多 80 节点，按文件端口连接，支持分支并行和汇合。没有任意条件循环、动态子图、Slurm 原生调度、无限格式自动转换和自动装包。任务不满足接口时先编写适配器。
- 如果看到 SPA not built，请核对访问端口。本包画板在 18766，独立于 oxo-flow 的 18080，HTML/CSS/JS 已随包提供。

## 8　更多可复制的对话提示词

**规划**

> 先读取 helix_canvas。请将我的需求拆成一个数据流表，逐节点列明已登记工具 ID、输入引用、输出类型、参数和验收方式。缺少工具时单列管理员需要补充的接口，不生成虚假节点。先不要提交。

**优化**

> 保持原数据入口和最终输出不变，分析哪些节点可以并行，哪些参数将改变科学含义。只修改可以解释的部分，保留已有节点 ID。使用最新 rev 提交 helix_propose，reason 给出风险与回退方式。不要改动主机、数据库路径或工具登记表。

**排错**

> 先调用 helix_status。若出现 failed 和 blocked，请找出第一个失败节点和受影响的下游，列出需要我提供的脱敏日志。区分缺数据、软件路径、参数错误和科学条件不满足。未经我确认禁止降低阈值或重新提交计算。

**科研工具适配**

> 我提供某个程序经验证的 --help、一个成功命令、期望文件和样例表头。为 HelixFlow 提出一个 registry.tools 条目，以及需要时的包装脚本草稿。固定程序入口，输入输出通过独立命令行参数传入，数值给范围，类别给枚举。不要使用 shell=True。生成缺输入、非零退出和空输出测试。只提供草稿，由管理员审核后安装。

## 9　验证与参考

开发时使用 Node 24.24.0、Python 3.12 和本地回环 SSH 测试，详见 TESTS.md。该版本按公开接口实现，宿主版本变化后需要重新验证。

- [DeepSeek Harness 官方仓库](https://github.com/deepseek-ai/deepseek-harness) · [Cordis 插件](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/index.md) · [工具定义](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/tool.md)
- [DeepSeek JSON 输出](https://api-docs.deepseek.com/guides/json_mode/) · [n8n AI Workflow Builder](https://docs.n8n.io/build/ways-of-building-workflows/ai-workflow-builder/) · [Lévin Harness](https://levinthal.design/) · [oxo-flow 画板](https://traitome.github.io/oxo-flow/latest/how-to/web-editor/)
- [Foldseek](https://github.com/steineggerlab/foldseek) · [Gemmi](https://gemmi.readthedocs.io/en/latest/mol.html) · [3W5N](https://www.rcsb.org/structure/3W5N) · [Open Babel](https://openbabel.org/docs/Command-line_tools/babel.html) · [SeqKit](https://bioinf.shenwei.me/seqkit/usage/)
