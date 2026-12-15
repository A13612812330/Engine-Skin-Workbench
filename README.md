# Engine Skin Workbench

可直接搭建的 HTML 多引擎换皮工作台，也是可安装的 Codex Skill。包含资源导入、图层和属性编辑、本地 Codex 连接、全局美术生成、**主画布局部精修**，以及按来源导出替换资源。

![Engine Skin Workbench 内置示例](docs/workbench.png)

## 快速搭建

需要 **Node.js 22+**，页面本身无需 npm install。

```bash
git clone https://github.com/A13612812330/Engine-Skin-Workbench.git
cd Engine-Skin-Workbench
npm run setup
```

打开命令返回的 URL，默认从 `http://127.0.0.1:4307/#engines` 查找可用端口。之后用 `npm start` 继续。输出 HTML、服务端、启动器和项目技能位于 workspace。

自定义部署目录：

```bash
node scripts/workstation.cjs setup --project-dir "<部署目录>" --open no
```

仅生成文件用 build；之后在部署目录 `node workstation.cjs open --open no` 或双击「启动工作台.cmd」。本机 Node 服务负责文件与 Codex 连接，GitHub Pages 不能替代。

## 安装为 Codex Skill

Windows 双击 **安装并搭建.cmd**，或执行：

```bash
node scripts/install.cjs "<部署目录>" --no-browser
```

安装到 `$CODEX_HOME/skills/engine-skin-workbench`；未设置时是 `~/.codex/skills/engine-skin-workbench`。不同版本会保留并停止。也可将完整仓库复制到该目录，重启或新建 Codex 会话后调用：

```text
用 $engine-skin-workbench 帮我搭建 HTML 工作台并连接本地 Codex。
```

## 连接本地 Codex

复用本机 Codex CLI、账号或提供方配置，无需将 API 密钥复制到网页。

```bash
npm install -g @openai/codex
codex login
npm run doctor
```

已经配置的用户直接 doctor，自定义提供方按自己的配置鉴权。页面点击「检测连接」核对。需要支持图片生成的模型；自检不创建生图，实际生成使用当前账号或提供方额度。

非默认入口可设 ENGINE_SKIN_CODEX 为可执行文件或入口 JS，ENGINE_SKIN_MODEL 指定已列出的模型，兼容 ART_WORKFLOW_CODEX / ART_WORKFLOW_MODEL。见[运行手册](references/runbook.md)。

## 资源解析依赖

Python 3.10+ 用于本机目录、包文件、H5 采集与重建：

```bash
npm run deps
```

安装到 workspace/.runtime/python，安装后重启工作台。已有环境设 ENGINE_SKIN_PYTHON，无需重复安装。页面、示例和 Codex 连接不依赖 Python。

## 工作流程

1. 导入文件、目录、包或 H5 链接，查看解析报告。
2. 编辑图层/属性，替换素材，或核对清单后提交全局生图。
3. 点击局部精修，在**主画布**用矩形或套索圈选。
4. 批量应用成图，支持暂停、刷新恢复及撤销；导出补丁或重建来源副本。

美术资源支持可选「折叠相似素材」：同图候选只显示一个代表，可查看成员、展开/收起，刷新后保留偏好。先搜索和筛选再折叠，已替换图片单独显示。这里使用已有内容分组与资源表候选，不做视觉近似识别。开启折叠同时启用全局生图去重；生成前读取原图、校验完整内容，候选中不同图片会拆开生成，读取失败不提交任务。

「批量应用生成结果」支持原始素材、当前修改及生成结果对照。点击图片可放大，支持原尺寸和适应窗口，应用后仍可查看原始素材。在线原图按可见范围加载，失败可以重试。手动「检测连接」会刷新能力缓存，并显示具体的认证、图片生成能力或模型问题。

页面顶部常驻「整页元素一次生成」。选择含 `elementGroups` 映射的预览页，或有实际图片引用的源布局，勾选 1–16 个元素，使用统一提示词，一次生成固定分区拼板，完成后自动拆分并打开原图/当前修改/拆分结果对照。当前页面预览（包括已生成的启动页）可作为风格参考。确认后按原尺寸、格式和来源路径批量替换，可换皮试玩、导出或撤销最近批次；刷新后可从生成历史重新拆分。生成后另行修改的素材会保留。没有素材映射时，入口会显示不可用原因。

开启「预览点选」后，点击画布元素或侧栏缩略图高亮选择；「生成选中元素」只提交该实际素材，预览页保留在画布中。「选中元素成图/替换」打开美术资源的对应项；「取消选择」回到完整界面。局部精修仍使用主画布选区，单张素材精修可从侧栏「生图」进入。

点击区域优先取自清单 `elementGroups[].items[].rect`（`x,y,w,h`，预览原尺寸坐标）和源布局节点。截图页也会尝试匹配原素材；重复或匹配不足的元素不自动分配区域。在侧栏选择该素材，再点「标注选中元素」，在主画布框选实际位置，Esc 可取消。标注保存在当前浏览器项目中，刷新后保留；导出所有修改时包含 `workstation.element-regions.json`，再导入可恢复。预览截图本身不会自动重合成，替换后的实际游戏效果请使用换皮试玩或导出副本。

美术资源新增「有生成结果」筛选及「选择生成结果并替换」，同时收录单张成图和整页拆分结果。原始素材、当前修改和生成候选均可放大；读取失败显示原因，重新打开可重试。应用前校验原图内容、格式、尺寸和查看期间的修改；用户明确选择的候选可替换当前图片，保存后支持撤销最近批次。

拆分依赖预先确定的拼板分区，不对任意整页截图进行语义抠图。模型需保持各元素位置及画布宽高比；分区移动应重新生成。默认恢复原图透明轮廓，超出轮廓的新造型会裁掉，可在对照中关闭此选项。缩放过的拼板会还原到原素材尺寸，画质取决于模型输出。

| 来源 | 已实现 | 仍需验证或原工具 |
|---|---|---|
| Egret / Cocos Creator | 支持范围内的静态布局、属性和图片 | 运行时逻辑、复杂组件 |
| libGDX | 文本图集、图片及衍生布局 | 场景还原、图集重打 |
| 目录 / ZIP / H5 | 图片、来源映射、静态采集、HTML 副本 | 动态、外域和后端资源 |
| APK / AAB | 图片、内部 Unity 纹理、未签名副本 | 对齐、签名、设备运行 |
| Unity | Texture2D 提取、替换和容器重建 | 编码/版本、实际场景 |
| ASAR / Godot PCK | ASAR、未加密 PCK v1/v2 解析重打 | 外层签名、加密、专用纹理 |
| EXE | ZIP / 7z / PE 图片静态提取 | 原生程序回写、安装器重建 |

引擎识别不等于完整恢复，Unreal 专有封包等列入未解析报告。详见[能力边界](references/adapters.md)。原始输入保持不变，改动另行导出。

## 验证与许可

H5 深度采集会从发布设置枚举 Cocos 分包，结合压缩 UUID、版本号、合并包及扩展名映射收集可发现资源，按序列化格式读取 JsonAsset 配置。进入「本机解析」填写原始 H5 地址，解析报告可查看配置表、按关卡编号筛选、下载完整 JSON 和覆盖报告。已有本地发布目录也使用同一配置分析。展示截图包缺少发布清单时会明确提示。格式支持、覆盖指标和运行验证的区别见[深度采集说明](references/deep-collection.md)。

`D:/path/to/python tests/test_h5_discovery.py` 验证本地 HTTP 样本的分包发现、合并资源、图片格式、配置恢复及缺失报告，需要 Pillow 和 Requests。`node tests/ui-discovery.cjs` 使用隔离浏览器验证真实解析报告、关卡筛选、完整 JSON 下载及刷新恢复。自动测试不访问真实游戏或模型。

`npm test` 验证全新搭建、重复构建保护、插件、HTTP 页面及来源限制。页面和主画布精修另经隔离浏览器测试，模型响应模拟，不在自动测试中消耗生图额度。

可选浏览器测试 `node tests/ui-smoke.cjs` 需要额外安装 playwright 和测试浏览器，并配置解析用 Python。默认使用 Edge，ENGINE_SKIN_BROWSER 可指定 Playwright 浏览器通道。运行会刷新内置示例截图，不读取个人游戏素材。

`node tests/ui-fold.cjs` 使用隔离资源验证折叠、分页、成员搜索、刷新偏好、修改保护，以及同图候选碰撞时的生成数和应用目标；所有模型请求均为模拟。

`node tests/ui-connection.cjs` 验证自定义提供方认证兼容、手动刷新与具体错误提示；使用隔离的模拟 Codex 服务，不提交生图。

`node tests/ui-sheet.cjs` 验证三个窗口宽度的入口、预览点选、手动标注保存、重复匹配拒绝、选中元素单张生成、一次请求生成四元素拼板、分区拆分、透明轮廓、美术资源成图筛选与单项替换、原图放大、刷新恢复、按路径导出、冲突保护及批量撤销，全部使用合成测试素材和模拟成图。

MIT 许可；第三方组件见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。仓库不含个人游戏素材、运行数据、账号或密钥。
