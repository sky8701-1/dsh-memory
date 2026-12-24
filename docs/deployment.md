# 服务器部署、升级与验收

[返回知识库](README.md) · [服务器升级提示词](deploy-prompt.md) · [配置](#配置) · [故障排查](troubleshooting.md)

以下命令使用 Linux / Bash，以 `web` 为示例 profile。请用运行 DSH 的系统账号执行。容器里的链接路径和数据目录都要持久化。首次安装可从 [README](../README.md#快速安装) 开始，升级已有实例请先完成下面的检查。

## 升级前检查

1. 确认运行账号、`DSH_HOME`、profile、服务重启方式、记忆插件实际链接目录和两个桥接插件的包名、版本、安装来源。记录 `git rev-parse HEAD` 和 `git status --short`。保留未提交的服务器改动，不要用强制重置覆盖。
2. 备份 profile、桥接包及配置，确保能恢复原安装来源。停写后复制整个 `deepmemory-qq/`，包括存在的 `memory.db-wal` 和 `memory.db-shm`。限制备份访问权限。
3. 在干净的原仓库核对部署来源。固定发布版时，确认 `git rev-parse HEAD` 与 `git rev-parse v0.5.0^{commit}` 一致。跟踪 main 时可执行 `git pull --ff-only`，再用 `git log --oneline v0.5.0..HEAD` 检查发布后的改动。以实际提交号记录部署版本。检查 `package.json`，执行 `npm test`。已使用 `link:` 的安装保留原路径。
4. 确认 Node.js ≥ 22.19、SQLite、FTS5、默认模型、`tools`、`systemPrompt`、`agentPresets`、`schedule` 和 `sessionController` 可用。可选的[离线集成检查](development.md#运行测试)会验证当前 DSH 的输入事件、提示词和工具。
5. 保留原 `ownerQQ` 和时区。0.4.0 首次打开旧数据库会添加分类、置顶、修订来源和删除记录等字段或表。已有事实默认未分类、未置顶。更早版本缺少的实时索引也会创建，历史原话不会加入实时列表。升级不会自动清除旧版本采集的内容。
6. 要使用[管理面板](panel.md)，请确认所用 DSH Web 支持客户端插件、侧栏和主页面插槽以及所有者连接路由。已在 DSH `0.2.2-rc.5` 上验证。限制 Web 管理入口和登录令牌的访问，确保只有可信所有者能查看明文。无需新开端口。没有 Web 时仍可使用原有 CLI。

## 配置

默认文件为 `${DSH_HOME:-$HOME/.dsh}/deepmemory-qq/config.json`。首次安装仅 QQ 时用 `node cli.mjs init 本人QQ号`。两个平台一起初始化可用 `node cli.mjs init 本人QQ号 飞书私聊ID 本人OpenID`。初始化拒绝覆盖已有文件。升级时直接在原文件补充字段。

```json
{
  "ownerQQ": "123456",
  "ownerFeishuChats": ["oc_example"],
  "ownerFeishuOpenId": "ou_example",
  "realtime": true,
  "recordGroups": true,
  "zone": "Asia/Shanghai",
  "time": "02:00"
}
```

| 配置 | 说明 |
| --- | --- |
| `ownerQQ` | 本人 QQ 号，5 至 20 位数字。`DSH_MEMORY_OWNER_QQ` 优先。数据库绑定 QQ 号和时区，两者改变需另建库 |
| `ownerFeishuChats` | 本人与飞书机器人的单聊 `chat_id` 数组，空数组关闭飞书。勿填写群 ID、完整 DSH 会话 ID 或用户 ID |
| `ownerFeishuOpenId` | 本人在该飞书应用下的 `open_id`，以 `ou_` 开头。所有列出的私聊均须匹配此账号 |
| `realtime` | 布尔值，省略默认开启。`false` 停止新增和读取实时片段，保留原始采集、周期总结、已归档事实及报告 |
| `recordGroups` | 布尔值，省略默认开启。`false` 停止收录之后的 QQ 群聊本人互动，保留旧数据 |
| `zone`、`time` | 默认北京时间每天 02:00，使用 `HH:mm`。按插件收到消息的时间归档 |
| `context` | 可省略。轮换、目录、分平台行为设定及 Token 预算见[字段表](context.md#默认策略和预算)。建议在 Web 面板编辑 |

直接编辑配置文件后重启原服务。通过面板保存时，采集和共享设置立即生效，活动任务会尝试同步整理时间。事先确认 Open ID 来自当前应用的可信私聊事件，可对照[飞书接收消息事件](https://open.feishu.cn/document/server-docs/im-v1/message/events/receive)中的 `sender.sender_id.open_id`、`message.chat_id` 和 `message.chat_type`。不要从用户昵称、聊天正文或群聊推测身份。不要把真实配置提交到 Git。

## QQ 适配

升级到 0.5.0 可直接沿用 0.4.0 配置和记忆库。记忆预算随插件加载生效。**切换会话和指定新目录需要桥接在消息投递前调用插件。** 未适配的 QQ 桥接仍可采集和召回。适配工具仅为以下两个指定上游版本生成独立副本，不能覆盖现有目录。使用可信的干净发布包，保留原安装依赖、会话映射和设置。自定义版本先对照[接入约定](development.md#桥接与轮换)审核差异。

在记忆插件仓库根目录运行以下命令。检查输出目录中的包版本、许可证和 `lib/index.js`、`lib/bridge.js`、`lib/registry.js` 三处改动。

```bash
set -eu
repo="$PWD"
build="$(mktemp -d "$HOME/qq-memory.XXXXXXXX")"
cd "$build"
npm pack --ignore-scripts dsh-onebot-qq@0.12.1
tar -xzf dsh-onebot-qq-0.12.1.tgz
node "$repo/cli.mjs" adapt-qq "$build/package" "$build/adapted"
for file in index bridge registry; do node --check "$build/adapted/lib/$file.js"; done
(cd "$build/adapted" && npm pack --ignore-scripts)
qq_bridge="$build/adapted/dsh-onebot-qq-0.12.1-memory.1.tgz"
test -f "$qq_bridge"
printf '%s\n' "$qq_bridge"
cd "$repo"
```

在维护窗口用相同 profile 替换原桥接来源。使用 DSH 插件管理器时可在同一终端执行 `dsh plugin --profile web add "file:$qq_bridge"`。自定义加载方式请替换原引用。确认只加载一个 QQ 实例并保留 NapCat 连接、管理员白名单、预设和媒体目录。首次私聊后检查「桥接已接入」，若原会话仍指向开发目录，安排一次轮换。

## 飞书适配

**仅使用 QQ 可跳过本节。** 老版本只有 `ownerFeishuChats` 时，新版会关闭飞书记忆，QQ 不受影响。核对已安装的桥接插件，名称相似的插件实现可能不同。

- 需要独立会话的 `agent` 模式，使用 `feishu-oc_…-后缀`。请关闭跨用户共用的固定 `agentId`，不要通过 `/attach` 复用私人或管理会话。建议在飞书桥接层也限制为本人单聊，并限制群聊和接管命令。
- 若桥接已传递[所需结构](development.md#飞书消息约定)，原有采集和召回可以沿用。旧 `0.9.0-memory.1` 仅传递身份。要轮换和指定目录，请从干净的原版生成 `0.9.0-memory.2`。只转发正文、缺少消息 ID 或其他身份字段时，新版拒绝读写飞书记忆。
- 已核对 [@zyfgood/dsh-feishu-bot 0.9.0](https://www.npmjs.com/package/@zyfgood/dsh-feishu-bot/v/0.9.0) 的发布包。它在普通消息和执行中插话两个入口使用 `kind: 'user'`，默认未传递完整身份。可用以下命令生成带身份字段的本地包。其他版本及有自定义修改的部署请先核对源码，避免覆盖定制逻辑。

在记忆插件仓库根目录执行。将生成物放在仓库外，保留原始压缩包和新压缩包供安装与回滚。

```bash
set -eu
repo="$PWD"
build="$(mktemp -d "$HOME/feishu-memory.XXXXXXXX")"
cd "$build"
npm pack --ignore-scripts @zyfgood/dsh-feishu-bot@0.9.0
tar -xzf zyfgood-dsh-feishu-bot-0.9.0.tgz
node "$repo/cli.mjs" adapt-feishu "$build/package" "$build/adapted"
node --check "$build/adapted/lib/inbound.js"
(cd "$build/adapted" && npm pack --ignore-scripts)
bridge="$build/adapted/zyfgood-dsh-feishu-bot-0.9.0-memory.2.tgz"
test -f "$bridge"
printf '%s\n' "$bridge"
cd "$repo"
```

适配命令只写新目录，目标已存在或包名、版本、两个入口不匹配时停止。副本保留原包名和插件 ID，仅供本地使用。它会在 DSH 消息来源中增加会话、发送者和消息标识，注意 DSH 会话日志权限。

确认是上述包、已备份、使用相同 profile 后，在可恢复的维护窗口将原桥接依赖切换到生成的本地包。沿用现有安装方式，使用 DSH 插件管理器时可在上一步的同一终端执行以下命令。

```bash
dsh plugin --profile web add "file:$bridge"
dsh --profile web --dump-config | grep -E 'feishu-bot|deepmemory-qq'
```

检查 profile 中仅有一个飞书桥接实例，来源指向新包，仍保留原应用配置、`mode: agent`、会话策略和环境变量引用。若原插件通过自定义方式加载，应更换原引用，避免重复注册。部署脚本不会自动替换运行中的插件。升级飞书桥接时需重新确认身份字段，别用普通上游包静默覆盖。**本地包生成和运行时实测是两个独立步骤。**

## 运行验收

沿用原服务管理方式重启。若重启会中断当前 DSH 会话，先记录进度并准备备用管理入口。下面的 CLI 命令在记忆仓库目录执行。

1. 执行 `node cli.mjs status`。应仅有一个“QQ 深度记忆 · 日周月总结”任务，`scheduleStatus` 为 `active` 且 `scheduleConfirmed` 是本次启动后的确认时间（UTC）。旧的活动任务会更新整理提示词，已暂停的保持暂停。
2. 检查 `feishu`。`disabled` 表示无有效私聊 ID，`missing-open-id` 表示缺少合法的本人 Open ID，`configured` 仅表示配置齐全。用本人飞书私聊发送一条无敏感信息的偏好，确认 `verifiedFeishuInputs` 增加。用本人 QQ 私聊测试，观察 `byRole` 中本人和助手计数，另在客户端确认真实送达。
3. 在飞书说一个新偏好，确认 `node cli.mjs recent 关键词` 能查到。立即用同一人的 QQ 私聊询问，反向再测一次。可用 `node cli.mjs search 关键词` 区分 `recent`、`facts` 和 `reports`。不要把真实聊天原文贴进验收报告。
4. 用隔离样例验证群聊、子会话、其他账号、缺失或错误身份、重复投递均按预期处理。生产群聊不得检索或展示真实私人内容。没有可用的授权测试环境时注明未实测。
5. 等自然日结束后检查 `node cli.mjs reports day`、`facts` 和 `history`。日报完成后对应片段退出实时列表。周期内无稳定事实时事实数可能不变。首个自然周和月结束后分别检查 `reports week` 和 `reports month`。提前验证使用临时库，不向生产库注入模拟数据。
6. 刷新 DSH Web，从侧栏打开「记忆管理」。核对计数、最近采集时间、报告与任务状态，检查日历和筛选。对真实数据仅做只读验收。编辑、删除、备份恢复等写入流程可在隔离实例用[浏览器测试](development.md#运行测试)验证。
7. 进入「上下文管理」，检查桥接状态、实际工作目录和最近注入。用隔离消息验证轮换前后 ID 不同、原会话能回溯、忙碌或日报缺失时暂缓。分别记录桥接包测试和实际平台投递结果。

## 常见问题与回滚

出现采集、召回、报告或面板问题，请先按[故障排查](troubleshooting.md)核对计数和状态。仅需撤销记忆修改时可用[数据库快照](panel.md#备份与恢复)。下面的操作用于退回旧版服务。

回滚时先暂停调度并停止写入，保留当前数据副本。恢复升级前的版本、配置和桥接依赖，重启后检查原通道与任务。需要恢复数据库时要使用一致的整套备份，先处理备份之后的新记录。若退回只靠白名单授权的旧版本，请先关闭飞书记忆。首次安装要移除本插件可执行 `dsh plugin --profile web remove dsh-deepmemory-qq`，保留数据、QQ 和飞书通道配置。
