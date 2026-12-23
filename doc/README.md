# Ink Traces WebUI

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-2ea44f?style=flat-square" alt="License: MIT" />
  <img src="https://img.shields.io/badge/version-2.10.0-1f6feb?style=flat-square" alt="Version 2.10.0" />
  <img src="https://img.shields.io/badge/stack-React%2018%20%2B%20Flask%20%2B%20SQLite-24292f?style=flat-square" alt="Tech Stack: React 18 + Flask + SQLite" />
  <img src="https://img.shields.io/badge/python-3.10%2B-3776ab?style=flat-square" alt="Python 3.10+" />
  <img src="https://img.shields.io/badge/node-18%2B-339933?style=flat-square" alt="Node.js 18+" />
</p>

<p align="center">
  <strong>自托管、桌面优先的 AI 图片、视频、音频生成与图层编辑工作台，按「项目 → 画布 → 节点」组织创作。</strong>
</p>

<p align="center">
  <a href="../README.md">English</a> · 中文 · <a href="../CHANGELOG.md">更新日志</a> · <a href="../INSTALL.md">安装指南</a>
</p>

<p align="center">
  <img src="../Banner.png" alt="Ink Traces WebUI Banner" width="100%" />
</p>

<p align="center">
  <img src="../screenshot.png" alt="Ink Traces WebUI Workspace Screenshot" width="100%" />
</p>

## 从这里开始

[安装与配置](../INSTALL.md) · [从 2.9.0 升级](../INSTALL.md#from-290-to-2100) · [支持的接口与模型](#支持的接口与模型) · [图层工作台](layer-studio.md)

Ink Traces 按**项目 → 画布 → 节点**组织创作。一个项目可以包含多张画布。每个图片、视频或音频节点都有独立的提示词、接口配置、参数和参考素材。只想生成单个作品时，也可以直接打开对应工具。

## 快速启动

准备 Python 3.10 以上版本、Node.js 18 或 20 以上版本、npm、`ffmpeg` 和 `ffprobe`。启停脚本还会用到 `setsid` 和 `lsof`。首次安装请在仓库根目录运行以下命令。

```bash
python3 -m venv .venv
. .venv/bin/activate
./setup.sh
```

安装脚本会在缺少 `config.json` 时创建配置文件。对外开放访问前，请先配置登录账号和密码。服务启动后可在「接口管理」中添加账号，也可以在首次启动前将初始配置填入 `config.json`。配置文件和 SQLite 数据库都需要妥善保管。

启动脚本可能终止占用指定端口的进程。请先确认端口空闲。共享主机请先阅读[启停说明](../INSTALL.md#4-start-and-stop)。

```bash
python3 server/config_v2.py check
./start.sh
```

在本机浏览器打开 <http://localhost:4545>。如果已修改配置，请使用实际端口。调用生成接口可能产生费用，提交前请核对所选账号和预估金额。

## 手机上如何创作和审片

| 入口 | 常用操作 |
|---|---|
| 创作 | 切换图片、视频或音频，写提示词或从提示词库选取。点「参考」添加素材，点「设置」选择模型与输出规格，点预估费用查看明细。 |
| 画布 | 点节点修改提示词和参数。用「添加参考」选择上游节点，确认后单独生成。 |
| 素材 | 三列相册中点按预览，长按进入多选。 |
| 任务 | 搜索、筛选、查看详情或复用任务。部分错误可直接定位到需要调整的设置。 |
| 我的 | 查看费用账本，进入接口管理、回收站和图层工作台。 |

「创作」和「任务」共用**常规行高 80px、预览 56×56px** 的列表。收起创作区能看到更多任务。同一任务的多张图片只占一行，点缩略图或提示词可全屏审片。左右滑动切换图片，双击或双指缩放，轻点显隐工具栏。音频可以直接试听，点波形进入详情。

点「复用」只会填回输入，确认后再生成。也可以将结果作为其他工具的参考素材，保存文件或下载已有字幕。全屏编辑会让 `@` 提及菜单避开键盘。手机短横屏下，结果与创作区并排显示。平板使用左侧导航轨，创作页上方是输入卡，下方是结果流，任务页采用列表与详情分栏。

## 在画布上完成一个镜头

1. **设置节点。** 打开项目和画布，在卡片内写提示词，在右侧属性栏设置模型和输出参数。新节点优先沿用同一画布最近使用且支持该媒体类型的服务商。侧栏可钉住，小地图可快速定位。
2. **添加参考。** 连接上游选定结果，或从素材库选择素材。参考口顺序决定引用顺序，首尾帧模式下第一张是首帧，第二张是尾帧。输入 `@` 可以选择素材或角色卡。角色卡显示为折叠徽章，提交时保留完整文字。
3. **确认生成。** 连线后由你决定何时运行。可生成单个节点、运行所选节点或确认「运行组内全部」。后台按依赖顺序执行节点组，常用结构可存为模板。视频「延长」和「编辑」会创建下游节点。Cupsy Seedance 2.5 和 2.6 视频编辑会联动画幅自适应与自动时长。
4. **对比和定稿。** 同一节点的 2–4 个已有版本可并排对比，支持图片联动缩放和视频同步播放。标为「定稿」后可按定稿状态筛选。画布支持撤销与重做，网址会保留项目和画布位置。可以把节点编为**镜头**，自动编号，在侧栏调整顺序。
5. **预览和导出。** 在浏览器中按镜头顺序连播，可选配一条音轨。导出本场素材包会得到包含编号媒体和脱敏镜头表 `shotlist.csv`、`shotlist.json` 的 ZIP。连播只供预览，不会合成影片。

## 素材与任务历史

- **统一入库。** 上传、粘贴、截帧和生成结果都进入全局素材库，画布按 ID 引用。用文件夹组织素材，选择素材组会按当时的成员顺序展开。侧栏支持多选、拖放与批量操作。
- **编辑和复用。** 图片裁切、旋转、翻转和标注后另存为新 PNG。视频可按切点或等时长分割。角色卡和物品卡可保存描述与最多 8 张参考图，角色卡还可附加一条最长 30 秒的音色。[图层工作台](layer-studio.md) 支持可选 OCR、恢复历史版本、原分辨率 PNG/JPEG 和 ZIP 导出。
- **生成历史。** 成功结果可按项目、画布和定稿状态筛选。把生成结果复制到普通文件夹后，会通过硬链接保留独立库项。
- **回收站。** 任务移入回收站后，生成历史中的原结果随之隐藏，恢复任务时重新显示。手机和平板单条移入后约 8 秒内可撤销。彻底删除前先预览受影响的引用，删除原结果后独立复制件仍会保留。

## 接口和费用

可在网页管理多套 BytePlus Ark、Cupsy 和 Kling 配置，无需重启服务。支持配置预检、为不同媒体类型指定默认配置、在同一服务商的配置间同步密钥变更。已提交任务沿用当时的配置修订。删除配置后，新任务不能再选择它。

提交前查看美元估算，项目账本单列未知费用，并支持不阻断生成的预算提醒。长任务显示实际处理阶段，有历史记录时可参考近 30 天的耗时中位数。如果结果未知（`result_unknown`），请先向服务商确认状态和费用。应用不会自动重发。

## 接入编程助手

在运行 Codex、Claude Code 等客户端的机器上安装 [Ink Traces MCP](../mcp-server/README.md)，再从网页「接口管理 → Agent 令牌」为每个客户端单独授权。建议先试只读查询，再按需开启图片、视频或音频生成，并设置累计任务上限。同一令牌用相同请求编号和参数重复提交会返回原任务。平台需开启登录保护，版本为 v2.10.0 或更高。

## 支持的接口与模型

| 能力 | BytePlus Ark | Cupsy | 说明 |
|---|---|---|---|
| **图片生成** | `Seedream 5.5`、`Seedream 5.0 Pro` | `Seedream 5.0 Pro` | 支持参考图、预设与自定义尺寸、3 位小数 USD 预估。Ark 的 5.5 提供 4K 预设，自定义尺寸最高 8,294,400 像素 |
| **视频生成** | `Seedance 2.0`、`Seedance 2.5`（需填写 `ep-…` 接入点 ID） | `Seedance 2.5`、`Seedance 2.5 Moderated`、[`Seedance 2.6`](providers/cupsy.md#seedance-26) | 支持图像、视频、音频参考和按顺序指定首尾帧。Cupsy 2.6 支持 720p、1080p、4K，MP4 或 MOV，自动或 4–30 秒。原有模型保留 480p。 |
| **音频生成** | — | `Seed Audio 1.0`、`Seed Audio 1.5` | 支持 MP3 / WAV / OGG Opus / PCM（1.5），1.5 最高 360 秒与 10,000 字、支持 6 音频/声线 + 1 条 MP4/MOV 视频对轨（`video_url`）及 SRT/JSONL 字幕下载。1.5 按输出时长估算，1.0 费用记为未知 |
| **图层分解** | `Seedream 5.5`（复用 BytePlus 图片模型） | — | 2–100 个可编辑图层、可选 OCR、原分辨率合成导出与 ZIP 导出 |

> **接口配置提示**
> - **Kling** 4.5 Preview（视频）使用 Kling 官方接口：文生视频或首尾帧，480p 或 1080p，3–45 秒或自动，MP4，自带声音。在网页**接口管理**新建 Kling 视频配置并填写 API Key，`config.json` 没有对应项。
> - 使用 Ark 图片接入点时，请在配置中声明底层模型版本，便于匹配尺寸选项与费用估算。
> - **BytePlus Seedance 2.5** 需要填写你在 BytePlus 控制台创建的接入点 ID（`ep-…`），可在网页**接口管理**或 `providers.byteplus.endpoint_ids.seedance_2_5` 中配置。
> - 使用 Cupsy 参考素材时，设置公网回源地址 `deployment.cupsy_source.base_url`。推荐 HTTPS，详见 [Cupsy 适配说明](providers/cupsy.md)。

## 架构与目录概览

Ink Traces 在单机上运行，包含 **React 18 + Vite + Tailwind CSS** 前端（`client/`）、**Flask + Gunicorn** API 服务与独立多池后台 **Worker**（`server/`），底层使用 **SQLite（WAL 模式）** 与本地媒体存储（流式 I/O 与硬链接快照）。运行时性能机制详见 [性能说明](performance.md)。

| 路径 | 内容 |
|---|---|
| `client/` | React 18 + Vite + Tailwind CSS 前端（画布、素材库、图层工作台、任务中心） |
| `server/` | Flask API、独立任务 Worker、SQLite 存储、Provider 适配与后端测试 |
| `mcp-server/` | 可选的 Python stdio 服务，在调用端单独安装 |
| `deploy/` | Nginx / Certbot / HTTPS 辅助脚本与模板 |
| `scripts/` | 提交前凭据扫描脚本（`secret-scan.sh`）、1.x → 2.0 素材库迁移脚本与镜头回退脚本（`strip-canvas-shots.py`） |
| `doc/` | 中文文档与专题指南（`layer-studio.md`、`providers/cupsy.md`、`performance.md`） |
| `config.json.example` | 配置文件模板（`config_version: 2`） |
| `setup.sh` `start.sh` `stop.sh` `clean.sh` | 初始化、启停与缓存清理脚本 |

## 开发与测试

[测试与构建](../INSTALL.md#8-run-the-tests-mock-providers-no-paid-requests)在没有真实配置的干净检出目录执行，默认使用模拟接口。[维护说明](../INSTALL.md#9-maintenance)区分开发缓存清理和业务数据维护。提交前可运行 `bash scripts/secret-scan.sh` 检查暂存差异。

## License

本项目采用 **MIT 许可证**发布，详见 [LICENSE](../LICENSE)。
