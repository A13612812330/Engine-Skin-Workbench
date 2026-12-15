# 部署和本地连接

## HTML 搭建

Node.js 22+ 即可运行，无需 npm install。仓库根目录 `npm run setup`，或 `node scripts/workstation.cjs setup --project-dir "<独立目录>" --open no`。页面通过 Node HTTP 服务提供，不能双击 index.html 替代。默认从 4307 查找端口，以返回地址为准。

快捷命令输出在 workspace，后续 `npm start` 复用入口。独立生成目录运行 `node workstation.cjs open --open no` 或「启动工作台.cmd」。不同文件不覆盖，可用 --out-dir 建副本。服务绑定 127.0.0.1，部署目标是使用者自己的电脑，GitHub Pages 无法提供本机文件和 Codex 子进程能力。

## Codex

本机安装并配置 Codex CLI。常见安装为 `npm install -g @openai/codex`，账号登录为 `codex login`；自定义提供方由用户自行配置。工作台通过 app-server --stdio 启动子进程，继承其环境与 CODEX_HOME，不复制密钥到页面。

仓库执行 `npm run doctor`，或生成目录执行 `node workstation.cjs doctor`。页面点击「检测连接」。自检不提交生图；插件 ready 只说明文件完整，不能证明模型额度可用。

ENGINE_SKIN_CODEX 可指定可执行文件或官方 npm 包 bin/codex.js，兼容 ART_WORKFLOW_CODEX。Windows 默认检测 npm 全局包，再用 PATH 中的 codex.exe；macOS/Linux 用 PATH 的 codex。ENGINE_SKIN_MODEL（兼容 ART_WORKFLOW_MODEL）可选 model/list 中的模型。

```powershell
$env:ENGINE_SKIN_CODEX = 'C:/path/to/codex.exe'
npm run setup
```

需要 OpenAI 账号却未登录时，按 Codex 登录指引操作。自定义提供方不要求 OpenAI 账号时，使用本机已有提供方配置，实际鉴权与额度在模型请求时确认。提供方须报告图片生成能力；不使用程序绘图冒充生成结果。任务数据保存在 .runtime，不进入公开仓库。

## Python 解析器

需要 Python 3.10+。仓库运行 `npm run deps`；生成目录运行 `node setup-deps.cjs --project-dir .`。命令在指定项目 .runtime/python 建虚拟环境，用固定版本 requirements 安装，需网络。可用 --python 指定创建环境的解释器；平台没有兼容依赖时说明受限功能。

复用环境设 ENGINE_SKIN_PYTHON 为绝对路径，兼容 MINI_GAME_PYTHON。`node setup-deps.cjs --project-dir . --check` 只检查。优先环境变量，其次项目虚拟环境，再查系统 Python。安装后重启服务。

预览预算 9000 张/160 MB、单图 32 MB；来源最多 100000 文件/2 GB、上传单包 512 MB。具体支持见 [adapters.md](adapters.md)。

## 编辑与生成

内置示例由页面构造，含 Egret EXML 和 Cocos 静态节点，不需要个人游戏素材。复杂组件、绑定、动画和专有资源可能无法静态还原。

「所用资源」选择素材或「完整界面」。局部精修直接在主画布圈选；布局精修以完整画面为底板，单独图片以该图为底板。返回生图后恢复图层选择。结果、历史与队列在同页。

全局生图先核对素材、提示词和数量，每批最多 32 项，可暂停及刷新恢复。已提交的一张继续。批量应用校验原图、尺寸和格式，事务提交，可撤销最近批次并保留之后的单独修改。

在有「可替换元素」的预览页，点击「整页元素一次生成」，选取至多 16 个元素后提交一张拼板。已有启动页成图可作为当前页面风格参考。成图自动拆分到原尺寸，在原始/当前/拆分对照中确认，再批量替换和试玩。原透明轮廓恢复是默认选项，新造型超出轮廓会被裁掉；模型必须保持分区，整张成图宽高比不符时拒绝拆分。记录与分区持久保存，刷新后从历史的「查看拆分并批量替换」继续，无需再次生图。

项目按浏览器 origin 隔离，沿用同一地址和端口继续。清理站点数据会移除浏览器副本；导出 ZIP 备份改动，原工程另存。生成会发送相关图片和提示词并使用账号额度。

顶部常驻整页生成入口；没有映射时显示不可用原因。开启「预览点选」后点击画布素材，或从侧栏选择；「生成选中元素」只生成该素材，「选中元素成图/替换」定位到美术资源。匹配不唯一的截图元素需要「标注选中元素」框选区域，Esc 取消。标注按工程持久保存，导出修改包含 workstation.element-regions.json，再导入可恢复；截图不自动重合成，实际效果看试玩/导出。关闭「预览点选」恢复原生布局编辑。

美术资源筛选「有生成结果」，选择单张或整页拆分候选，放大原始/当前/成图核对后应用。系统校验原图、尺寸和格式，并阻止查看期间发生的修改被覆盖。明确选择允许覆盖已有修改，替换保存后可撤销最近批次。读取失败显示错误，可重新打开重试。

## 可选试玩

local-demo.json 可配置 file（本机演示 ZIP）、sha256（小写 SHA256）、name、entry。无配置使用内置示例。个人配置和素材不分发。

可信 H5 可配置 playURL，结合清单、Edge 和支持 routeWebSocket 的 playwright-core 使用可选联网试玩。普通导入不启动游戏。本机导出的 HTML 副本由页面按钮在独立端口运行；动态资源、跨站 CDN、账号和后端接口仍需验证。
