就地回退对话到任意更早的用户消息。同窗口内完成，不新建分支、不换窗口，可一并还原工作区文件。

## 使用

1. 在对话中找到要回退的那条用户消息，或输入 `/rewind`（或其别名 `/undo`）打开回退菜单。
2. **选中它。** 小浮层提供两种模式——「仅回退对话」或「回退对话和文件」。
3. 对话还原后，所选消息的原始提示词会回填到输入框，可重新发送或编辑。

**键盘操作**：候选列表与模式浮层均支持 ↑↓ 移动、Enter 确认、Esc 取消/返回。

## 配置项

**设置页**

| 显示名 | 配置项 | 默认值 | 说明 |
| --- | --- | --- | --- |
| 快照备份 | `fileCheckpointingEnabled` | 开启 | 关闭后不再创建新检查点 |
| 自动清理 | `autoCleanupEnabled` | 关闭 | 清理闲置会话的快照目录 |
| 不活跃时间（天） | `autoCleanupMaxAgeDays` | 30 | 闲置超过该天数的会话快照会被清理 |

**手动配置**

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `snapshotDir` | 默认快照目录 | 快照目录覆盖项 |
| `maxFileBytes` | `8388608`（8 MiB） | 单文件检查点上限 |
| `dshHome` | `$DSH_HOME`（未设置时 `~/.dsh`） | DSH 数据目录覆盖项 |
| `uiOwner` | `auto` | `self` 忽略其他插件的界面接管 |

## 数据存储

| 平台 | 路径 | 默认路径 |
| --- | --- | --- |
| Linux / macOS | `$DSH_HOME/rewind-snapshots/` | `~/.dsh/rewind-snapshots/` |
| Windows | `%DSH_HOME%\rewind-snapshots\` | `%USERPROFILE%\.dsh\rewind-snapshots\` |

## 仓库文档

| 文档 | 链接 |
| --- | --- |
| README | [README.zh.md](https://github.com/SiriLee/dsh-rewind/blob/main/README.zh.md) |
| 设计边界 | [boundaries.zh.md](https://github.com/SiriLee/dsh-rewind/blob/main/docs/boundaries.zh.md) |
| 安全模型 | [security-model.md](https://github.com/SiriLee/dsh-rewind/blob/main/docs/security-model.md) |
| 文件回退的追踪边界 | [tracking-boundary.zh.md](https://github.com/SiriLee/dsh-rewind/blob/main/docs/compat/tracking-boundary.zh.md) |
| 快照自动清理 | [snapshot-auto-cleanup.zh.md](https://github.com/SiriLee/dsh-rewind/blob/main/docs/snapshot-auto-cleanup.zh.md) |
