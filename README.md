# dsh-memory · v0.3.0

为 DeepSeek Harness（DSH）提供 QQ 与飞书共享的个人记忆。你在飞书私聊里说“周末想学吉他”，等消息被采集后，下一轮 QQ 私聊就能用到这条信息。日、周、月总结按计划运行，长期事实保留原话和修订历史。

**[部署与升级](docs/deployment.md) · [发给服务器 DSH 的提示词](docs/deploy-prompt.md) · [开发与测试](docs/development.md) · [版本记录](CHANGELOG.md)**

> **从 0.2.0 升级**　原 QQ 配置和数据库可以沿用。飞书需要同时配置私聊 ID、本人 Open ID，并让桥接插件传递身份信息。只有旧白名单时，飞书记忆的采集、注入和检索都会关闭。请先看[飞书适配步骤](docs/deployment.md#飞书适配)。

## 两种记忆何时可用

| 内容 | 来源与生效时间 | 使用方式 |
| --- | --- | --- |
| 近期私聊 | 通过校验的本人私聊文字，写入后立即可查 | 另一平台私聊自动带入最近 8 条，每条最多 240 个字符。可按关键词查询两端片段 |
| 长期事实 | 模型整理后，插件核验日期和本人原话 | 两端私聊自动带入最近更新的 8 条。相同主题保留修订历史 |
| 日报 | 每天整理前一自然日的已收录内容 | 关键词检索或 CLI 查看 |
| 周报、月报 | 周一整理上周日报，每月 1 日整理上月日报 | 月报直接使用自然月内的日报，避免跨月污染 |

近期私聊默认开启。当天的完整日报提交后，对应片段退出实时列表，未完成整理时最多显示 48 小时。近期片段不会直接改写长期事实。跨平台共享不需要额外的模型调用，也不会把消息主动转发给另一端。

## 会话范围

| 场景 | 写入 | 读取 |
| --- | --- | --- |
| 本人 QQ 私聊 | 本人消息和关联的模型回复 | 近期私聊、长期事实及总结 |
| 本人飞书私聊 | 白名单、发送者、单聊类型和消息 ID 全部通过校验后采集 | 同上 |
| QQ 群聊 | 仅采集 QQ 桥接插件交给 DSH 的本人互动，参与周期总结 | 禁止注入和检索 |
| 飞书群聊、其他账号、Web 输入、子会话 | 跳过 | 禁止注入和检索 |

群聊发言和模型回复不会进入实时列表。私聊中的命令、命中常见凭据规则的文字也会跳过实时共享。敏感信息识别有局限，原始对话仍可能包含明文，请勿发送密钥或验证码。

## 快速安装

以下示例适用于已有 NapCat / OneBot 11 和 `dsh-onebot-qq` 的 Linux 服务器。使用 DSH 服务账号和实际 profile，确保终端、服务的 `DSH_HOME` 一致。需要 Node.js ≥ 22.19（建议 24，含 SQLite 和 FTS5）、可用的 DSH 模型和定时任务服务。

```bash
git clone https://github.com/sky8701-1/dsh-memory.git
cd dsh-memory
npm test
```

首次安装可先启用 QQ。已有配置时跳过 `init`，已链接的仓库无需重复添加。

```bash
read -r -p '本人 QQ 号：' OWNER_QQ
node cli.mjs init "$OWNER_QQ"
dsh plugin --profile web add "link:$PWD"
dsh --profile web --dump-config | grep deepmemory-qq
```

需要飞书时按[部署指南](docs/deployment.md#飞书适配)配置桥接和身份。沿用原有方式重启服务，保留链接目录。不要启动第二个 QQ 或飞书实例。执行 `node cli.mjs status` 检查本次启动的调度确认时间和消息计数。

## 在服务器本地查看

```bash
node cli.mjs status           # 配置状态、调度、角色计数、已验证飞书输入数
node cli.mjs recent           # 尚未整理的近期私聊片段，可追加关键词
node cli.mjs search 吉他       # 同时查近期片段、长期事实和总结
node cli.mjs facts            # 当前长期事实
node cli.mjs history          # 修订记录及引用
node cli.mjs reports day      # day、week、month 或报告起始日期前缀
```

模型可在获准的私聊回合使用 `qq_memory_recall`。默认每天北京时间 02:00 统一处理到期周期，长对话分批，重启后检查遗漏。没有对话时不生成空报告。

## 数据与限制

- 数据默认位于 `~/.dsh/deepmemory-qq/`。设置 `DSH_HOME` 后使用该目录下的 `deepmemory-qq/`。旧版原话不会自动加入实时列表，已有事实和报告继续保留。安装前的外部聊天记录不会自动导入。
- 插件使用同一份 SQLite 数据库。双端必须连接同一 DSH 记忆实例。此版本提供关键词检索和 CLI，不含管理页面或向量检索。
- 模型可能看到明文历史资料。使用远程模型时，注入和整理素材会发给该提供方。限制对服务器、会话历史、备份及其他工具的访问。不要把私人会话绑定到公共频道。
- 模型生成回复不代表平台已送达。多人插话、复杂引用和媒体内容仍可能漏记或误配。事实的含义和主题归并取决于模型。

## 上游与许可

基于 [emo-bird/dsh-deepmemory](https://github.com/emo-bird/dsh-deepmemory/tree/e57a0d9b86a06de7fffe8c955a0622aa93f54e0b) 开发，保留 [MIT 许可证](LICENSE)。QQ 通道由 [dsh-onebot-qq](https://github.com/mario841859784/dsh-onebot) 提供。飞书适配针对 [@zyfgood/dsh-feishu-bot](https://github.com/zyfgood/dsh-feishu-bot) 0.9.0，生成的本地副本保留上游许可证。
