# 开发与测试

[返回知识库](README.md) · [记忆机制](memory.md) · [运行测试](#运行测试) · [提交前维护](#提交前维护)

服务端只用 Node.js 内置模块。Web 端使用 DSH 提供的 React，无需单独构建。包名 `dsh-deepmemory-qq` 和加载 ID `deepmemory-qq` 保留 QQ 初版命名，QQ 与飞书共用一个插件。名称、加载入口和数据目录需要兼顾已有链接安装。

## 数据路径

先按[记忆生命周期](memory.md)确定问题所在，再从下表查实现和回归测试。

| 要调整的行为 | 代码入口 | 重点验证 |
| --- | --- | --- |
| 插件注册和配置 | [包声明](../package.json)、[加载条目](../cordis.patch.yml)、[宿主](../lib/host.js) 的 `configAt`、`apply` | 服务账号、目录与旧配置兼容，修改配置后旧授权失效 |
| QQ 与飞书输入 | [qq.js](../lib/qq.js) 的 `input`、`privateAccess`、`recorder` | 关注收件和消息写入两个阶段，测试本人、他人、混合来源、群聊与子会话 |
| 近期检索与报告 | [periods.js](../lib/periods.js) 的 `append`、`prompt`、`recall`、`next`、`commit` | 跨日、时区、过期、分批、原话依据与事务回滚 |
| 调度与工具 | [task.js](../lib/task.js)、[toolkit.js](../lib/toolkit.js)、[host.js](../lib/host.js) | 复用原任务、保留暂停状态，整理工具只挂载到专用预设与目录 |
| 数据结构和恢复 | [store.js](../lib/store.js)、[periods.js](../lib/periods.js)、[snapshots.js](../lib/snapshots.js) | 升级旧库、重复打开、快照表清单、索引重建及恢复失败回滚 |
| 本地诊断与桥接适配 | [cli.mjs](../cli.mjs)、[feishu-adapter.js](../lib/feishu-adapter.js)、[bridge-routes.js](../lib/bridge-routes.js) | 状态输出脱敏、输入版本匹配、保留原包、恢复或替换映射 |
| 轮换与预算 | [context.js](../lib/context.js) 的 `route`、`open`、`prompt`、`observe` | 身份、日报、空闲与保存检查，预算裁剪、交接来源和用量 |

## Web 管理

[client.js](../lib/client.js) 在 `sidebar.panellist` 注册入口，在 `main` 注册相同 ID 的视图。页面通过 [panel.js](../lib/panel.js) 访问 `POST /api/deepmemory-qq/panel`。由 DSH 的 `connection.fetch` 精确路由验证所有者。插件检查请求来源、专用头和 JSON 类型，正文上限 64 KiB，响应禁止缓存。原话以文本渲染。缺少连接服务时聊天和 CLI 仍可工作。

| `action` | 实现与约束 |
| --- | --- |
| `overview`、`calendar`、`facts`、`reports`、`episodes`、`history` | [management.js](../lib/management.js) 使用参数绑定。列表每页 12 条，报告日期按覆盖区间筛选 |
| `save`、`previewDelete`、`delete` | 编辑核对 `updated_at`。删除重新核对预览摘要，在单个事务中更新记录、索引及关联内容 |
| `settings`、`configure` | 校验文件版本，用临时文件原子替换并保留未知字段，重建采集器及回合授权 |
| `context`、`configureContext` | 读取当前已识别私聊、策略与趋势。保存时校验字段、额度、文件版本，保留其他设置 |
| `rotate`、`compact` | 核对实时会话 ID。轮换需要已接入桥接，压缩需要空闲与宿主服务。操作与数据库恢复互斥 |
| `run` | 仅允许到期材料和目标匹配的活动任务，成功表示请求已提交 |
| `backup`、`restore` | [snapshots.js](../lib/snapshots.js) 用 `VACUUM INTO` 创建一致快照。恢复只接受指定目录的普通文件，检查身份与结构，先创建回退快照再复制数据和重建全文索引 |

面板操作不注册成模型工具。聊天回合授权和 Web 所有者权限需分别测试。面向使用者的操作步骤见[面板指南](panel.md)。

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

## 桥接与轮换

[副本生成器](../lib/feishu-adapter.js)检查指定包名、版本、普通文件和唯一替换位置，保留运行时、注册描述和许可证，移除开发脚本。QQ 0.12.1 输出 `0.12.1-memory.1`。飞书 0.9.0 在两个 agent 消息入口补充身份，另在正常投递前适配路由，输出 `0.9.0-memory.2`。运行时函数直接嵌入副本，不能引用插件模块的外部变量。升级上游时需核对文件清单、身份来源、会话命名、并发策略与关闭行为。

适配副本通过 Cordis 同步发出 `ctx.emit('deepmemory/route', ticket)`。票据包含 `channel`、`chatId`、`senderId` 和 QQ 的 `kind` 或飞书的 `chatType`、`messageId`。仅采信桥接结构化字段。收到 `cwd` 后用于创建会话。拿到旧句柄后，在实际投递前等待 `ticket.open(agent, blocked, replace)`，其中 `blocked` 核对桥接映射及忙碌状态，`replace` 更新桥接映射并返回同一私聊的新 agent。插件未加载或身份不符时按桥接原路径投递。详见[轮换条件](context.md#什么时候切换)。

## 运行测试

```bash
npm test
# 如果使用全局 npm 安装的 DSH，可另做本地集成检查
node scripts/check-dsh.mjs "$(npm root -g)/@deepseek-ai/dsh"
# 使用两份已核对来源的原版解包目录，脚本会加载其中的运行时代码
node scripts/check-bridges.mjs "$(npm root -g)/@deepseek-ai/dsh" "$QQ_PACKAGE" "$FEISHU_PACKAGE"
# 可选，在独立的 DSH Web 实例上运行浏览器检查
node scripts/check-web.mjs "$(npm root -g)/@deepseek-ai/dsh"
```

`npm test` 使用 Node.js 和 Git，不需要浏览器。运行 Web 检查还需本机已安装 DSH、pnpm、可解析的 `playwright` 包和 Chromium。可用 `NODE_PATH` 指定 Playwright 所在的 `node_modules`，用 `MEMORY_TEST_BROWSER` 指定 Chrome 或 Edge 的可执行文件，用 `MEMORY_TEST_SCREENSHOTS` 指定测试截图输出目录。测试使用临时 `DSH_HOME` 和离线本地链接，仅在回环地址启动新进程。不要复用生产 profile。已验证环境为 Node.js 24.9.0、DSH 0.2.2-rc.5 和无头 Edge。

| 测试 | 覆盖范围 |
| --- | --- |
| [qq.test.mjs](../test/qq.test.mjs) | 双平台校验、重复投递、回复关联、分层权限、实时检索与退出、时间边界、汇总、任务升级、重启与回滚 |
| [cli.test.mjs](../test/cli.test.mjs) | 初始化、配置保留、状态输出、近期与关键词查询、桥接副本及不兼容版本拒绝 |
| [client.test.mjs](../test/client.test.mjs) | 宿主模块加载、侧栏与主页面注册匹配 |
| [panel.test.mjs](../test/panel.test.mjs) | 管理请求校验、筛选与分页、并发编辑、原话歧义、删除范围与索引、调度、配置冲突和快照恢复 |
| [context.test.mjs](../test/context.test.mjs) | 跨日、历史和空闲轮换、待办、同会话摘要、身份与目录、预算、持久请求、保存失败和桥接恢复 |
| [check-bridges.mjs](../scripts/check-bridges.mjs) | 独立运行，临时生成两份副本，使用真实 QQ 会话表、飞书解析函数、DSH 会话服务和模拟 agent 句柄检查映射 |
| [check-web.mjs](../scripts/check-web.mjs) | 独立运行，检查匿名请求拒绝、真实侧栏、图表跳转、报告、历史、增删改查、设置、备份恢复和窄屏布局。临时桥接模拟本人私聊，验证安排与取消轮换、预算及平台设定保存 |
| [store.test.mjs](../test/store.test.mjs) | 原始记录、事实、日记、统计与索引一致性 |
| [toolkit.test.mjs](../test/toolkit.test.mjs) | 参数约束、工具结构与结果渲染 |
| [docs.test.mjs](../test/docs.test.mjs) | 知识库导航、仓库内链接和标题、版本和配置示例，以及临时 Git 仓库中的提交检查 |
| [check-dsh.mjs](../scripts/check-dsh.mjs) | 独立运行，使用本机 DSH 的 Cordis、Session、Token 计量、提示词及工具服务，验证双向读取、撤权、长消息轮换、历史为空、交接截短及目录分离。原生压缩使用固定离线摘要，检查替换后可见内容与估计用量 |

测试使用内存数据库或临时目录，不读取生产聊天数据，不调用在线模型。Node.js 某些版本会提示 `node:sqlite` 是实验性功能。桥接版本变动时应先检查上游事件和会话格式。生产消息送达、在线模型、自然周期触发和桥接加载需要分别[验收](deployment.md#运行验收)。

## 提交前维护

每次提交代码前，更新本次改动涉及的 `docs/` 知识页，和代码放在同一次提交中。优先修订原有主题，避免把同一条规则分散到多处。新主题需要从[知识库首页](README.md)直接可达。版本发布摘要另放在 [CHANGELOG](../CHANGELOG.md)。

| 改动 | 应保留的知识 |
| --- | --- |
| 采集、身份、召回、整理或存储 | [记忆机制](memory.md)中的触发条件、数据边界、升级影响以及原因 |
| 配置、通道或部署 | [部署指南](deployment.md)中的默认值、迁移和验收方法，有需要时同步[升级提示词](deploy-prompt.md) |
| 面板体验或数据维护 | [面板指南](panel.md)中的入口、操作结果和恢复办法 |
| 故障修复 | [故障排查](troubleshooting.md)中的症状、可观察信号和经验证的解决办法 |
| 重构、脚本或测试 | 本页的代码入口、设计约束或回归测试保护的场景 |

例如，调整近期片段的有效期时，要同时说明新上限、日报提前归档的影响和边界验证方法。只写“更新了召回代码”、提交号或日期，无法帮助下一位维护者判断行为。

### 启用本地检查

Git 的钩子配置只对当前仓库生效。每个新克隆的**开发副本**需要单独启用。先用 `git config --get core.hooksPath` 和 `git rev-parse --git-path hooks` 核对原设置。已有自定义钩子时，将本项目检查接入原流程，保留已有检查。没有自定义钩子时，在仓库根目录执行一次以下命令。

```bash
git config --local core.hooksPath .githooks
```

[pre-commit](../.githooks/pre-commit) 仅使用 Git 和 shell，读取本次提交的暂存区。源码、测试、脚本、钩子和项目配置的增删改名都要同时包含 `docs/` 下 Markdown 正文变动。未暂存的修改、仅改空白、仅删除或重命名页面不能通过。纯文档提交不会触发同步要求。钩子不会自动写文件或执行 `git add`。普通本地提交受该检查约束，未启用钩子的副本和网页端提交仍需自行遵守本项目的[维护约定](../AGENTS.md)。

### 提交前核对

1. 对照本次差异修订主题页，标明可验证的行为和适用范围。涉及用户入口、安装或发版时同步更新根目录说明。
2. 运行 `npm run docs:check` 检查知识库。该命令需要 Git，会在临时仓库验证钩子。`npm test` 包含这组检查以及插件测试。
3. 只暂存本次代码、测试和知识页。用 `git diff --cached -- docs` 和 `git diff --cached --check` 核对。若分批提交，逐批确认文档和代码对应。内容准确性需要作者核实，钩子仅检查是否有文本变化。
