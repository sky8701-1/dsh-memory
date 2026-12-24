# 源码与测试

`dsh-deepmemory-qq` 0.4.0 服务端使用 Node.js 内置模块，Web 端使用 DSH 提供的 React。包名、`deepmemory-qq` 加载条目、`deepmemory-qq-writer` 预设 ID、`qq_memory_recall` 工具、原调度标题和数据目录保持兼容。旧版飞书白名单需要迁移，见[升级指南](deployment.md)。

## 数据路径

1. [lib/host.js](../lib/host.js) 读取配置并注册 DSH 回调。[lib/qq.js](../lib/qq.js) 统一校验两端来源，解析 QQ 外层 `tag` 或 `plain` 消息，核对本人 QQ 号、私聊目标和群聊类型。群聊只允许本人互动参与归档。
2. DSH 在组装提示词前通过 `agent/inbox/claimed` 通知本轮输入。插件按实际 Session 对象保存本轮私聊权限，提示词和工具共用判断。`user/message` 再次验证来源并记录。非本人输入、混合来源、会话切换以及回合边界不会沿用上一轮权限。子会话被排除。已持久化到 DSH 的上下文仍受 DSH 自身的访问控制约束。
3. `episodes` 保存原话，`qq_log` 保存日期、来源唯一键和回复关联。QQ 按会话类型、目标及消息编号去重，缺少编号时不按正文去重。飞书要求平台消息 ID，以平台、私聊 ID 和消息 ID 去重。助手回复有 DSH 消息 ID 时同样去重。关联在回合结束、会话关闭、插入其他输入或相隔超过 30 分钟时失效。时间、运行环境、指令和技能目录等元数据保留关联。
4. [lib/periods.js](../lib/periods.js) 在同一事务中给符合条件的新私聊输入建立 `recent_inputs` 索引，仅记录原话 ID、平台和时间。无旧数据回填。排除助手、群聊、命令和部分常见敏感模式。索引不承担脱敏或密钥检测责任。`realtime: false` 停止实时读写，保留归档。
5. 提示词只带入另一平台的最新 8 条有效片段和最多 8 条长期事实，关闭变量插值。长期事实按置顶优先、更新时间倒序排列。检索工具和 CLI 的 `search` 可跨平台查最近 48 小时内未归档的最多 8 个片段，每条 240 个字符，附平台与毫秒时间戳。`facts` 最多 15 条，`reports` 最多 5 条、每条 900 字。查询使用 SQLite 字符串匹配。`recent` 不属于已核验的长期事实。
6. [lib/task.js](../lib/task.js) 复用原日任务。整理预设仅在独立 `writer/` 目录挂载 `qq_memory_next` 和 `qq_memory_commit`。时间区间左闭右开，按结束日期排序，同日先日再周再月。分批中间结果写入 `pieces`，完整结果写入 `reports`，日报同步写入 `diary`。仅在最终日报事务中移除当天实时索引，提交失败会一并回滚。超过 48 小时即停止返回，旧索引在后续有效写入时清理。
7. `digest` 拒绝过期或重复提交。每项事实变更需要 `subject`、`value`、`day`、`quote`。日报引用须出现在当批本人原话中，周月引用要同时匹配当日日报和本人原话。核对失败整批回滚。`facts` 保留当前值，`revisions` 保存修订依据。[lib/store.js](../lib/store.js) 管理底层 SQLite、日记和索引，[lib/toolkit.js](../lib/toolkit.js) 处理 DSH 工具定义。

## Web 管理

1. [package.json](../package.json) 声明 Web 客户端和 `./client` 导出。[lib/client.js](../lib/client.js) 使用宿主模块加载器和 React，在 `sidebar.panellist` 注册入口，在 `main` 注册同 ID 视图。样式限定在面板内，原话作为文本渲染。无外部 CDN、构建步骤或独立监听端口。
2. [lib/panel.js](../lib/panel.js) 在 `connection.fetch` 注册精确路径 `POST /api/deepmemory-qq/panel`。访问控制依赖 DSH 对所有者连接的校验。插件检查来源、JSON 和专用请求头，解析前限制请求正文为 64 KiB，响应禁止缓存。面板操作未注册为模型工具。缺少连接服务时保留原聊天与 CLI 功能。
3. `schemaVersion` 升至 3，新增 `facts.category` 和 `facts.pinned`。[lib/management.js](../lib/management.js) 提供统计、日历、分类、报告、消息和修订查询。列表每页 12 条。编辑检查 `updated_at`，删除操作重新核对预览摘要。`revisions.source_id` 仅绑定唯一对应的本人原话，`subject_label` 保留当时的主题。旧记录按日期和原话匹配。
4. 联动删除在事务内清除引用消息、关联回复、对应日报与覆盖期间的周月报、日记和索引。清空 `pieces` 避免复用旧归纳。`memory_blocks` 记录来源键或规范化主题的摘要，用于阻止原消息重投和旧材料重新生成同主题。此机制不做语义去重。
5. 配置写入采用临时文件和原子替换，保留未知字段，保存后重建采集器和会话授权。手动整理检查任务目标、状态、到期材料与请求间隔。备份通过 [lib/snapshots.js](../lib/snapshots.js) 的 `VACUUM INTO` 创建。恢复仅接受固定目录下的普通快照文件，通过校验后保留回退副本、按表复制、重建全文索引。配置和调度确认信息独立于恢复流程。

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
# 可选，在独立的 DSH Web 实例上运行浏览器检查
node scripts/check-web.mjs "$(npm root -g)/@deepseek-ai/dsh"
```

`npm test` 不需要浏览器。运行 Web 检查需本机已安装 DSH、pnpm、可解析的 `playwright` 包和 Chromium。可用 `NODE_PATH` 指定 Playwright 所在的 `node_modules`，用 `MEMORY_TEST_BROWSER` 指定 Chrome 或 Edge 的可执行文件，用 `MEMORY_TEST_SCREENSHOTS` 指定测试截图输出目录。测试使用临时 `DSH_HOME` 和离线本地链接，仅在回环地址启动新进程。不要复用生产 profile。已验证环境为 Node.js 24.9.0、DSH 0.2.2-rc.5 和无头 Edge。

| 测试 | 覆盖范围 |
| --- | --- |
| [qq.test.mjs](../test/qq.test.mjs) | 双平台校验、重复投递、回复关联、分层权限、实时检索与退出、时间边界、汇总、任务升级、重启与回滚 |
| [cli.test.mjs](../test/cli.test.mjs) | 初始化、配置保留、状态输出、近期与关键词查询、桥接副本及不兼容版本拒绝 |
| [client.test.mjs](../test/client.test.mjs) | 宿主模块加载、侧栏与主页面注册匹配 |
| [panel.test.mjs](../test/panel.test.mjs) | 管理请求校验、筛选与分页、并发编辑、原话歧义、删除范围与索引、调度、配置冲突和快照恢复 |
| [check-web.mjs](../scripts/check-web.mjs) | 独立运行，检查匿名请求拒绝、真实侧栏、图表跳转、报告、历史、增删改查、设置、备份恢复和窄屏布局 |
| [store.test.mjs](../test/store.test.mjs) | 原始记录、事实、日记、统计与索引一致性 |
| [toolkit.test.mjs](../test/toolkit.test.mjs) | 参数约束、工具结构与结果渲染 |
| [check-dsh.mjs](../scripts/check-dsh.mjs) | 独立运行，使用本机 DSH 的 Cordis、Session、提示词及工具服务，以合成输入模拟收件事件，验证双向读取和撤权 |

测试使用内存数据库或临时目录，不读取生产聊天数据，不调用在线模型。Node.js 某些版本会提示 `node:sqlite` 是实验性功能。桥接版本变动时应先检查上游事件和会话格式。生产消息送达、在线模型、自然周期触发和桥接加载需要分别[验收](deployment.md#运行验收)。
