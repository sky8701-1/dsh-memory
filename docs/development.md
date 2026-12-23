# 源码与测试

本仓库对应插件 `dsh-deepmemory-qq` 0.2.0。运行时使用 Node.js 内置模块和 DSH 提供的服务，不需要单独构建前端或安装向量模型。

## 代码入口

| 文件 | 职责 |
| --- | --- |
| [cordis.patch.yml](../cordis.patch.yml) | 把插件加载到现有 profile。 |
| [lib/host.js](../lib/host.js) | 读取配置，订阅 DSH 事件，挂载私聊检索、整理预设及调度检查。 |
| [lib/qq.js](../lib/qq.js) | 解析 QQ 消息外层格式，核对账号和会话，关联模型回复。 |
| [lib/task.js](../lib/task.js) | 维护每日任务，定义整理模型的提示词与提交格式。 |
| [lib/periods.js](../lib/periods.js) | 按时区计算周期，选择待办、分批、核对证据并更新记忆。 |
| [lib/store.js](../lib/store.js) | 上游 SQLite 存储、日记、事实、会话片段和索引操作。 |
| [lib/toolkit.js](../lib/toolkit.js) | 将工具参数和输出定义转换为 DSH 接受的结构。 |
| [cli.mjs](../cli.mjs) | 初始化配置，显示状态、摘要、事实及历史。 |

## 从 QQ 消息到事实

1. `session/event` 收到 `user/message` 后，插件检查来源是否为 `plugin:dsh-onebot`。会话 ID 需匹配 `onebot-private-<QQ>` 或 `onebot-group-<群号>`，可附带会话轮换后缀。发送者从最外层 `tag` 或 `plain` 抬头提取。
2. 有消息编号时，插件使用会话类型、目标号和消息编号去重。`episodes` 保存正文，`qq_log` 保存日期、来源和回复关联。当前会话中的新输入会重置关联。回合结束、会话关闭或间隔超过 30 分钟后不再关联该条输入。
3. 到达调度时间，DSH 在单独的 `writer/` 目录创建使用 `deepmemory-qq-writer` 预设的会话。该会话调用 `qq_memory_next` 取最早到期的批次，调用 `qq_memory_commit` 交回摘要和候选事实。
4. 周期采用左闭右开区间。以结束日期排序，结束日期相同时先处理日，再处理周和月。中间结果写入 `pieces`，完整报告写入 `reports`，日报另存至 `diary`。批次摘要标识 `digest` 用于拒绝过期或重复提交。
5. 每个事实变更包含 `subject`、`value`、`day` 和 `quote`。日报引用必须匹配当前批次中的本人原话。周月引用还需同时匹配当日的日报和用户正文。若任一变更无法核对，整个批次回滚。当前事实保存在 `facts`，修订依据保存在 `revisions`。
6. 本人私聊可通过 `qq_memory_recall` 查询最多 15 条事实及 5 份报告节选。此版本的查询使用 SQLite 字符串匹配。即使底层存储支持向量，本入口也不执行向量检索。

## 运行测试

在仓库根目录执行以下任一命令。

```bash
npm test
node --test test/qq.test.mjs test/store.test.mjs test/toolkit.test.mjs
```

| 测试文件 | 覆盖范围 |
| --- | --- |
| [qq.test.mjs](../test/qq.test.mjs) | 身份与来源校验、重复消息、插话、群聊隔离、长文本分批、跨月与闰日、事实更新、事务回滚、模拟 DSH 调度和重启。 |
| [store.test.mjs](../test/store.test.mjs) | 存储、更新、删除、日记、统计和索引一致性。 |
| [toolkit.test.mjs](../test/toolkit.test.mjs) | 参数校验、工具定义和结果渲染。 |

测试使用临时目录或内存数据库，不依赖生产 QQ 账号。新版本的 QQ 插件若改变会话 ID 或消息抬头，应先增加对应正常与异常样例，再修改解析器。无法可靠识别来源时应跳过该条消息。

## 已验证范围

0.2.0 在 Node.js 24.9.0 上通过 35 项自动化测试。开发期间另用 `dsh-onebot-qq` 0.12.1 发布包的封装函数核对了 48 组样例，在 DSH 0.2.2-rc.5 隔离 Web 实例中检查了本地链接安装、任务注册、整理工具挂载和手工提交测试摘要。后两类检查不包含在 `npm test` 中。

真实 QQ 消息送达、生产服务权限、模型自主调用工具和自然周期触发仍需在目标服务器上[实际验收](deployment.md)。
