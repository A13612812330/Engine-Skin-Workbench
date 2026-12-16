---
name: engine-skin-workbench
description: 搭建、迁移或打开 Engine Skin Workbench HTML 多引擎换皮工作台，连接本地 Codex，处理游戏资源导入、图片替换、全局美术生成和主画布局部精修。适用于需要可部署单页工作台及按来源导出资源的任务。
---

# Engine Skin Workbench

使用随包模板生成可运行的 HTML 工作台。Node.js 22+ 即可搭建页面、编辑器和内置示例，无需 npm install。本地模型连接使用 Codex CLI app-server；Python 解析器按需配置。

## 搭建与打开

用户指定目录优先；已有工作台沿用原目录与端口。新项目在 Windows 存在 D:/Codex/projects 时可放其下 engine-skin-workbench-project，否则使用用户主目录下的同名目录。输出放在技能目录之外。

```text
node "<技能目录>/scripts/workstation.cjs" setup --project-dir "<项目目录>" --open no
```

setup 生成 HTML、本机 API、四个项目技能及九个插件，并返回实际地址和诊断。默认从 4307 起查找可用端口，使用返回的 URL。`--open yes` 打开浏览器；仅生成将 setup 改为 build。后续在生成目录执行 `node workstation.cjs open --open no` 或双击「启动工作台.cmd」。不同文件会保留并停止，用 `--out-dir` 建独立副本。

安装本技能可运行 Windows「安装并搭建.cmd」，或 `node scripts/install.cjs "<项目目录>" --no-browser`。安装到 CODEX_HOME/skills/engine-skin-workbench；默认 CODEX_HOME 为用户主目录下 .codex。勿覆盖已有不同版本。

## 能力与依赖

- Node 页面无需外部 MCP 或 Python。生成目录执行 `node workstation.cjs doctor`，分别核实九个插件和 Codex，不提交生图。
- 页面「检测连接」使用本机已有账号或模型提供方配置。非默认 Codex 入口设 ENGINE_SKIN_CODEX 为可执行文件或入口 JS；兼容 ART_WORKFLOW_CODEX。模型、登录与额度属于使用者环境，不随技能分发。
- Python 3.10+ 负责目录、ZIP、APK/AAB、H5 静态采集、Unity Texture2D、ASAR、PCK 及 EXE 静态资源。生成目录运行 `node setup-deps.cjs --project-dir .`，在 .runtime/python 安装随包 requirements。已有环境设 ENGINE_SKIN_PYTHON，兼容 MINI_GAME_PYTHON。安装后重启服务。
- 引擎支持与导出边界见 [资源适配](references/adapters.md)，连接配置见 [运行手册](references/runbook.md)。识别引擎名称不代表完整恢复源工程。

## 项目内操作

页面顶部「使用说明」提供完整操作步骤。「项目管理」支持搜索、打开、改名、移入回收站、恢复与彻底删除。删除最后一个项目会新建空白项目；运行中的生成、分析或开发任务需先停止。恢复后批量队列保持暂停。彻底删除需输入完整项目名称，仅清理该项目的浏览器数据与资源缓存；原始游戏目录、本机解析记录和任务副本保留。重要修改请先导出。

按任务读取生成目录 .agents/skills 中对应技能，模板也随包提供：

- [workstation-import](assets/skills/workstation-import.md)：导入、预览、来源映射和副本导出。
- [workstation-art](assets/skills/workstation-art.md)：参考图、全局生成、批量应用和精修。
- [workstation-layers](assets/skills/workstation-layers.md)：图层、属性、状态、保存和撤销。
- [workstation-task](assets/skills/workstation-task.md)：三类换皮/复刻任务、本机逆向技能连接、来源副本、只读分析和独立开发。

页面顶部选择简单换皮、微调换皮或复刻，再打开「任务与逆向技能」。实际检测 Codex 的 skills/list 和 MCP 工具；准备任务生成来源快照、映射与未验证的验收清单，随后可按按钮运行只读逆向分析和副本开发。简单换皮保持尺寸与玩法；微调允许独立图改尺寸并登记布局、碰撞、动画待适配项；复刻按证据和数值映射建立新工程。浏览器尚未导出的修改不自动合入目录来源。运行任务使用文字模型额度，不自动提交生图；具体边界见[三类任务流程](references/task-workflows.md)。

精修直接在主画布矩形或套索圈选，图层与属性保持显示，返回生图模式移除覆盖层。布局精修使用完整主画布原尺寸坐标。全局生成默认保留修改、同图去重，分批提交并支持暂停、刷新恢复和批量撤销。

含元素映射的页面支持「整页元素一次生成」：将 1–16 个素材排为固定分区拼板，只生成一张，再自动拆回原尺寸。原图、当前修改和拆分成图可放大对照，确认后批量替换游戏贴图并支持撤销。默认保留原图透明轮廓；分区移位需重新生成，不把任意整页截图自动识别为图层。

整页生成入口常驻页面顶部；源布局可从图片引用建立素材列表。预览点选取自清单区域、布局节点或通过校验的图片匹配；无法唯一定位时由用户框选标注，保存在浏览器项目和导出配置中。选中元素后「开始生成」仅生成该素材；局部精修仍在主画布进行。美术资源的「有生成结果」同时包含单张和整页拆分成图，可放大原图与候选、明确选择替换并撤销最近批次。截图预览不会自动重合成，实际替换效果通过试玩或导出副本查看。

原始文件保持不变，改动保存在当前浏览器项目，另行导出备份。静态解析不执行导入程序。HTML 副本在用户点击运行后使用独立端口打开。

H5 关卡、分包或素材缺失时，先核对输入是原始发布目录/链接还是展示包，再读[深度采集](references/deep-collection.md)。采集器可枚举 Cocos 发布设置中的分包、解析 UUID/版本/合并包/格式映射并恢复支持的 JsonAsset 配置；报告提供按关卡编号筛选和完整 JSON 下载。配置读取、素材关联与逐关运行分别验收；不把关卡表记录数当作已通关数，不保证所有引擎均完整恢复。根据实际缺口使用 reverse-auto、REA 或浏览器观测，不假定安装技能就已把工具接入网页。

## 验收与交付

确认 /api/health 的 app 为 engine-skin-workbench，/api/plugins 九项 ready，示例和主画布显示。Codex 连接、解析依赖和插件完整性分别报告。搭建和自检不消耗生图额度；真实生图会向配置的服务提交图片与提示词，应由用户在页面发起或明确授权。

交付实际 URL、项目路径、启动器及未满足条件。分发排除 .runtime、workspace、node_modules、个人演示和素材、浏览器记录与密钥。安装入口见 [README](README.md)。
