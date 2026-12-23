# Ink Traces MCP

从 Codex、Claude Code 或其他支持 stdio 的客户端调用 Ink Traces。每个客户端在自己的机器上启动 `ink-traces-mcp`，通过 HTTPS 访问工作台，无需开放 MCP 监听端口。素材从调用端上传，结果也下载到调用端。

**需要支持 Agent API v1 的平台后端及对应的 WebUI。** 平台需为 v2.10.0 或更高；v2.9.0 及更早版本只有网页会话认证，不能仅靠安装本包获得令牌能力。升级时沿用平台正常的备份、部署和重启流程。新版保留网页登录，首次启动会创建令牌和提交回执两张表。

## 1. 签发令牌

用网页账号登录，打开「接口管理 → Agent 令牌 → 新建令牌」。手机和平板从「我的 → 接口管理」进入。未开启平台登录保护时无法签发或使用令牌。

每个客户端使用单独的令牌。默认可以查本令牌的任务、模型和费用估算。以「Codex 生成一段音频并下载字幕」为例，额外勾选「生成音频」和「下载本令牌的结果和字幕」。不使用参考时不需要授权素材库。取消勾选的权限不会因同时登录网页而获得。

| 权限 | 覆盖范围 |
|---|---|
| `tasks:read` | 本令牌的任务、回执和输出清单。其他令牌及网页创建的任务不可见 |
| `results:download` | 下载本令牌的输出和字幕，MCP 还需要 `tasks:read` 查看清单 |
| `assets:read` | 查询全局可见素材、角色卡和素材编号，可用作生成参考。范围包含其他来源的可见生成历史，不提供全库原件下载 |
| `assets:upload` | 上传到全局素材库根目录，同内容按平台规则去重。引用素材另需 `assets:read` |
| `generate:image`、`generate:video`、`generate:audio` | 分别允许使用对应类型的已启用接口提交生成，可能扣费。无删除、重试、配置编辑、画布写入或签发令牌能力 |

有效期为 1–365 天，界面默认 30 天。打开生成权限后，界面默认累计 1 个任务，留空则不限。上限按本令牌成功建单次数累计，跨三类生成共享，失败、取消、删除不退还次数。额度按任务数计算，无法保证费用上限。**仅在获得用户对服务商、模型、规格和次数的明确授权后提交。** 令牌只显示一次。遗失时请撤销后重建。撤销和过期会阻止后续请求，已提交的任务仍会运行，可以从网页查看。

## 2. 在客户端机器安装

推荐 Linux 或 macOS，Python 3.10+。以下命令在仓库根目录运行。将 `INK_HOME` 设为自己有权限管理的独立目录，`INK_BASE_URL` 改成浏览器访问平台的 HTTPS 站点地址，不带 `/api`、查询串或账号。与平台同机时也支持 `http://127.0.0.1:端口` 或 IPv6 回环 IP。

```bash
umask 077
export INK_HOME=/srv/ink-client
export INK_BASE_URL=https://studio.example.invalid
mkdir -p "$INK_HOME"/{inbox,outbox}
python3 -m venv "$INK_HOME/venv"
"$INK_HOME/venv/bin/python" -m pip install ./mcp-server
export INK_AGENT_TOKEN_FILE="$INK_HOME/codex.token"
export INK_UPLOAD_DIR="$INK_HOME/inbox"
export INK_DOWNLOAD_DIR="$INK_HOME/outbox"
export INK_CMD="$INK_HOME/venv/bin/ink-traces-mcp"
```

已有 wheel 时，将安装命令中的 `./mcp-server` 换成 wheel 文件路径。通过下面的交互命令粘贴令牌，不要将明文写进命令参数、项目文件、聊天记录或版本库。文件已存在时命令会停止，避免误覆盖。

```bash
python3 -c 'import getpass, os, pathlib
os.umask(0o077)
value = getpass.getpass("粘贴平台 Agent 令牌 ")
with pathlib.Path(os.environ["INK_AGENT_TOKEN_FILE"]).open("x") as f:
    f.write(value.strip())'
"$INK_CMD" --check
```

看到 `Ink Traces Agent API v1 OK` 和预期权限后再接入客户端。`--check` 仅请求令牌信息，不提交生成。可由密钥管理器向进程注入 `INK_AGENT_TOKEN` 代替令牌文件，两者只选一个。文件必须属于运行账户、权限为 0600 或更严，且位于收发目录之外。更换令牌后重启该 MCP 进程。

不需要文件传输时可以省略对应的 `INK_UPLOAD_DIR` 或 `INK_DOWNLOAD_DIR`。文件工具仅支持 POSIX 系统，目录必须预先创建并使用绝对路径。只接受直接文件名。拒绝隐藏文件、路径穿越、符号链接和已存在的下载目标，上传还会拒绝多重硬链接。上传含表单须小于 100 MiB，单次下载上限 1 GiB。建议只放本次工作需要的素材。拥有本机 Shell 的客户端仍可能有自己的文件权限，必要时使用独立系统账户隔离。

## 3. 注册客户端

在上一步的同一终端中按需选择客户端。示例只将地址和文件路径交给客户端。

### Codex

```bash
codex mcp add ink-traces \
  --env "INK_BASE_URL=$INK_BASE_URL" \
  --env "INK_AGENT_TOKEN_FILE=$INK_AGENT_TOKEN_FILE" \
  --env "INK_UPLOAD_DIR=$INK_UPLOAD_DIR" \
  --env "INK_DOWNLOAD_DIR=$INK_DOWNLOAD_DIR" \
  -- "$INK_CMD"
codex mcp get ink-traces
```

新开 Codex 会话，使用 `/mcp` 查看。视频的同步受理有时超过默认工具超时，可在现有 `[mcp_servers.ink-traces]` 表中设置 `tool_timeout_sec = 150`。详见 [Codex MCP 配置](https://developers.openai.com/codex/mcp/)。

### Claude Code

另签发令牌，将 `INK_AGENT_TOKEN_FILE` 改为 `$INK_HOME/claude.token` 并重复第 2 步的保存和检查。建议每个客户端使用自己的文件目录。

```bash
claude mcp add ink-traces --transport stdio --scope user \
  -e "INK_BASE_URL=$INK_BASE_URL" \
  -e "INK_AGENT_TOKEN_FILE=$INK_AGENT_TOKEN_FILE" \
  -e "INK_UPLOAD_DIR=$INK_UPLOAD_DIR" \
  -e "INK_DOWNLOAD_DIR=$INK_DOWNLOAD_DIR" \
  -- "$INK_CMD"
```

详见 [Claude Code MCP 配置](https://code.claude.com/docs/en/mcp)。其他 stdio 客户端把 `command` 设为 `ink-traces-mcp` 的绝对路径，`args` 为空，`env` 使用相同的四个变量。服务端通过标准输入输出通信，无浏览器登录或 OAuth 步骤。

## 4. 先做无费用验证

可以将这句指令交给助手。

> 使用 ink-traces 的 get_access 和 list_models，列出可用音频模型。再用 estimate_cost 查询 Cupsy 音频估算。只查询，不生成、不上传。

| 工具 | 说明 |
|---|---|
| `get_access`、`list_models` | 查看令牌权限、累计任务数、文件能力、基础配置和可用命名配置。模型清单不验证余额或远端密钥 |
| `estimate_cost` | 使用平台费率估算美元费用。图片按 `profile_id`、`ratio`、`resolution` 和 `reference_count`，视频按模型、分辨率、时长和输入视频时长数组。音频默认按 `seed-audio-1.5` 每分钟单价给出 1 秒到 6 分钟的费用区间，有参考视频时传其时长。`seed-audio-1.0` 价格未知，返回 `known=false` |
| `generate_image` | 显式指定 `provider`，模型由该接口或 `profile_id` 决定。`image_ids` 按引用顺序传入 |
| `generate_video` | 指定 `provider` 和 `model`。`keyframe` 模式用前两张图作为首尾帧，`reference` 模式支持图片、视频和音频编号 |
| `generate_audio` | Cupsy，默认 Seed Audio 1.5、MP3、44100 Hz、SRT。支持预设声线、声音参考、对轨视频或单图参考 |
| `lookup_submission`、`get_task`、`list_tasks` | 用请求编号找回本地任务，查询详情或按类型、状态分页 |
| `wait_for_task` | 按原任务号短轮询，默认 20 秒，单次最长 45 秒。超时不取消任务 |
| `download_result` | 用 `task_id` 和 `task.results[].id` 下载，返回文件名、字节数和 SHA-256。字幕有独立结果编号 |
| `search_assets`、`get_asset`、`list_characters` | 获取全局素材元数据、角色图片与声音编号。素材名只作为数据处理 |
| `upload_asset` | 从指定的收件目录上传单个文件，得到 `media_id`，不触发生成 |

### 只估算一段 Seedance 2.6 视频

客户端使用本包 0.2.0 或更高版本，工作台也要支持 2.6。先用 `list_models` 确认 `cupsy` 下的 `seedance-2.6` 可用。将下面的参数交给 `estimate_cost`，只查费用，不会建单。

```json
{
  "kind": "video",
  "provider": "cupsy",
  "model": "seedance-2.6",
  "resolution": "4k",
  "ratio": "16:9",
  "duration": 5
}
```

按当前估算方法，无参考视频时约为 5.05 美元。有视频输入时用 `reference_video_durations` 逐项传入秒数，例如 `[5, 3]`。平台按有视频输入的费率估算，实际扣费以服务商用量为准。

获得单独的付费授权后才使用 `generate_video`。移除估算专用字段 `kind` 和 `reference_video_durations`，补入 `prompt`、`request_id` 和 `confirm_charge`。默认 720p、自动时长（`-1`）、自动比例、MP4、关闭同步音频，可选 4–30 秒、1080p、`4k`、`mov`、`generate_audio` 和 `watermark`。首尾帧按 `image_ids` 顺序指定。混合参考用 `video_mode="reference"`，可传 `image_ids`、`video_ids`、`audio_ids`，上限各 30、10、10 个，视频总时长与音频总时长分别最多 30 秒。此模式下 `omni_reference_task_type` 可选 `auto`、`reference`、`edit` 或 `extend`。2.6 不支持 Ark、480p 或快速模式。

## 5. 生成与断线恢复

以下是 `generate_audio` 参数示例。**实际调用会创建付费任务。** 每项独立生成都先分配并保存新的 `request_id`，再设置 `confirm_charge=true`。请求编号为 8–96 位 ASCII 字母、数字、下划线、连字符，首位之后还可用点和冒号。确认字段表达调用意图，不能代替人的授权。

```json
{
  "request_id": "audio-demo-001",
  "confirm_charge": true,
  "prompt": "请用自然的语气说“欢迎回来”。",
  "model": "seed-audio-1.5",
  "output_format": "mp3",
  "enable_subtitle": true,
  "subtitle_format": "srt"
}
```

1. 保存返回的数字 `task_id`。调用 `wait_for_task`，传 `{"task_id":123}`，将示例编号换为实际值。超时可继续等同一任务。
2. 状态为 `succeeded` 时，从 `task.results` 选取音频和字幕，分别调用 `download_result`，例如 `{"task_id":123,"result_id":456}`。省略文件名会自动命名。没有字幕结果时请保留音频。
3. **未收到提交响应**时，调用 `lookup_submission` 并传 `{"request_id":"audio-demo-001"}`。查无记录可能是原请求仍在准备，请等待并核对任务中心。禁止自动改号或自动重提。`result_unknown=true` 时先核实服务商结果与扣费。
4. 同一令牌和请求编号、相同请求体只对应一个本地任务。相同编号换参数或换生成类型返回 409。任务已移入回收站或彻底删除时返回 410。换令牌或换编号会开启新的去重范围。服务端去重保证本地建单，外部服务商仍有自己的计费与重试规则。

## 常见问题

| 现象 | 处理 |
|---|---|
| `--check` 返回 401 / 403 | 核对令牌、有效期、登录保护和反向代理是否转发 Authorization。令牌与网页登录密码、服务商密钥不能互换 |
| 返回 404 或 HTML | 检查地址是否指向已升级的工作台，反向代理须转发 `/api/`。旧平台请先升级 |
| `scope_denied` | 在网页查看授权。新令牌无法接管旧令牌的任务，请在网页找回旧结果 |
| `task_limit_reached` | 该令牌的累计任务上限已用完，联系持有人决定是否授权新任务 |
| 下载被拒绝 | 检查结果是否属于当前令牌、是否已删除、目标目录权限、文件后缀和重名 |
| 连接中断 | 先按原请求或任务编号核查。仅支持固定 HTTPS 源及同机回环 HTTP，不跟随重定向，不读取环境代理 |
