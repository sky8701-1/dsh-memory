# 源码与测试

`dsh-deepmemory-qq` 0.3.0 使用 Node.js 内置模块。包名、`deepmemory-qq` 加载条目、`deepmemory-qq-writer` 预设 ID、`qq_memory_recall` 工具、原调度标题和数据目录保持兼容。旧版飞书白名单需要迁移，见[升级指南](deployment.md)。

## 数据路径

1. [lib/host.js](../lib/host.js) 读取配置并注册 DSH 回调。[lib/qq.js](../lib/qq.js) 统一校验两端来源，解析 QQ 外层 `tag` 或 `plain` 消息，核对本人 QQ 号、私聊目标和群聊类型。群聊只允许本人互动参与归档。
2. DSH 在组装提示词前通过 `agent/inbox/claimed` 通知本轮输入。插件按实际 Session 对象保存本轮私聊权限，提示词和工具共用判断。`user/message` 再次验证来源并记录。非本人输入、混合来源、会话切换以及回合边界不会沿用上一轮权限。子会话被排除。已持久化到 DSH 的上下文仍受 DSH 自身的访问控制约束。
3. `episodes` 保存原话，`qq_log` 保存日期、来源唯一键和回复关联。QQ 按会话类型、目标及消息编号去重，缺少编号时不按正文去重。飞书要求平台消息 ID，以平台、私聊 ID 和消息 ID 去重。助手回复有 DSH 消息 ID 时同样去重。关联在回合结束、会话关闭、插入其他输入或相隔超过 30 分钟时失效。时间、运行环境、指令和技能目录等元数据保留关联。
4. [lib/periods.js](../lib/periods.js) 在同一事务中给符合条件的新私聊输入建立 `recent_inputs` 索引，仅记录原话 ID、平台和时间。无旧数据回填。排除助手、群聊、命令和部分常见敏感模式。索引不承担脱敏或密钥检测责任。`realtime: false` 停止实时读写，保留归档。
5. 提示词只带入另一平台的最新 8 条有效片段和最近 8 条长期事实，关闭变量插值。检索工具和 CLI 的 `search` 可跨平台查最近 48 小时内未归档的最多 8 个片段，每条 240 个字符，附平台与毫秒时间戳。`facts` 最多 15 条，`reports` 最多 5 条、每条 900 字。查询使用 SQLite 字符串匹配。`recent` 不属于已核验的长期事实。
6. [lib/task.js](../lib/task.js) 复用原日任务。整理预设仅在独立 `writer/` 目录挂载 `qq_memory_next` 和 `qq_memory_commit`。时间区间左闭右开，按结束日期排序，同日先日再周再月。分批中间结果写入 `pieces`，完整结果写入 `reports`，日报同步写入 `diary`。仅在最终日报事务中移除当天实时索引，提交失败会一并回滚。超过 48 小时即停止返回，旧索引在后续有效写入时清理。
7. `digest` 拒绝过期或重复提交。每项事实变更需要 `subject`、`value`、`day`、`quote`。日报引用须出现在当批本人原话中，周月引用要同时匹配当日日报和本人原话。核对失败整批回滚。`facts` 保留当前值，`revisions` 保存修订依据。[lib/store.js](../lib/store.js) 管理底层 SQLite、日记和索引，[lib/toolkit.js](../lib/toolkit.js) 处理 DSH 工具定义。

## 飞书消息约定

接入专属 `feishu-oc_example-2fad5220` 会话时，普通输入和执行中的插话都要把可信 SDK 字段传给 `createUserMessage`。示例中的值只用于说明数据结构。

```js
createUserMessage({
  content: [{type: 'text', text}],
  source: {
    kind: 'user',
    feishu: {
      chatId: msg.chatId,
      chatType: msg.chatType,
      senderId: msg.senderId,
      messageId: msg.messageId
    }
  }
})
```

`chatId` 必须与会话 ID 中的 `oc_…` 和配置白名单同时匹配。`chatType` 必须为 `p2p`，`senderId` 必须与配置的应用内本人 Open ID 匹配，`messageId` 必须为有效的 `om_…`。禁止从正文解析身份。该设计信任部署者选择的 DSH 及桥接插件，不能防范同进程中能伪造来源或直接访问 SQLite 的其他插件。

[lib/feishu-adapter.js](../lib/feishu-adapter.js) 针对 `@zyfgood/dsh-feishu-bot` 0.9.0 发布包，在两个 agent 消息入口各替换一处。输出专用的 `0.9.0-memory.1` 包，保留运行时、注册描述和许可证，移除开发脚本，原始发布包不变。它不会连接飞书或安装服务。

## 运行测试

```bash
npm test
# 如果使用全局 npm 安装的 DSH，可另做本地集成检查
node scripts/check-dsh.mjs "$(npm root -g)/@deepseek-ai/dsh"
```

| 测试 | 覆盖范围 |
| --- | --- |
| [qq.test.mjs](../test/qq.test.mjs) | 双平台校验、重复投递、回复关联、分层权限、实时检索与退出、时间边界、汇总、任务升级、重启与回滚 |
| [cli.test.mjs](../test/cli.test.mjs) | 初始化、配置保留、状态输出、近期与关键词查询、桥接副本及不兼容版本拒绝 |
| [store.test.mjs](../test/store.test.mjs) | 原始记录、事实、日记、统计与索引一致性 |
| [toolkit.test.mjs](../test/toolkit.test.mjs) | 参数约束、工具结构与结果渲染 |
| [check-dsh.mjs](../scripts/check-dsh.mjs) | 独立运行，使用本机 DSH 的 Cordis、Session、提示词及工具服务，以合成输入模拟收件事件，验证双向读取和撤权 |

测试使用内存数据库或临时目录，不读取生产聊天数据，不调用在线模型。Node.js 某些版本会提示 `node:sqlite` 是实验性功能。桥接版本变动时应先检查上游事件和会话格式。生产消息送达、在线模型、自然周期触发和桥接加载需要分别[验收](deployment.md#运行验收)。
