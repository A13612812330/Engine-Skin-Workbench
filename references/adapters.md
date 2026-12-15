# 资源适配器与验证范围

本工作台使用现有 reverse-auto 的格式识别流程、desktop-installer-static-unpack 的静态容器分析方法，以及 engine-skin-workbench 的图层、属性、原路径导出和本机 Codex 队列。方法文档已安装，运行时插件使用随包实现。REA、Art Workbench 和 Cocos Reskin 在当前会话可用，但没有把这些 MCP 服务作为页面运行的隐藏依赖，也没有嵌入独立成品管理页面。

| 入口 | 已实现的资源流程 | 最终运行仍需检查的内容 |
| --- | --- | --- |
| 文件夹、ZIP | 独立图片清单、同图分组、全局生图、原路径完整副本 | 原引擎构建或 HTML 启动 |
| H5 网页 | 静态依赖采集、部分 Cocos 清单、失败报告、本地 HTML 副本 | 动态与外域资源、场景覆盖、在线接口 |
| APK、AAB | 普通归档图片、内部 Unity 纹理、资源重建、未签名包 | 签名、对齐、平台校验与设备运行 |
| Unity | Texture2D 提取、原对象映射、纹理编码、容器保存及重新解析 | 特定纹理编码、Editor 版本、实际场景 |
| Electron ASAR | 可读取图片提取、归档重打、内容摘要更新 | 外层嵌入式完整性校验与签名 |
| Godot PCK | 未加密 PCK 格式 1、2 的原路径资源提取和重打 | 专用纹理解码与 Godot 实际运行 |
| Windows EXE | ZIP、内嵌 7z 或 PE 图片的静态提取 | 未覆盖封包、EXE 资源回写、安装器重建与签名 |

Unreal PAK / UASSET、受保护资源、专用二进制 UI、运行时绘制素材等会保留在未解析报告。拿到具体样本后才能检验相应适配器，不能用引擎名称识别代替完整资源恢复。

## 开源配套

依赖由用户环境安装，便携技能包不内嵌这些第三方发行包或游戏测试素材。

- UnityPy 1.25.4，MIT。上游 https://github.com/K0lb3/UnityPy 。用于 Unity 对象与 Texture2D 的读取、编码和容器保存。
- pefile 2024.8.26，MIT。上游 https://github.com/erocarrera/pefile 。用于静态遍历 PE 资源表。
- py7zr 1.1.4，LGPL-2.1-or-later。上游 https://github.com/miurahr/py7zr 。用于可定位的 7z 载荷解压。
- Pillow 13.0.0，MIT-CMU。上游 https://github.com/python-pillow/Pillow 。用于图片解码、尺寸检查和格式转换。
- Requests 2.34.2，Apache-2.0。上游 https://github.com/psf/requests 。用于显式 H5 链接的静态依赖采集。
- Python 标准库 zipfile 用于 ZIP / APK / AAB，ASAR 与 PCK 的适配器实现随本技能提供。参考官方格式说明及 Godot 4.4 的 core/io/file_access_pack.cpp，未包含外部引擎源码。

## 本次验收

使用自建目录、APK、ASAR、PCK v1/v2 和 H5 样本验证提取与回写，确认代码和未改资源保持原内容。使用本机 Python EXE 验证不执行目标的 PE 图片读取。使用 UnityPy 官方 tests/samples 中的 banner_1 与 atlas_test 公开小型样本验证真实 Texture2D 解码、改图、重新封包和像素。

使用隔离浏览器验证主设计画布、图层和属性在切换精修后保持不变。用模拟模型响应验证 35 项美术任务跨越 32 项批次边界、暂停、刷新、恢复、同图扩展、JPEG 编码、批量应用和撤销。未提交真实付费生图，未宣称 APK 设备安装、EXE 重建、Unity Editor 或 Godot 运行验收通过。

另已通过普通文件选择器上传 APK、替换图片并下载未签名 APK，目录选择器上传 36 张素材、单张 JPEG 导入，以及 H5 链接后端采集。损坏 ZIP、路径越界包和加密 PCK 解析失败时保留当前项目。上一轮同图批量替换、存储失败回滚和撤销保留后续单独修改的回归测试已通过。
