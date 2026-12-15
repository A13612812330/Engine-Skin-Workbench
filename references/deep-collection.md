# H5 深度采集与关卡解析

## 输入与操作

同一游戏可能有原始发布目录、运行时采集目录、美术清单包及截图演示包。应先列文件，确认 HTML、脚本、settings、bundle config、import/native 和关卡配置是否实际存在。只有 PNG/prefab/meta 的展示包无法提供完整关卡。已有换图项目保持原状，完整来源另建项目。

在「本机解析」输入原始 H5 链接或本地发布目录，等待解析后核对报告，再导入。当前美术清单有在线来源时会预填其 index.html 地址，已有输入不覆盖。

## 已实现

1. 追踪静态 HTML、JS、CSS、JSON 引用和 SystemJS import map，不执行目标脚本。
2. 读取 Cocos assets.bundleVers，枚举所有声明的本地分包。相同来源根目录内递归采集，范围外资源列为排除项。
3. 解码压缩 UUID 并保留子资源后缀，解析 import/native 版本号、packs、redirect 和 extensionMap。合并包按实际包标识和版本下载；跟随声明的分包脚本，处理 CCONB 的 BIN 路径及字体文件名路径。
4. 从支持的 cc.ImageAsset 序列化格式读取图片扩展名，不盲目尝试 PNG/WebP 后缀。
5. 校验并读取 CCON v1/v2 的容器文档（v2 使用单独安装的 msgpack），读取序列化版本 1 的 cc.JsonAsset、支持的合并 JSON 以及非压缩 JsonAsset；保存原始配置。根据表名与字段标记关卡候选表，展示原记录数、去重编号、字段和来源。属性名为 level 并不单独证明它是游戏关卡。
6. 报告中查看配置数据、按编号筛选、下载完整表及采集覆盖报告。超长页面显示截断，下载保留全部记录。
7. 目录与采集链接共用发布配置分析；图片清单可恢复清单内的素材名称及所属分包。

## 覆盖率

- 分包：声明、解析成功及缺少的分包。
- 文件：由清单确定的文件数、实际存在数及缺失路径。
- 原生资源：扩展名尚未确认的资源，保留理由。
- 下载：失败请求、排除范围及格式分析错误。
- 配置：表名、原始条数、关卡编号、原 JSON 和来源。
- 行为：allGameContentComplete 和 runtimeVerified 保持 false，不能由下载完成推导。

采集限制为六个并发请求、最多 9000 请求、160 MB、单资源 32 MB、600 秒；达到限制保留结果和缺口。服务器仍有 15 分钟任务上限。不通过扩大限制制造完整结论。

## 需要专项验证

读取 CCON 文档不等于还原所有二进制数据块、复杂组件或引擎场景。音频、骨骼和专用格式的原生依赖从 `_native` 和图片格式信息确定，无法确定时保留待确认项。关卡配置的敌人 ID、波次、背景和贴图之间的关联需要对应版本客户端代码或运行证据，不能只按同名图片猜测。程序动态生成的关卡需要还原生成规则与输入；服务端未下发的数据不能从已有客户端文件补出。

需运行观察时走 reverse-auto → browser-testing/REA，记录实际进入的页面或关卡、加载请求、失败和覆盖范围。工作台不自动注入游戏、修改进度或调用账号写接口。已安装外部技能和 MCP 是专项分析能力，不代表网页自动具备其所有功能。

## 格式依据

按 Cocos Engine v3.8.7 官方格式独立实现数据读取，未复制或内嵌整个引擎：

- https://github.com/cocos/cocos-engine/blob/v3.8.7/cocos/asset/asset-manager/config.ts
- https://github.com/cocos/cocos-engine/blob/v3.8.7/cocos/asset/asset-manager/url-transformer.ts
- https://github.com/cocos/cocos-engine/blob/v3.8.7/cocos/asset/assets/image-asset.ts
- https://github.com/cocos/cocos-engine/blob/v3.8.7/cocos/serialization/deserialize.ts
- https://github.com/cocos/cocos-engine/blob/v3.8.7/cocos/serialization/ccon.ts
- https://github.com/cocos/cocos-engine/blob/v3.8.7/cocos/asset/asset-manager/downloader.ts

格式识别、配置读取、游戏源工程恢复和逐关行为一致是不同结论。
