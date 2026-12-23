# dsh-memory

为 **DeepSeek Harness（DSH）** 提供个人 QQ 对话记忆。插件从现有的 `dsh-onebot-qq` 会话中提取你与机器人的互动，生成中文日报、周报和月报，并用有原话依据的事实更新长期记忆库。

适合已经通过 NapCat / OneBot 11 接通 QQ 的 DSH 服务器。插件不另开 QQ 连接，也无需改动现有 QQ 插件。

**[部署与验收](docs/deployment.md) · [发给服务器 DSH 的部署提示词](docs/deploy-prompt.md) · [源码与测试](docs/development.md)**

## 能记住什么

| 场景 | 处理方式 |
| --- | --- |
| 你私聊机器人 | 保存本人消息和关联的模型回复。私聊可检索长期事实和历史总结。 |
| 你在群里和机器人互动 | 只采集由 QQ 插件交给 DSH、且外层发送者为指定 QQ 号的消息。 |
| 群友单独发言 | 跳过其消息，结束当前会话中上一条输入与后续回复的关联。 |
| 你更新了偏好 | 模型提取同一主题的新事实后，插件更新当前值并保留旧版本和原话。 |
| 在群里询问私人记忆 | 本插件不向群聊注入个人事实，检索工具也拒绝群聊请求。 |

例如，你先说“我平时喝咖啡”，几天后又说“我开始戒咖啡了”。如果模型将两条信息归到同一个主题，`facts` 就会显示新的偏好，`history` 里仍能查到变更依据。

## 快速安装

以下命令适用于 Linux / Bash，假设现有 DSH 使用 `web` profile。请用运行 DSH 的系统账号执行，并确认终端与服务使用同一 `DSH_HOME`。需要 Git、Node.js **22.19 或以上**（建议 24，含 `node:sqlite` 和 FTS5）、DSH 可用的默认模型与定时任务服务。

```bash
git clone https://github.com/sky8701-1/dsh-memory.git
cd dsh-memory
node --test test/*.mjs
```

测试通过后，填写**你自己的 QQ 号**，机器人账号不适用于此项。已有配置可跳过初始化。

```bash
read -r -p '本人 QQ 号：' OWNER_QQ
node cli.mjs init "$OWNER_QQ"
dsh plugin --profile web add "link:$PWD"
dsh --profile web --dump-config | grep deepmemory-qq
```

使用原有方式重启 DSH 服务，保留上面的仓库目录供 `link:` 加载。不要再启动第二个连接同一 NapCat 的实例。回到仓库目录检查状态。

```bash
node cli.mjs status
```

确认 `scheduleStatus` 为 `active`、`scheduleConfirmed` 为本次启动后的确认时间。向机器人发一条私聊并等它回复，重新检查 `byRole` 中的消息计数。**当天没有日报是正常现象**，插件只整理已结束的周期。

## 总结如何生成

默认按 `Asia/Shanghai` 时区在每天 **02:00** 运行一个 DSH 定时任务，统一处理所有到期的周期。

| 产物 | 何时生成 | 素材 |
| --- | --- | --- |
| 日报 | 次日 | 前一自然日收录的 QQ 对话 |
| 周报 | 每周一 | 上周一至周日的日报 |
| 月报 | 每月 1 日 | 上一自然月的日报，避免跨月周报混入其他月份 |
| 总体记忆库 | 每批摘要提交时 | 模型提取且通过本人原话校验的事实 |

没有对话的周期不会生成空报告。长对话分批汇总，已提交的批次可以复用。模型会在本人私聊中收到最近更新的最多 8 条事实，也可以通过 `qq_memory_recall` 按关键词查询。插件不会主动向 QQ 发送报告。

## 查看记忆

```bash
node cli.mjs status          # 计数、调度状态和当前待办
node cli.mjs reports day     # 日报，也可传 week 或 month
node cli.mjs reports 2026-12 # 按报告起始日期前缀筛选
node cli.mjs facts           # 当前长期事实
node cli.mjs history         # 事实修订记录与引用
node cli.mjs search 饮品      # 关键词查询
```

## 数据与限制

- 默认数据目录为 `~/.dsh/deepmemory-qq/`，设置了 `DSH_HOME` 时使用其下的 `deepmemory-qq/`。本分支使用独立 SQLite 库和 CLI，未包含上游网页侧栏及向量模型。安装前的对话不会自动导入。
- 原始对话、引用和整理会话可能含有明文。使用远程模型时，DSH 会把整理素材发送给模型提供方。请限制服务器文件、终端和会话管理权限，避免通过其他工具绕过本插件的访问限制。
- 回复来自 DSH 的模型消息事件，无法据此确认 NapCat 已送达。多人插话、复杂引用、合并转发和媒体消息可能漏记或误配。原话校验能检查引用是否存在，提取含义和主题归类仍取决于模型。

## 上游与许可

基于 [emo-bird/dsh-deepmemory 的 e57a0d9 版本](https://github.com/emo-bird/dsh-deepmemory/tree/e57a0d9b86a06de7fffe8c955a0622aa93f54e0b) 开发，复用了存储、工具定义和定时调度代码。QQ 通道由 [mario841859784/dsh-onebot](https://github.com/mario841859784/dsh-onebot) 独立提供。保留上游 [MIT 许可证](LICENSE)。
