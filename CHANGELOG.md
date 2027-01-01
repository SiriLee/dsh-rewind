# Changelog

All notable, user-visible changes, newest first. The entry format, the categories,
and the release steps are documented in
[docs/release/notes-template.md](docs/release/notes-template.md).

<!-- Release notes for v0.15.0 and earlier live in the GitHub Releases. -->

## [Unreleased]

> 适配 DSH `>=0.4.0-rc.1 <0.5.0-0`

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.30.4...vNEXT

## [0.30.4] - 2027-01-01

> 适配 DSH `>=0.4.0-rc.1 <0.5.0-0`

### 其他变更

- **在 DSH 中永久删除会话时，该会话的快照目录会一并删除。** DSH `0.4.1-alpha.2` 正式引入官方的会话删除功能，本版监听其删除事件，在删除会话时一并删除该会话的快照目录，不受快照自动清理开关影响；删除失败会按会话记录日志。（#142）@SiriLee
- **兼容性目标对齐 DSH `0.4.1-alpha.2`。** 审计目标与 `@deepseek-ai/*` 开发依赖升到 0.4.1-alpha.2；`engines.dsh` 与 peers 范围保持 `>=0.4.0-rc.1 <0.5.0-0` 不变。 @SiriLee

---

> DSH `>=0.4.0-rc.1 <0.5.0-0` supported

### Chores

- **Permanently deleting a session in DSH now removes that session's snapshot directory too.** DSH `0.4.1-alpha.2` introduced the official session-deletion feature; this release listens to its deletion event and removes the session's snapshot directory along with the session, regardless of the automatic snapshot cleanup switch, logging per-session failures. (#142) @SiriLee
- **Align the compatibility target with DSH `0.4.1-alpha.2`.** The audit target and the `@deepseek-ai/*` devDependencies move to 0.4.1-alpha.2; the `engines.dsh` and peer ranges stay `>=0.4.0-rc.1 <0.5.0-0`. @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.30.3...v0.30.4

## [0.30.3] - 2026-12-31

> 适配 DSH `>=0.4.0-rc.1 <0.5.0-0`

### 问题修复

- **回退后，模型上下文里不再多出一条空消息。** 早期 DSH 会拒绝空内容的 user 消息（#21），回退标记因此改用 `(empty message)` 占位文本；现在 DSH 改为在请求序列化前丢弃空内容消息，这个限制已不成立，标记改用空内容，不再作为一条占位 user 消息进入模型输入（#140）。旧日志中已记录的标记仍可识别。（#141）@SiriLee

---

> DSH `>=0.4.0-rc.1 <0.5.0-0` supported

### Bug Fixes

- **A rewind no longer adds an empty message to the model context.** Early DSH rejected user messages with empty content (#21), so the rewind marker carried an `(empty message)` placeholder text; DSH now drops empty-content messages before request serialization, so that limitation no longer holds and the marker carries empty content again, no longer reaching the model as a placeholder user message (#140). Markers already logged remain recognized. (#141) @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.30.2...v0.30.3

## [0.30.2] - 2026-12-30

> 适配 DSH `>=0.4.0-rc.1 <0.5.0-0`

### 问题修复

- **候选列表读取返回非 2xx 时不再遗留未消费的响应体。** `/rewind` 候选接口返回 404、401、500 等非 2xx 状态时，客户端现在会先取消响应体流再返回空结果，避免桌面端渲染进程因反复遗留未消费响应体而累积 `/dev/shm` 共享内存句柄、耗尽进程文件描述符上限。（#138）@xchrix

### 其他变更

- **兼容性目标对齐 DSH `0.4.1-alpha.1`。** 审计目标与 `@deepseek-ai/*` 开发依赖升到 0.4.1-alpha.1；`engines.dsh` 与 peers 范围保持 `>=0.4.0-rc.1 <0.5.0-0` 不变。 @SiriLee

---

> DSH `>=0.4.0-rc.1 <0.5.0-0` supported

### Bug Fixes

- **Cancel unread candidate response bodies on non-2xx responses.** When the `/rewind` candidates route returns a non-2xx status such as 404, 401, or 500, the client now cancels the response stream before returning no candidates, so unread bodies no longer accumulate `/dev/shm` shared-memory file descriptors in the desktop renderer toward its file-descriptor limit. (#138) @xchrix

### Chores

- **Align the compatibility target with DSH `0.4.1-alpha.1`.** The audit target and the `@deepseek-ai/*` devDependencies move to 0.4.1-alpha.1; the `engines.dsh` and peer ranges stay `>=0.4.0-rc.1 <0.5.0-0`. @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.30.1...v0.30.2

## [0.30.1] - 2026-12-28

> 适配 DSH `>=0.4.0-rc.1 <0.5.0-0`

### 问题修复

- **父目录被替换为指向祖先目录的链接时，回退不再写到工作区之外。** 被追踪文件的父目录不存在时，还原现在要求当前投影位置与捕获时记录的位置完全相等；父目录被换成指向工作区祖先的符号链接会以 `parent` 跳过并报告，修复了 GHSA-67px-g83w-4rv3 位置校验的遗漏。（GHSA-f5vp-j8xr-xx99）@SiriLee @zachariah-mithani

---

> DSH `>=0.4.0-rc.1 <0.5.0-0` supported

### Bug Fixes

- **A rewind no longer writes outside the workspace when a parent directory is replaced by a link to an ancestor.** For a missing parent chain, a restore now requires the current projected location to equal the recorded pin exactly; a parent folder swapped for a symlink to an ancestor of the workspace is skipped and reported as `parent`. This closes the gap left by the location check in GHSA-67px-g83w-4rv3. Tracked as GHSA-f5vp-j8xr-xx99. @SiriLee @zachariah-mithani

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.30.0...v0.30.1

## [0.30.0] - 2026-12-27

> 适配 DSH `>=0.4.0-rc.1 <0.5.0-0`

本版汇总了自 `v0.29.0` 以来的主要变更。

### 问题修复

- **被拒绝或失败的文件写入不再进入检查点。** 文件首次触碰的改动前状态只在宿主确认实际变更后提交，沙箱或其他策略拒绝、未实际落盘的写入不会生成可还原记录。（GHSA-25cq-78h3-3hjh；#132）@SiriLee @BlueGene89
- **side 会话支持回退，回退后正确回填输入框。** 此前 side 会话被排除在回退入口外；现在回退按钮与 `/rewind` 在 side 会话中照常可用，被撤回的文字与图片也会回到该会话的输入框（#130）。回退只影响该 side 会话自己的日志与模型上下文，父会话不变，文件还原仍作用于共享工作区。（#131）（#135）@SiriLee
- **非法 `seq` 按目标不存在处理。** 负数等非法 `seq` 返回 `target-missing`，不再落入内部错误。 @SiriLee
- **还原结果里的跳过与失败路径按路径排序。** 两项列表输出顺序稳定。 @SiriLee

### 其他变更

- **兼容性目标对齐 DSH `0.4.0-rc.1`。** `engines.dsh` 与 `@deepseek-ai/dsh-*` peers 改为 `>=0.4.0-rc.1 <0.5.0-0`，旧 0.4 alpha 宿主与 0.3.x 线宿主在加载阶段被拒绝。 @SiriLee
- **插件详情改为纯文本指南。** 详情文档改写为面向用户的文字指南，SVG 配图不再随包分发；README 中的预览图保留。 @SiriLee
- **检查点存储异常路径加固。** 只读文件产生的版本文件保持可写，自动清理可正常删除；需要丢弃不兼容存储时，删除失败会直接报错，不再继续。 @SiriLee

---

> DSH `>=0.4.0-rc.1 <0.5.0-0` supported

This release summarizes the main changes since `v0.29.0`.

### Bug Fixes

- **Denied or failed file writes no longer enter checkpoints.** A first-touch pre-touch state is committed only after the host reports the actual mutation; writes denied by the sandbox or otherwise not completed leave no restorable record. (GHSA-25cq-78h3-3hjh; #132) @SiriLee @BlueGene89
- **Side conversations now support rewind and refill the composer afterwards.** They were excluded from the rewind entries before; the rewind action and `/rewind` now work in a side conversation, and the withdrawn text and images return to its composer (#130). A rewind changes only that side conversation's own log and model context, leaving the parent untouched; file restore still operates on the shared workspace. (#131) (#135) @SiriLee
- **An invalid `seq` is reported as a missing target.** A negative or otherwise invalid `seq` returns `target-missing` instead of an internal error. @SiriLee
- **Skipped and failed restore paths are sorted by path.** Both lists now come out in a stable order. @SiriLee

### Chores

- **Align the compatibility target with DSH `0.4.0-rc.1`.** `engines.dsh` and the `@deepseek-ai/dsh-*` peers move to `>=0.4.0-rc.1 <0.5.0-0`, so older 0.4 alpha hosts and 0.3.x-line hosts are refused at load. @SiriLee
- **The plugin detail is now a text-only guide.** The detail documents are rewritten as user-facing text guides and the SVG previews are no longer shipped in the package; the README previews stay. @SiriLee
- **Hardened checkpoint store failure paths.** Version files copied from read-only sources stay writable, so automatic cleanup can delete them; when incompatible storage has to be discarded, a failed removal now surfaces an error instead of continuing. @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.29.0...v0.30.0

## [0.30.0-alpha.4] - 2026-12-25

> 适配 DSH `>=0.4.0-alpha.1 <0.5.0-0`（内测版）

### 问题修复

- **side 会话回退后正确回填输入框。** 此前 side 会话可以回退，但回填路径沿用了“只服务主视图会话”的旧判断，导致输入框里不会恢复被撤回的消息；现在 side 会话与其他会话一样回填文字和图片。（#135）@SiriLee

---

> DSH `>=0.4.0-alpha.1 <0.5.0-0` supported. Internal alpha.

### Bug Fixes

- **Side conversations now refill the composer after a rewind.** They could be rewound, but the refill path still used the old main-view-only gate, so the withdrawn message was not restored to the composer; the text and images now return to a side conversation's composer as they do for any other conversation. (#135) @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.30.0-alpha.3...v0.30.0-alpha.4

## [0.30.0-alpha.3] - 2026-12-24

> 适配 DSH `>=0.4.0-alpha.1 <0.5.0-0`（内测版）

### 问题修复

- **side 会话支持回退。** 此前 side 会话被排除在回退入口外；现在回退按钮与 `/rewind` 在 side 会话中与普通会话一致（#130），回退只影响该 side 会话自己的日志与模型上下文，父会话不变，文件还原仍作用于共享工作区。（#131）@SiriLee

---

> DSH `>=0.4.0-alpha.1 <0.5.0-0` supported. Internal alpha.

### Bug Fixes

- **Side conversations can be rewound.** They were excluded from the rewind entries before; the rewind action and `/rewind` now behave as in an ordinary conversation (#130), and a rewind changes only that side conversation's own log and model context, leaving the parent untouched; file restore still operates on the shared workspace. (#131) @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.30.0-alpha.2...v0.30.0-alpha.3

## [0.30.0-alpha.2] - 2026-12-24

> 适配 DSH `>=0.4.0-alpha.1 <0.5.0-0`（内测版）

### 问题修复

- **被拒绝或失败的文件写入不再进入检查点。** 文件首次触碰的改动前状态只在宿主确认实际变更后提交，沙箱或其他策略拒绝、未实际落盘的写入不会生成可还原记录。（GHSA-25cq-78h3-3hjh；#132）@SiriLee @BlueGene89

---

> DSH `>=0.4.0-alpha.1 <0.5.0-0` supported. Internal alpha.

### Bug Fixes

- **Denied or failed file writes no longer enter checkpoints.** A first-touch pre-touch state is committed only after the host reports the actual mutation; writes denied by the sandbox or otherwise not completed leave no restorable record. (GHSA-25cq-78h3-3hjh; #132) @SiriLee @BlueGene89

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.30.0-alpha.1...v0.30.0-alpha.2

## [0.30.0-alpha.1] - 2026-12-24

> 适配 DSH `>=0.4.0-alpha.1 <0.5.0-0`（内测版）

### 其他变更

- **兼容性目标对齐 DSH `0.4.0-alpha.1`。** `engines.dsh` 与 `@deepseek-ai/dsh-*` peers 改为 `>=0.4.0-alpha.1 <0.5.0-0`，0.3.x 线宿主在加载阶段被拒绝。 @SiriLee
- **插件详情改为纯文本指南。** 详情文档改写为面向用户的文字指南，SVG 配图不再随包分发；README 中的预览图保留。 @SiriLee

---

> DSH `>=0.4.0-alpha.1 <0.5.0-0` supported. Internal alpha.

### Chores

- **Align the compatibility target with DSH `0.4.0-alpha.1`.** `engines.dsh` and the `@deepseek-ai/dsh-*` peers move to `>=0.4.0-alpha.1 <0.5.0-0`, so 0.3.x-line hosts are refused at load. @SiriLee
- **The plugin detail is now a text-only guide.** The detail documents are rewritten as user-facing text guides and the SVG previews are no longer shipped in the package; the README previews stay. @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.29.0...v0.30.0-alpha.1

## [0.29.0] - 2026-12-19

> 适配 DSH `>=0.3.0-rc.1 <0.4.0-0`

### 体验优化

- **文件检查点使用 Rust 重构。** 检查点存储改由 Rust 原生核心实现，提升文件快照与还原的响应速度，降低文件扫描、first-touch 采集和批量恢复中的异步调度与运行时开销，并借助强类型与内存安全特性提升安全性和稳定性；磁盘格式仍为 v3，既有检查点无需迁移。（#128）@SiriLee

### 其他变更

- **兼容性目标对齐 DSH `0.3.0-rc.4`。** 审计目标与 `@deepseek-ai/*` 开发依赖升到 rc.4；本插件依赖的接口未变，`engines.dsh` 与 peers 范围保持 `>=0.3.0-rc.1 <0.4.0-0` 不变。 @SiriLee
- **检查点 addon 随包提供五个平台版本（对齐 DSH 官方平台范围）。** 覆盖 linux-x64 / linux-arm64（glibc 2.28+）、macos-x64 / macos-arm64（macOS 14+）与 win-x64；其他平台仍可正常回退对话，文件快照与还原会自动跳过。（#128）@SiriLee

---

> DSH `>=0.3.0-rc.1 <0.4.0-0` supported

### Improvements

- **File checkpoints are rebuilt in Rust.** The checkpoint store now runs on a Rust native core for faster file snapshots and restores, reducing async scheduling and runtime overhead in file scanning, first-touch capture and batch restore, while strong typing and memory safety improve security and stability; the v3 on-disk format is unchanged, so existing checkpoints need no migration. (#128) @SiriLee

### Chores

- **Align the compatibility target with DSH `0.3.0-rc.4`.** The audit target and the `@deepseek-ai/*` devDependencies move to rc.4; the interfaces this plugin depends on are unchanged, and the `engines.dsh` and peer ranges stay `>=0.3.0-rc.1 <0.4.0-0`. @SiriLee
- **The checkpoint addon ships builds for five platforms (aligned with DSH's official platform range).** Builds cover linux-x64 / linux-arm64 (glibc 2.28+), macos-x64 / macos-arm64 (macOS 14+) and win-x64; on other platforms conversation rewind keeps working and file snapshots/restore are skipped automatically. (#128) @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.28.1...v0.29.0

## [0.28.1] - 2026-12-17

> 适配 DSH `>=0.3.0-rc.1 <0.4.0-0`

### 问题修复

- **回退面板在后台探测返回后不再闪烁。** 此前“回退对话和文件”一项会在探测结果到达时被替换成提示框，整个步骤重建、面板高度跟着变化；现在这一项在任何状态下都保持挂载，只更新提示文案与禁用状态，状态提示固定为单行。 @SiriLee
- **没有检查点的目标不再按当前开关显示不同原因。** 此前 `fileCheckpointingEnabled` 为关时，缺少快照会显示“检查点已关闭”；该开关只影响之后的采集，现在原因固定为“此消息没有快照”。 @SiriLee

### 其他变更

- **兼容性目标对齐 DSH `0.3.0-rc.3`。** 审计目标与 `@deepseek-ai/*` 开发依赖升到 rc.3（途中经过 rc.2）；两个版本都未改动本插件依赖的接口，`engines.dsh` 与 peers 范围保持 `>=0.3.0-rc.1 <0.4.0-0` 不变。 @SiriLee

---

> DSH `>=0.3.0-rc.1 <0.4.0-0` supported

### Bug Fixes

- **The rewind panel no longer flickers when the background probe answers.** The "rewind conversation and files" entry used to be replaced by a note box once the probe answered, rebuilding the whole step and changing the panel height; the entry now stays mounted in every state, with only its hint and disabled flag updated, and the status hint is pinned to one line. @SiriLee
- **A target without a checkpoint no longer shows a different reason depending on the current switch.** When `fileCheckpointingEnabled` was off, a missing snapshot reported "checkpointing is off"; the switch only governs future captures, so the reason is now always "no snapshot for this message". @SiriLee

### Chores

- **Align the compatibility target with DSH `0.3.0-rc.3`.** The audit target and the `@deepseek-ai/*` devDependencies move to rc.3 (passing through rc.2); neither release changes an interface this plugin uses, and the `engines.dsh` and peer ranges stay `>=0.3.0-rc.1 <0.4.0-0`. @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.28.0...v0.28.1

## [0.28.0] - 2026-12-12

> 适配 DSH `>=0.3.0-rc.1 <0.4.0-0`

本版汇总了自 `v0.26.0` 以来的主要变更。

### 新增功能

- **v1 可以用 `messageId` 指定回退目标，用户消息的回退按钮改挂官方动作槽。** `/v1/preview` 与 `/v1/commit` 接受 `seq` 或 `messageId`（二选一），未知 id 返回 `target-missing`；持久化用户消息的回退按钮注册在 `conversation.chat.user-actions`，与 Copy 等官方动作同列，并可与其他插件贡献的用户消息动作共存。steering 行仍走 takeover，未读 steering 仍走 DOM 层。（#112）@SiriLee

### 问题修复

- **实验性远程环境中的文件编辑不再写入本机检查点。** `write` / `edit` / `apply_patch` 绑定到远端 environment 时跳过 first-touch 采集，文件回退只覆盖本机文件，避免把远端编辑按同名本地路径记录、回退时还原错文件。 @SiriLee
- **回退面板在 Firefox 与窄窗口中不再可能被裁出屏幕。** 定位改为按触发按钮与面板的实际尺寸计算：打开时选定上/下方向，滚动、缩放和面板尺寸变化时跟随触发按钮，并保持水平方向在窗口内；Firefox 专用的视口保护与 CSS anchor 依赖一并移除。（#114）@SiriLee
- **从官方用户消息槽打开面板时，目标文本不再短暂为空。** 点击时从会话 chat store 读取该用户消息的文本块并预先填充，缺失时回退到 preview 返回的文本。 @SiriLee
- **手机端回退后不再出现键盘已弹出、输入框却被遮住的状态。** 移动端不再自动聚焦输入框，遵循 DSH 的文本输入焦点策略，由用户点击唤起键盘；桌面端仍在回退后交还焦点。 @SiriLee
- **客户端 locale 命名空间改为 `dsh-rewind`，不再占用通用名 `rewind`。** 官方曾在 `0.3.0-alpha.1` 线提供 `@deepseek-ai/dsh-client-ui-rewind`（fork 式撤回）这一可选插件，与本插件共用该命名空间；该插件在 `0.3.0-rc.1` 已不再提供，本插件仍保持独立命名空间。 @SiriLee
- **user 行回退按钮跟随语言切换刷新。** 按钮注册声明了 locale 座位，切换语言时按钮文案即时更新。 @SiriLee
- **side 会话不再显示回退按钮。** 与 subagent 一样，side 会话被排除在回退入口之外；命令、user 行按钮和 steering takeover 共用该判断。 @SiriLee

### 其他变更

- **兼容性目标对齐 DSH `0.3.0-rc.1`。** `engines.dsh` 与 `@deepseek-ai/dsh-*` peers 改为 `>=0.3.0-rc.1 <0.4.0-0`，0.2.x 线宿主在加载阶段被拒绝；`tools/execute` 跟随 exec-host 重命名改为读取 `exec.host`，绑定远端执行宿主的写操作仍不会写入本机检查点。 @SiriLee

---

> DSH `>=0.3.0-rc.1 <0.4.0-0` supported

This release summarizes the main changes since `v0.26.0`.

### New Features

- **v1 can target a rewind by `messageId`, and the user-message action now seats in the official slot.** `/v1/preview` and `/v1/commit` accept exactly one of `seq` or `messageId`, and an unknown id returns `target-missing`; durable user rows register the button in `conversation.chat.user-actions`, alongside Copy and other user-message actions, so multiple plugins can contribute to the same row. Steering rows keep the takeover, and unread steering keeps its DOM layer. (#112) @SiriLee

### Bug Fixes

- **File edits made in an experimental remote environment no longer enter this machine's checkpoints.** A `write` / `edit` / `apply_patch` call bound to a remote environment skips first-touch capture, so file rewind covers local files only and cannot restore a local file from a remote edit that merely shared its path. @SiriLee
- **The rewind panel can no longer be clipped off-screen in Firefox or narrow windows.** Placement is calculated from the trigger and panel geometry: the open picks the above/below side, follows the trigger through scroll, resize and panel-size changes, and keeps the panel horizontally inside the window; the Firefox-specific viewport guard and the CSS anchor dependency are gone. (#114) @SiriLee
- **Opening the panel from the official user-message slot no longer leaves the target line briefly empty.** The click reads the message's text blocks from the session chat store and seeds the line before the popover opens, falling back to the preview text when the node is unavailable. @SiriLee
- **The composer no longer stays hidden under the keyboard after a rewind on phones.** Mobile leaves text-input focus to the user's tap, following DSH's text-input focus policy; desktop still returns focus after a rewind. @SiriLee
- **The client locale namespace moves to `dsh-rewind`, leaving the generic `rewind` name alone.** DSH offered `@deepseek-ai/dsh-client-ui-rewind` (fork-based retract) as an optional plugin for the `0.3.0-alpha.1` line, and it shared that namespace; the plugin is no longer offered in `0.3.0-rc.1`, and this one keeps a namespace of its own. @SiriLee
- **The user-row rewind action follows a live language switch.** The action declares the slot's locale seat, so its copy updates when the language changes. @SiriLee
- **Side conversations no longer show the rewind action.** Like subagents, side conversations are excluded from every rewind entry; the command, user-row action, and steering takeover share the check. @SiriLee

### Chores

- **Align the compatibility target with DSH `0.3.0-rc.1`.** `engines.dsh` and the `@deepseek-ai/dsh-*` peers move to `>=0.3.0-rc.1 <0.4.0-0`, so 0.2.x-line hosts are refused at load; first-touch capture follows the exec-host rename to `exec.host`, so writes bound to a remote execution host stay out of local checkpoints. @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.26.0...v0.28.0

## [0.28.0-alpha.1] - 2026-12-12

> 适配 DSH `>=0.3.0-alpha.1 <0.4.0-0`（内测版）

### 问题修复

- **手机端回退后不再出现键盘已弹出、输入框却被遮住的状态。** 移动端不再自动聚焦输入框，遵循 DSH 的文本输入焦点策略，由用户点击唤起键盘；桌面端仍在回退后交还焦点。 @SiriLee
- **不再与官方 `@deepseek-ai/dsh-client-ui-rewind` 的 locale 命名空间冲突。** 客户端 locale 命名空间从 `rewind` 改为 `dsh-rewind`；两者同时启用时，user 行会分别出现“原地回退”和“fork 撤回”两个入口。 @SiriLee
- **user 行回退按钮跟随语言切换刷新。** 按钮注册声明了 locale 座位，切换语言时按钮文案即时更新。 @SiriLee
- **side 会话不再显示回退按钮。** 与 subagent 一样，side 会话被排除在回退入口之外；命令、user 行按钮和 steering takeover 共用该判断。 @SiriLee

### 其他变更

- **兼容性目标对齐 DSH `0.3.0-alpha.1`。** `engines.dsh` 与 `@deepseek-ai/dsh-*` peers 改为 `>=0.3.0-alpha.1 <0.4.0-0`；`tools/execute` 跟随 exec-host 重命名改为读取 `exec.host`，绑定远端执行宿主的写操作仍不会写入本机检查点。 @SiriLee

---

> DSH `>=0.3.0-alpha.1 <0.4.0-0` supported. Internal alpha.

### Bug Fixes

- **The composer no longer stays hidden under the keyboard after a rewind on phones.** Mobile leaves text-input focus to the user's tap, following DSH's text-input focus policy; desktop still returns focus after a rewind. @SiriLee
- **No longer collides with the official `@deepseek-ai/dsh-client-ui-rewind` locale namespace.** The client locale namespace moves from `rewind` to `dsh-rewind`; with both enabled, a user row offers the in-place rewind and the fork-based retract side by side. @SiriLee
- **The user-row rewind action follows a live language switch.** The action declares the slot's locale seat, so its copy updates when the language changes. @SiriLee
- **Side conversations no longer show the rewind action.** Like subagents, side conversations are excluded from every rewind entry; the command, user-row action, and steering takeover share the check. @SiriLee

### Chores

- **Align the compatibility target with DSH `0.3.0-alpha.1`.** `engines.dsh` and the `@deepseek-ai/dsh-*` peers move to `>=0.3.0-alpha.1 <0.4.0-0`; first-touch capture follows the exec-host rename to `exec.host`, so writes bound to a remote execution host stay out of local checkpoints. @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.27.0-alpha.1...v0.28.0-alpha.1

## [0.27.0-alpha.1] - 2026-12-06

> 适配 DSH `>=0.2.3-alpha.4 <0.3.0-0`（内测版）

### 新增功能

- **v1 可以用 `messageId` 指定回退目标，用户消息的回退按钮改挂官方动作槽。** `/v1/preview` 与 `/v1/commit` 接受 `seq` 或 `messageId`（二选一），未知 id 返回 `target-missing`；持久化用户消息的回退按钮现在注册在 `conversation.chat.user-actions`，与 Copy 等官方动作同列，并可与其他插件贡献的用户消息动作共存。steering 行仍走 takeover，未读 steering 仍走 DOM 层。（#112）@SiriLee

### 问题修复

- **实验性远程环境中的文件编辑不再写入本机检查点。** `write` / `edit` / `apply_patch` 绑定到远端 environment 时跳过 first-touch 采集，文件回退只覆盖本机文件，避免把远端编辑按同名本地路径记录、回退时还原错文件。 @SiriLee
- **回退面板在 Firefox 与窄窗口中不再可能被裁出屏幕。** 定位改为按触发按钮与面板的实际尺寸计算：打开时选定上/下方向，滚动、缩放和面板尺寸变化时跟随触发按钮，并保持水平方向在窗口内；Firefox 专用的视口保护与 CSS anchor 依赖一并移除。（#114）@SiriLee
- **从官方用户消息槽打开面板时，目标文本不再短暂为空。** 点击时从会话 chat store 读取该用户消息的文本块并预先填充，缺失时回退到 preview 返回的文本。 @SiriLee

### 其他变更

- **兼容性目标对齐 DSH `0.2.3-alpha.4`。** 审计目标与 `@deepseek-ai/*` 开发依赖升到 0.2.3-alpha.4；`engines.dsh` 与 `@deepseek-ai/dsh-*` peers 下限改为 `>=0.2.3-alpha.4 <0.3.0-0`，旧宿主在加载阶段被拒绝。（#112）@SiriLee

---

> DSH `>=0.2.3-alpha.4 <0.3.0-0` supported. Internal alpha.

### New Features

- **v1 can target a rewind by `messageId`, and the user-message action now seats in the official slot.** `/v1/preview` and `/v1/commit` accept exactly one of `seq` or `messageId`, and an unknown id returns `target-missing`; durable user rows register the button in `conversation.chat.user-actions`, alongside Copy and other user-message actions, so multiple plugins can contribute to the same row. Steering rows keep the takeover, and unread steering keeps its DOM layer. (#112) @SiriLee

### Bug Fixes

- **File edits made in an experimental remote environment no longer enter this machine's checkpoints.** A `write` / `edit` / `apply_patch` call bound to a remote environment skips first-touch capture, so file rewind covers local files only and cannot restore a local file from a remote edit that merely shared its path. @SiriLee
- **The rewind panel can no longer be clipped off-screen in Firefox or narrow windows.** Placement is calculated from the trigger and panel geometry: the open picks the above/below side, follows the trigger through scroll, resize and panel-size changes, and keeps the panel horizontally inside the window; the Firefox-specific viewport guard and the CSS anchor dependency are gone. (#114) @SiriLee
- **Opening the panel from the official user-message slot no longer leaves the target line briefly empty.** The click reads the message's text blocks from the session chat store and seeds the line before the popover opens, falling back to the preview text when the node is unavailable. @SiriLee

### Chores

- **Align the compatibility target with DSH `0.2.3-alpha.4`.** The audit target and the `@deepseek-ai/*` devDependencies move to 0.2.3-alpha.4; the `engines.dsh` and `@deepseek-ai/dsh-*` peer floors move to `>=0.2.3-alpha.4 <0.3.0-0`, so older hosts are refused at load. (#112) @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.26.0...v0.27.0-alpha.1

## [0.26.0] - 2026-12-01

> 适配 DSH `>=0.2.2-rc.1 <0.3.0-0`

### 新增功能

- **第三方可以只接管消息行内的回退按钮，并打开引擎的完整面板。** `ctx.dshRewind.buttons.takeover()` 同步隐藏原生行内按钮并返回可释放的权限；自己的按钮通过 `buttons.open({ sessionId, seq, anchor })` 打开引擎面板，preview/commit/回填仍由引擎执行。`takeover()` 可选，不调用时只是新增一个入口；full claim、命令面、pending retract、可见性与配置不受影响。（#108）@SiriLee

---

> DSH `>=0.2.2-rc.1 <0.3.0-0` supported

### New Features

- **A third-party plugin can take over only the message row's rewind button and open the engine's full panel.** `ctx.dshRewind.buttons.takeover()` synchronously hides the native inline action and returns a releasable permission; the plugin's own button opens the engine panel with `buttons.open({ sessionId, seq, anchor })`, and the engine still runs preview/commit/refill. The takeover is optional (without it the button is an additional trigger), and the full claim, command face, pending retract, visibility and configuration are unaffected. (#108) @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.25.1...v0.26.0

## [0.25.1] - 2026-11-30

> 适配 DSH `>=0.2.2-rc.1 <0.3.0-0`

### 问题修复

- **回退等待会话空闲的时间不再超过客户端超时。** 引擎原先最多等 15 秒，而客户端 8 秒就放弃；一个慢但有效的回退可能在客户端已报传输失败后才在宿主完成，重试又撞上 `head-changed`。默认等待降到 5 秒，给规划、响应与文件还原留出余量。 @SiriLee
- **多视图页面里，回填不再找错会话的输入框。** 空草稿判断与 DOM 兜底原先取文档里的第一个输入框，可能读写到另一个会话；现在通过对话根节点的会话标记定位，回填、撤回、锚点与提示路径都使用已知的会话 id。 @SiriLee

---

> DSH `>=0.2.2-rc.1 <0.3.0-0` supported

### Bug Fixes

- **A rewind's wait for the session to go idle no longer outlasts the client's timeout.** The engine waited up to 15 seconds while the client gave up after 8, so a slow but valid rewind could finish on the host after the client had reported a transport failure, and a retry then hit `head-changed`. The default budget is now 5 seconds, leaving room for planning, the response and the file restore. @SiriLee
- **On a multi-view page the refill no longer picks another session's composer.** The empty-draft guard and the DOM fallback took the first input field in the document, so they could read or write another session's composer; the lookup now goes through the conversation root's session marker, and the refill, retract, anchor and hint paths carry the known session id. @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.25.0...v0.25.1

## [0.25.0] - 2026-11-28

> 适配 DSH `>=0.2.2-rc.1 <0.3.0-0`

### 新增功能

- **文件检查点现在也记录 `apply_patch` 的改动。** 之前只记录 Write / Edit 的单个文件路径，用 `apply_patch` 新建、修改、移动或删除的文件不在记录里，回退时无法还原；现在按补丁头解析每个受影响的路径（包括尚不存在的目标），回退能还原更新并删除新建的文件。 @SiriLee

### 其他变更

- **兼容性目标对齐 DSH `0.2.3-alpha.3`。** 审计目标与 `@deepseek-ai/*` 开发依赖升到 0.2.3-alpha.3，客户端工具链随之改用 React 19；`engines.dsh` 范围保持 `>=0.2.2-rc.1 <0.3.0-0` 不变。 @SiriLee
- **移除 `/snapshot-auto-cleanup` 命令及其手动清理入口。** 这是一条低频的手动触发渠道，却需要宿主侧的命令注册、参数解析、宿主文案和配置写入；移除后清理只保留自动路径，缩小宿主侧侵入面、减少维护面。需要调整清理行为时，直接在插件设置卡片或配置文件中修改开关与过期天数；要清理某个会话的快照，停止宿主后删除默认位于 `<dsh home>/rewind-snapshots/` 下的对应会话目录即可。（#104）@SiriLee
- **移除自动清理的 24 小时节流配置与 `snapshot-cleanup-last-sweep.json` 状态文件。** 自动清理改为每次插件挂载后的第一次会话活动检查一次，并直接按失活天数清理，跨重启不再依赖磁盘计时；`autoSweepIntervalMs` 字段被移除（旧配置中的该字段会被忽略），旧的 `<dsh home>/snapshot-cleanup-last-sweep.json` 不再写入，可手动删除。（#104）@SiriLee

---

> DSH `>=0.2.2-rc.1 <0.3.0-0` supported

### New Features

- **File checkpoints now record `apply_patch` mutations too.** Only Write and Edit single-file paths were recorded before, so files created, updated, moved or deleted by `apply_patch` were missing from the record and could not be restored by a rewind; the plugin now parses each affected path from the patch headers (including destinations that do not exist yet), so a rewind restores the updates and deletes what was created. @SiriLee

### Chores

- **Align the compatibility target with DSH `0.2.3-alpha.3`.** The audit target and the `@deepseek-ai/*` devDependencies move to 0.2.3-alpha.3, and the client toolchain adopts React 19; the `engines.dsh` range stays `>=0.2.2-rc.1 <0.3.0-0`. @SiriLee
- **Remove the `/snapshot-auto-cleanup` command and its manual cleanup entry.** The command was a low-frequency manual trigger that required host-side command registration, argument parsing, localized messages and config writes; removing it leaves the automatic path as the only cleanup surface, narrowing the host-side footprint and reducing maintenance. To adjust cleanup, edit the switch and cutoff in the plugin settings card or profile config; to clear a specific session's snapshots, stop the host and delete that session's directory under the default `<dsh home>/rewind-snapshots/` store. (#104) @SiriLee
- **Remove the automatic cleanup's 24-hour throttle config and its `snapshot-cleanup-last-sweep.json` state file.** Cleanup now runs once per plugin mount, on the first session activity, and sweeps directly by idle days, so restarts no longer depend on an on-disk timer. `autoSweepIntervalMs` is retired (an old config's value is ignored), the old `<dsh home>/snapshot-cleanup-last-sweep.json` is no longer written and can be deleted manually. (#104) @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.24.1...v0.25.0

## [0.24.1] - 2026-11-24

> 适配 DSH `>=0.2.2-rc.1 <0.3.0-0`

### 问题修复

- **读到宿主同名命令时，只让出冲突的那一条，`/` 面板不再整体失效（#102）。** DSH 把客户端命令与宿主同名视为致命错误，一处冲突会丢掉整条 `/` 命令来源。本版在打开主视图会话或切换 agent preset 时读取宿主目录，按名字让位：宿主占用 `/rewind` 就让出 `/rewind`，`/undo` 与其余命令照常；宿主行照常显示，带参调用仍由宿主处理。读取失败或结果过期时沿用上次判断。 @SiriLee

---

> DSH `>=0.2.2-rc.1 <0.3.0-0` supported

### Bug Fixes

- **When the host catalog reports a same-name command, only that command yields; the `/` panel no longer disappears as a whole (#102).** DSH treats a client command that shares a host name as fatal, so one collision drops the entire `/` command source. This release reads the host catalog when the main-view session opens or its agent preset changes and yields per name: when the host owns `/rewind`, only `/rewind` is hidden, `/undo` and the rest keep working, and the host row remains with its argument-taking invocations still handled by the host. A failed or superseded read keeps the previous decision. @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.24.0...v0.24.1

## [0.24.0] - 2026-11-23

> 适配 DSH `>=0.2.2-rc.1 <0.3.0-0`

### 新增功能

- **其他插件可以新增、接管或隐藏回退命令。** 接管方可以加入自己的命令、替换 `/rewind` 与 `/undo`，或把这两条命令隐藏；接管结束时恢复为本插件的命令。文档已同步。（#101）@slev-agent @SiriLee

### 其他变更

- **`/rewind`、`/undo` 改由客户端注册。** 宿主现在只注册 `/snapshot-auto-cleanup`；`rewind` 这个名字不再由本插件独占。（#101）@slev-agent @SiriLee
- **兼容性目标对齐 DSH `0.2.3-alpha.2`。** 审计目标与 `@deepseek-ai/*` 开发依赖升到 `0.2.3-alpha.2`，本插件依赖的接口未变；`engines.dsh` 范围保持 `>=0.2.2-rc.1 <0.3.0-0` 不变。 @SiriLee
- **移除插件自带的 Node 下限。** 运行所需的 Node 版本改由 DSH 声明，插件不再单独限制。 @SiriLee

---

> DSH `>=0.2.2-rc.1 <0.3.0-0` supported

### New Features

- **Another plugin can add, take over, or hide the rewind commands.** The claimant can add its own commands, replace `/rewind` and `/undo`, or hide those two; ending the takeover restores this plugin's commands. The docs are updated. (#101) @slev-agent @SiriLee

### Chores

- **`/rewind` and `/undo` are registered by the client half now.** The host registers only `/snapshot-auto-cleanup`, and the `rewind` name is no longer exclusive to this plugin. (#101) @slev-agent @SiriLee
- **Align the compatibility target with DSH `0.2.3-alpha.2`.** The audit target and the `@deepseek-ai/*` devDependencies move to `0.2.3-alpha.2`; the interfaces this plugin depends on are unchanged, and the `engines.dsh` range stays `>=0.2.2-rc.1 <0.3.0-0`. @SiriLee
- **The plugin's own Node floor is gone.** The Node version is declared by DSH, so the plugin no longer restricts it separately. @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.23.0...v0.24.0

## [0.23.0] - 2026-11-21

> 适配 DSH `>=0.2.2-rc.1 <0.3.0-0`

### 新增功能

- **插件公开发布 v1 引擎契约，其他插件或界面可以按同一套路由驱动回退。** `GET /api/dsh-rewind/v1/health`、`POST /api/dsh-rewind/v1/preview`、`POST /api/dsh-rewind/v1/commit` 三个操作，`conversation` 与 `files` 两种效果可分别组合，错误码固定、只在主版本内兼容；契约与接入指南在仓库 `docs/contracts/` 下，不随包分发。本插件自己的按钮、命令与面板是它的第一个调用方。（#99）@slev-agent @SiriLee

### 其他变更

- **兼容性目标对齐 DSH `0.2.2-rc.5`。** 审计目标与 `@deepseek-ai/*` 开发依赖升到 rc.5（rc.4 对本插件只涉及版本号，rc.5 只改网页搜索默认），`engines.dsh` 范围保持 `>=0.2.2-rc.1 <0.3.0-0` 不变。 @SiriLee
- **两处防御性加固。** 回退要撤回的文字与图片改为在回退执行前取好，不再依赖执行之后的那次读取；`/rewind` 的命令装饰被其他插件占用时只损失该提示，客户端其余部分照常装配。（#95）（#97）@abworks-dev

---

> DSH `>=0.2.2-rc.1 <0.3.0-0` supported

### New Features

- **The plugin now publishes a v1 engine contract, so other plugins or UIs can drive a rewind over the same routes.** `GET /api/dsh-rewind/v1/health`, `POST /api/dsh-rewind/v1/preview` and `POST /api/dsh-rewind/v1/commit` cover the `conversation` and `files` effects independently, with a fixed code set and compatibility only within the major version; the contract and its integration guide live under `docs/contracts/` and are not shipped in the tarball. The plugin's own button, commands and panel are its first caller. (#99) @slev-agent @SiriLee

### Chores

- **Align the compatibility target with DSH `0.2.2-rc.5`.** The audit target and the `@deepseek-ai/*` devDependencies move to rc.5 (rc.4 was a version-only release for this plugin, rc.5 only changes the web search default); the `engines.dsh` range stays `>=0.2.2-rc.1 <0.3.0-0`. @SiriLee
- **Two defensive hardenings.** The text and images a rewind withdraws are captured before it runs instead of relying on the read that follows, and a `/rewind` command decoration taken by another plugin costs only that popup instead of aborting the client assembly. (#95) (#97) @abworks-dev

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.22.2...v0.23.0

## [0.22.2] - 2026-11-14

> 适配 DSH `>=0.2.2-rc.1 <0.3.0-0`

### 问题修复

- **Firefox 上回退面板不再被画到视口外。** Firefox 把面板的锚点按消息滚动区的内容坐标解析，滚动之后面板会落到屏幕外；本版在 Firefox 上检测到面板已出视口时，改用触发点位置兜底，其余情况不介入。兜底后的面板不再跟随滚动与缩放，等 Firefox 或宿主修好后移除。 @SiriLee

### 其他变更

- **兼容性目标对齐 DSH `0.2.2-rc.3`。** 兼容性审计目标升至 rc.3，rc.3 未改动本插件依赖的接口；`engines.dsh` 范围保持 `>=0.2.2-rc.1 <0.3.0-0` 不变。 @SiriLee

---

> DSH `>=0.2.2-rc.1 <0.3.0-0` supported

### Bug Fixes

- **The rewind panel is no longer painted outside the viewport on Firefox.** Firefox resolves the panel's anchor in the message scroller's content space, so after scrolling the panel lands off-screen; on Firefox this release falls back to the trigger's rect when the official CSS has already put the panel out of the viewport, and otherwise does nothing. A pinned panel no longer follows scroll or zoom, and the fallback is removed once Firefox or the host is fixed. @SiriLee

### Chores

- **Align the compatibility target with DSH `0.2.2-rc.3`.** The compatibility audit target moves to rc.3, which does not touch the interfaces this plugin depends on; the `engines.dsh` range stays `>=0.2.2-rc.1 <0.3.0-0`. @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.22.1...v0.22.2

## [0.22.1] - 2026-11-12

> 适配 DSH `>=0.2.2-rc.1 <0.3.0-0`

### 体验优化

- **回退面板改用与宿主统计面板相同的 CSS 锚点定位。** 面板随触发点在滚动、缩放和内容重排时移动，不再由脚本夹在视口边缘；需要浏览器支持 CSS Anchor Positioning（DSH 0.2.2 官方 UI 使用同一机制）。 @SiriLee

### 其他变更

- **兼容性目标对齐 DSH `0.2.2-rc.2`。** 兼容性审计目标升至 rc.2；`engines.dsh` 范围保持 `>=0.2.2-rc.1 <0.3.0-0` 不变。 @SiriLee

---

> DSH `>=0.2.2-rc.1 <0.3.0-0` supported

### Improvements

- **The rewind panel now uses the same CSS anchor positioning as the host stat dialog.** It follows its trigger through scrolling, zooming, and content reflow instead of being clamped to the viewport edge; this requires browser support for CSS Anchor Positioning, the mechanism the official DSH 0.2.2 UI uses. @SiriLee

### Chores

- **Align the compatibility target with DSH `0.2.2-rc.2`.** The compatibility audit target moves to rc.2; the `engines.dsh` range stays `>=0.2.2-rc.1 <0.3.0-0`. @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.22.0...v0.22.1

## [0.22.0] - 2026-11-11

> 适配 DSH `>=0.2.2-rc.1 <0.3.0-0`

### 新增功能

- **文件检查点改为按用户消息的 checkpoint 机制。** 每条用户消息（含中途插话）一张稠密检查点，记录当时每个已跟踪文件的状态；外部修改在下一个消息边界进入记录。「不变不存」只针对实际备份：未变的文件仍保留记录，只复用版本、不写新副本；每个会话保留最新 100 张检查点。（#87）@slev-agent @SiriLee

### 问题修复

- **回退与写前备份不再留下多余状态。** 回退直接取目标消息自己的行；目标之后才被追踪的文件用首次触碰前的状态兜底，不再向更晚的消息找。写前备份只在文件尚未被记录时执行，已跟踪文件的编辑不再产生没有消费者的额外副本（#85）。（#87）@slev-agent @SiriLee

### 体验优化

- **回退结果更明确。** 目标没有文件检查点时明确报告；每个被跳过的路径（超限、符号/硬链接、父目录被重指、没有记录行）都带原因逐项列出。（#87）@slev-agent @SiriLee

### 其他变更

- **升级与还原行为有变。** 旧快照不再读取或迁移；旧会话的文件回退历史不可用，旧数据会随会话目录的既有清理一并移除，不需要单独处理。`dedup` / `maxAnchorGroups` 旧配置照常加载但被忽略。还原不再提供回滚、续做或撤销；每个文件原子替换，整轮非事务，崩溃后重跑同一回退收敛。（#87）@slev-agent @SiriLee

---

> DSH `>=0.2.2-rc.1 <0.3.0-0` supported

### New Features

- **File checkpoints now use the per-user-message checkpoint model.** Each user message (steering included) gets one dense checkpoint of every tracked file's state; external changes enter the record at the next message boundary. "Store only on change" applies to the actual backup: an unchanged file keeps its record and only reuses the version, without a new copy; each session keeps the newest 100 checkpoints. (`#87`) @slev-agent @SiriLee

### Bug Fixes

- **Rewind and the pre-write backup no longer leave redundant state.** A rewind takes the target message's own row and no longer looks forward to a later message; a path tracked later falls back to its pre-touch state. The pre-write backup runs only for a file that is not recorded yet, so editing a tracked file no longer creates an extra copy with no consumer (#85). (`#87`) @slev-agent @SiriLee

### Improvements

- **Rewind results are more explicit.** A target with no file checkpoint is reported; every skipped path (over the cap, symlink/hard link, repointed parent, no recorded row) is listed with its reason. (`#87`) @slev-agent @SiriLee

### Chores

- **Upgrade and restore behavior changed.** Old snapshots are no longer read or migrated; file-rewind history for old sessions is unavailable, and the old data is removed with the rest of the session directory by the existing cleanup, with no separate migration. An old settings document carrying `dedup` or `maxAnchorGroups` still loads, but the fields are ignored. Restore no longer offers rollback, resume or undo: each file is replaced atomically, but the pass is not a cross-file transaction, and rerunning the same rewind converges after a crash. (`#87`) @slev-agent @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.21.2...v0.22.0

## [0.21.2] - 2026-11-07

> 适配 DSH `>=0.2.2-rc.1 <0.3.0-0`

### 问题修复

- **回退按钮的消息行接管不再替换其他插件包装渲染器的身份。** 接管只装饰默认优先级的官方行；包装器仍可委派到官方行，回退按钮照常出现。该问题在同时启用 dsh-baton-host 时被发现：此前替换其包装器身份会让委派递归，导致页面卡死并耗尽渲染进程内存，现在不再发生。缺少消息来源子插槽的转发行会降级为空，而不是抛错。（#83）@FUFUTPR

---

> DSH `>=0.2.2-rc.1 <0.3.0-0` supported

### Bug Fixes

- **The rewind action's row takeover no longer replaces the identity of a wrapper renderer owned by another plugin.** It decorates only the default-priority shipped row; a wrapper can still delegate to the shipped row and carry the rewind action. The issue surfaced with dsh-baton-host: replacing its wrapper identity made the delegation recurse, freezing the page and exhausting the renderer process; that no longer happens. A forwarded row without the message-source child seat degrades to empty instead of throwing. (#83) @FUFUTPR

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.21.1...v0.21.2

## [0.21.1] - 2026-11-07

> 适配 DSH `>=0.2.2-rc.1 <0.3.0-0`

### 问题修复

- **还原被约束在记录的位置内。** 位置在捕获时确定：目录已不存在时，记下它本该解析到的位置（最近仍存在的祖先加缺失段），模型之后把目录换成符号链接也无法冒充该位置；规划与执行两层都要求末段仍是单个普通文件，符号链接、硬链接、FIFO 与设备一律跳过并报告。无法映射到本机路径的文件系统后端（如远程后端）不再捕获，避免回退删除本机同名文件。该问题由安全公告 GHSA-67px-g83w-4rv3 跟踪。（#79）@SiriLee @ADCDS

---

> DSH `>=0.2.2-rc.1 <0.3.0-0` supported

### Bug Fixes

- **A restore now stays inside the location it recorded.** The location is fixed when the file is captured — a directory that is already gone pins where it would have resolved (nearest surviving ancestor plus the missing segments), so a directory later swapped for a symlink cannot pass as that location — and both planning and the apply pass require the final component to still be one regular file (a symlink, hard link, FIFO or device is skipped and reported). A filesystem backend that cannot name a path on the host, such as a remote one, is no longer captured, so a rewind cannot delete a same-named host file. Tracked as GHSA-67px-g83w-4rv3. (#79) @SiriLee @ADCDS

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.21.0...v0.21.1

## [0.21.0] - 2026-11-05

> 适配 DSH `>=0.2.2-rc.1 <0.3.0-0`

### 体验优化

- **已发送消息的回退按钮与复制按钮从结构上并列。** ↶ 现在是官方消息操作行里的普通 React 子节点（与 Copy 同级），随行出现、隐藏与卸载；插件不再靠 DOM 扫描、观察或逐次重查来挂载和维持它，界面其他部分不受影响，位置、尺寸与悬停行为保持不变。这回应了 #75 指出的挂载点问题。（#77）@SiriLee @MWGE22629

---

> DSH `>=0.2.2-rc.1 <0.3.0-0` supported

### Improvements

- **The rewind action on a sent message now sits beside Copy by construction.** The ↶ is an ordinary React child of the official actions row — a sibling of Copy, mounted, hidden and unmounted with it — so the plugin no longer needs a DOM scan, observer or per-change re-query to mount or maintain it; the rest of the UI pays nothing, and position, size and hover behavior are unchanged. This addresses the mount-point problem raised in #75. (#77) @SiriLee @MWGE22629

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.20.0...v0.21.0

## [0.20.0] - 2026-11-04

> 适配 DSH `>=0.2.2-rc.1 <0.3.0-0`

本版汇总了自 `v0.19.1` 以来的主要变更。

### 问题修复

- **图片回填适配 DSH 0.2.2。** 撤回带图消息时按宿主校验的完整图片引用读取，图片在进入输入框时上传，不再因引用校验而丢失。 @SiriLee
- **撤回未读插话时，插话自己的图片也会回到输入框。** 此前只回填文字，重发会丢掉图片；沿用已读消息的图片回填通道。 (#68) @slev-agent @SiriLee
- **Windows 上回退中断后不再丢失恢复记录。** 快照引用统一为正斜杠分隔，恢复日志、去重链接和清理时的引用校验不再因反斜杠失败。 (#70) @slev-agent @SiriLee
- **回退的读取改走精确 `/api` 路由。** 0.2.2 线的通用 Connection RPC 通道无法从插件作用域挂载路由，影响预览与候选查询会落回 SPA 回退（HTTP 405）；本版改用 `/api/dsh-rewind/preview` 与 `/api/dsh-rewind/candidates`，读取不再依赖该通道。 (#74) @slev-agent @SiriLee

### 体验优化

- **插件页新增功能配图。** 详情区用中英各一张 SVG 配图展示核心操作，配置卡紧随其后。 @SiriLee
- **新增西班牙语、法语、德语、俄语、巴西葡萄牙语界面。** 跟随 DSH 上游支持的语言；原有的日语译文自然生效，无需额外安装语言包。宿主命令文案、客户端弹层与设置卡、插件卡片元数据都跟随宿主语言；详情配图仍为中英双语，其他语言回退英文图。译文由 AI 生成，欢迎母语者更正。 (#63) @SiriLee

### 其他变更

- **适配 DSH `0.2.2` 线（当前 `0.2.2-rc.1`）。** 最低 Node.js 提升到 24.9；声明只覆盖 `>=0.2.2-rc.1 <0.3.0-0`，`0.2.1-rc.x`（此前的最新线）与 `0.2.2-alpha.*` 都会被启动校验整包跳过；还在旧线上的用户请继续用 `0.19.2`。 @SiriLee

---

> DSH `>=0.2.2-rc.1 <0.3.0-0` supported.

This release summarizes the main changes since `v0.19.1`.

### Bug Fixes

- **Image restore on DSH 0.2.2.** Rewinding an image-bearing message reads the complete image reference the host verifies and uploads the image as it enters the composer, so the reference check no longer drops it. @SiriLee
- **Withdrawing an unread steering message now restores its own images to the composer.** Only the text came back before, so re-sending silently dropped the pictures; the existing image-restore path is reused. (#68) @slev-agent @SiriLee
- **An interrupted rewind no longer loses its recovery record on Windows.** Snapshot refs are written POSIX-separated, so journal, dedup-link and prune ref checks no longer fail on backslashes. (#70) @slev-agent @SiriLee
- **Rewind reads now use exact `/api` routes.** On the 0.2.2 line the generic Connection RPC channel cannot mount its route from a plugin scope, so the impact preview and candidate queries fell back to the SPA fallback (HTTP 405); this release uses `/api/dsh-rewind/preview` and `/api/dsh-rewind/candidates` and no longer depends on that channel. (#74) @slev-agent @SiriLee

### Improvements

- **The plugin page now shows a feature preview.** The detail area uses English and Chinese SVG images for the core action, keeping the configuration card close. @SiriLee
- **Spanish, French, German, Russian, and Brazilian Portuguese are now available, following the DSH upstream languages.** The existing Japanese copy takes effect naturally with no extra language pack. Host command copy, the client popover and settings card, and the plugin card metadata all follow the host language; bundle detail images stay Chinese/English and the new locales fall back to the English image. The translations are AI-generated; corrections from native speakers are welcome. (#63) @SiriLee

### Chores

- **Adapted to the DSH `0.2.2` line (currently `0.2.2-rc.1`).** Minimum Node.js is 24.9; the declaration covers `>=0.2.2-rc.1 <0.3.0-0` only, so `0.2.1-rc.x` (the previous latest line) and `0.2.2-alpha.*` are skipped whole by the startup check — stay on `0.19.2` if you are on an older line. @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.19.1...v0.20.0

## [0.20.0-alpha.4] - 2026-11-03

> 适配 DSH `>=0.2.2-alpha.2 <0.3.0-0`（内测版）

### 问题修复

- **在 DSH `0.2.2-alpha.3` 上，回退的影响预览与候选列表恢复正常。** 该版本的通用 Connection RPC 通道无法从插件作用域挂载路由，两个只读查询会落到 SPA 回退并返回 405；本版改用 `/api/dsh-rewind/preview` 与 `/api/dsh-rewind/candidates` 两个精确路由，读取不再依赖该通道。(#74) @slev-agent @SiriLee

### 其他变更

- **验证目标移到 DSH `0.2.2-alpha.3`。** 它落在已声明的范围内，因此兼容声明不变。 @SiriLee

---

> DSH `>=0.2.2-alpha.2 <0.3.0-0` supported. Internal alpha.

### Bug Fixes

- **On DSH `0.2.2-alpha.3`, the rewind impact preview and candidate list work again.** That release's generic Connection RPC channel cannot mount its route from a plugin scope, so the two read-only queries fell through to the SPA fallback with HTTP 405; this release uses two exact routes, `/api/dsh-rewind/preview` and `/api/dsh-rewind/candidates`, and the reads no longer depend on that channel. (#74) @slev-agent @SiriLee

### Chores

- **The verification target moves to DSH `0.2.2-alpha.3`.** It sits inside the declared range, so the compatibility declaration is unchanged. @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.20.0-alpha.3...v0.20.0-alpha.4

## [0.20.0-alpha.3] - 2026-11-03

> 适配 DSH `>=0.2.2-alpha.2 <0.3.0-0`（内测版）

### 问题修复

- **Windows 上回退中断后不再丢失恢复记录。** 快照引用统一为正斜杠分隔，恢复日志、去重链接和清理时的引用校验不再因反斜杠失败。 (#70) @slev-agent @SiriLee

---

> DSH `>=0.2.2-alpha.2 <0.3.0-0` supported. Internal alpha.

### Bug Fixes

- **An interrupted rewind no longer loses its recovery record on Windows.** Snapshot refs are written POSIX-separated, so journal, dedup-link and prune ref checks no longer fail on backslashes. (#70) @slev-agent @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.20.0-alpha.2...v0.20.0-alpha.3

## [0.20.0-alpha.2] - 2026-11-02

> 适配 DSH `>=0.2.2-alpha.2 <0.3.0-0`（内测版）

### 问题修复

- **撤回未读插话时，插话自己的图片也会回到输入框。** 此前只回填文字，重发会丢掉图片；沿用已读消息的图片回填通道。 (#68) @slev-agent @SiriLee

---

> DSH `>=0.2.2-alpha.2 <0.3.0-0` supported. Internal alpha.

### Bug Fixes

- **Withdrawing an unread steering message now restores its own images to the composer.** Only the text came back before, so re-sending silently dropped the pictures; the existing image-restore path is reused. (#68) @slev-agent @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.20.0-alpha.1...v0.20.0-alpha.2

## [0.20.0-alpha.1] - 2026-10-28

> 适配 DSH `>=0.2.2-alpha.2 <0.3.0-0`（内测版）

### 问题修复

- **图片回填适配 DSH 0.2.2。** 撤回带图消息时按宿主校验的完整图片引用读取，图片在进入输入框时上传，不再因引用校验而丢失。 @SiriLee

### 体验优化

- **插件页新增功能配图。** 详情区用中英各一张 SVG 配图展示核心操作，配置卡紧随其后。 @SiriLee
- **新增西班牙语、法语、德语、俄语、巴西葡萄牙语界面。** 跟随 DSH 上游支持的语言；原有的日语译文自然生效，无需额外安装语言包。宿主命令文案、客户端弹层与设置卡、插件卡片元数据都跟随宿主语言；详情配图仍为中英双语，其他语言回退英文图。译文由 AI 生成，欢迎母语者更正。 (#63) @SiriLee

### 其他变更

- **适配 DSH `0.2.2-alpha.2`。** 最低 Node.js 提升到 24.9；0.19.1 继续支持 0.2.1 线。 @SiriLee

---

> DSH `>=0.2.2-alpha.2 <0.3.0-0` supported. Internal alpha.

### Bug Fixes

- **Image restore on DSH 0.2.2.** Rewinding an image-bearing message reads the complete image reference the host verifies and uploads the image as it enters the composer, so the reference check no longer drops it. @SiriLee

### Improvements

- **The plugin page now shows a feature preview.** The detail area uses English and Chinese SVG images for the core action, keeping the configuration card close. @SiriLee
- **Spanish, French, German, Russian, and Brazilian Portuguese are now available, following the DSH upstream languages.** The existing Japanese copy takes effect naturally with no extra language pack. Host command copy, the client popover and settings card, and the plugin card metadata all follow the host language; bundle detail images stay Chinese/English and the new locales fall back to the English image. The translations are AI-generated; corrections from native speakers are welcome. (#63) @SiriLee

### Chores

- **Adapt to DSH `0.2.2-alpha.2`.** Minimum Node.js is now 24.9; 0.19.1 keeps supporting the 0.2.1 line. @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.19.1...v0.20.0-alpha.1

## [0.19.1] - 2026-10-26

> 适配 DSH `>=0.2.1-rc.1 <0.3.0-0`

### 新增功能

- **新增日语（日本語）。** 宿主命令文案、客户端弹窗与设置卡、插件卡片元数据都跟随宿主语言；此前只有中文与英文。DSH 本身不提供日语，需另装日语语言包（如 `@fang2hou/dsh-locale-ja`）才可选用。(#61) @2001Y @SiriLee

---

> DSH `>=0.2.1-rc.1 <0.3.0-0` supported.

### New Features

- **Japanese (日本語) is now available.** Host command copy, the client popover and settings card, and the plugin card metadata all follow the host language; only Chinese and English were available before. DSH does not ship Japanese itself — install a Japanese language pack (e.g. `@fang2hou/dsh-locale-ja`) to select it. (#61) @2001Y @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.19.0...v0.19.1

## [0.19.0] - 2026-10-24

> 适配 DSH `>=0.2.1-rc.1 <0.3.0-0`

### 体验优化

- **回退的隐藏层不再依赖 DOM。** 撤回节点在 Chat 快照算出 `order` 之前就被标成 `visibility: 'hidden'`，因此不进入 `order`、不会被挂载，也没有了逐行改 `style.display` 的 DOM 隐藏路径；正文、分组与已加载回合的导航因此保持一致。刷新走增量：撤回区间只在命令节点变化时重算，区间不变时只重新推导发生变化的节点与受影响的回合摘要，区间变化时才整体重建——长会话不再每一步都重扫整段节点。节点仍留在快照里，输入框回填不受影响。右侧导轨仍由宿主的 `turnOutline` 驱动，被整体撤回的回合会显示为未加载刻点。(#58) @SiriLee

### 其他变更

- **移除公开的客户端隐藏契约（破坏性）。** `dsh-rewind-plugin/client` 不再导出 `hiddenSeqsOf` / `targetSeqOfArgs` / `HiddenChat`，撤回节点也不再带 `data-dsh-rewind-hidden`；若第三方插件或脚本依赖过这些入口，本版起没有替代。新的隐藏机制是私有接缝，不对外承诺。(#59) @SiriLee

---

> DSH `>=0.2.1-rc.1 <0.3.0-0` supported

### Improvements

- **Rewind hiding no longer depends on the DOM.** Withdrawn nodes are marked `visibility: 'hidden'` before the Chat snapshot computes `order`, so they never enter `order`, are never mounted, and the per-row `style.display` hiding path is gone; the transcript, grouping and the loaded turn navigation therefore stay consistent. Refreshes are incremental: the withdrawn spans are recomputed only when a command node changes; while they hold, only the changed nodes and the affected Turn-process summaries are re-derived, and a full rebuild happens only when the spans change — a long session is no longer re-scanned on every step. The nodes stay in the snapshot, so the composer refill is unaffected. The right-hand rail is still fed by the host's `turnOutline`, so a fully withdrawn Turn shows as an unloaded mark. (#58) @SiriLee

### Chores

- **The public client hiding contract is removed (a breaking change).** `dsh-rewind-plugin/client` no longer exports `hiddenSeqsOf` / `targetSeqOfArgs` / `HiddenChat`, and withdrawn nodes no longer carry `data-dsh-rewind-hidden`; if a third-party plugin or script relied on those entry points, there is no replacement from this version on. The new hiding mechanism is a private seam and promises nothing to third parties. (#59) @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.18.1...v0.19.0

## [0.18.1] - 2026-10-24

> 适配 DSH `>=0.2.1-rc.1 <0.3.0-0`

### 体验优化

- **回退弹窗与宿主的回合用量面板对齐。** 尺寸与字阶取自该面板；随页面滚动与窗口缩放保持锚定，下方放不下时翻到上方；模式步去掉单独的取消页脚，只保留目标预览；文件模式改称「回退对话和文件」，两条提示各收成一行。@SiriLee
- **回退按钮的提示与相邻复制按钮一致。** 两个 ↶ 按钮都改用宿主的 Tooltip 组件（side bottom），去掉原生 `title`；hover 填充只在支持 hover 的设备上生效。@SiriLee

---

> DSH `>=0.2.1-rc.1 <0.3.0-0` supported.

### Improvements

- **The rewind popover now matches the host's turn-usage panel.** It takes that panel's box and type scale, stays anchored through page scroll and window resize (flipping above when the bottom does not fit), drops the lone cancel footer on the mode step so only the target preview remains, renames the file mode to "Rewind conversation and files", and keeps each hint to one line. @SiriLee
- **The rewind buttons' hint now matches the adjacent copy action.** Both ↶ buttons render through the host Tooltip (side bottom) instead of a native `title`, and the hover fill only applies on hover-capable devices. @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.18.0...v0.18.1

## [0.18.0] - 2026-10-21

> 适配 DSH `>=0.2.1-rc.1 <0.3.0-0`

### 新增功能

- **回退的读取改走 Connection RPC。** 模式弹窗的影响预览与 `/rewind` 候选列表不再占用命令通道，也不再往会话日志追加 `command/run` / `command/done`、不等聊天节点；执行命令与其结果不变。#55 报告了该问题。(#56) @SiriLee

### 体验优化

- **模式弹窗的材质与宿主 overlay 对齐。** 改用官方 `--dsw-specific-menu` 与 `--dsw-menu-backdrop-filter`，隔离弹窗表面，并用 elevation 描边与阴影替代中性边框。#55 报告了材质与官方规范不符。@SiriLee

---

> DSH `>=0.2.1-rc.1 <0.3.0-0` supported

### New Features

- **Rewind reads now go over Connection RPC.** The mode popover's impact preview and the `/rewind` candidate list no longer use the command channel, no longer append `command/run` / `command/done` to the session log, and no longer wait on chat nodes; the execution command and its results are unchanged. The problem was reported in #55. (#56) @SiriLee

### Improvements

- **The mode popover's material now matches the host overlay.** It uses the documented `--dsw-specific-menu` and `--dsw-menu-backdrop-filter`, isolates its surface, and takes the elevation stroke and shadow instead of a neutral border. #55 reported the material's mismatch with the official spec. @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.17.1...v0.18.0

## [0.17.1] - 2026-10-19

> 适配 DSH `>=0.2.1-rc.1 <0.3.0-0`

### 体验优化

- **输入与侧栏动画不再触发整段重扫。** 回退桥此前盯着整个 `document.body`，每次在输入框敲键、每个侧栏动画都会重扫整段会话（两遍 `chat.order` 加全文 `querySelectorAll`）；现在按快照记忆化、没有隐藏行时跳过座位扫描，并且只在 composer 与插件面板之外的结构变化时唤醒。撤回隐藏与还原的结果不变。(#54) @Shiro-umi @SiriLee

---

> DSH `>=0.2.1-rc.1 <0.3.0-0` supported.

### Improvements

- **Typing and sidebar animations no longer trigger a whole-transcript rescan.** The rewind bridge used to watch all of `document.body`, so every composer keystroke and every sidebar animation rescanned the transcript (two passes over `chat.order` plus a document-wide `querySelectorAll`); it now memoises per snapshot, skips the seat pass when nothing is hidden, and only wakes for structure outside the composer and plugin panels. The hiding and restore results are unchanged. (#54) @Shiro-umi @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.17.0...v0.17.1

## [0.17.0] - 2026-10-18

> 适配 DSH `>=0.2.1-rc.1 <0.3.0-0`

### 新增功能

- **可关闭文件快照备份。** 新增 `fileCheckpointingEnabled`（默认开启）。关闭后不再创建写前/边界快照，文件还原只覆盖已有记录；对话回退与自动清理不受影响。不需要文件回退的用户可借此减少存储占用与读写开销。(#53) @SiriLee

### 其他变更

- **验证目标移到 DSH `0.2.1-rc.2`。** 它落在已声明的范围内，因此兼容声明不变。@SiriLee

---

> DSH `>=0.2.1-rc.1 <0.3.0-0` supported.

### New Features

- **File snapshot backups can be turned off.** New `fileCheckpointingEnabled` (default on). When off, no new before-write/boundary snapshots are recorded; file restore covers existing records only. Conversation rewind and auto-cleanup are unaffected. Users who do not need file rewind can avoid the extra copies and read/write overhead. (#53) @SiriLee

### Chores

- **The verification target moves to DSH `0.2.1-rc.2`.** It sits inside the declared range, so the compatibility declaration is unchanged. @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.16.0...v0.17.0

## [0.16.0] - 2026-10-17

> 适配 DSH `>=0.2.1-rc.1 <0.3.0-0`

本版汇总了自 `v0.15.3` 以来的主要变更。

### 新增功能

- **快照上限与自动清理节奏进了插件配置。** 新增 `maxFileBytes`（单文件备份上限，`0` 为不限）、`maxAnchorGroups`（每会话保留的锚点组数，校验 `>= 1`）、`autoSweepIntervalMs`（自动清理间隔，默认一天）三个字段，默认值不变；此前上限只能靠环境变量、锚点组数无法调整、清理节奏写死 24 小时。三项不出现在配置卡上，改配置文件后随插件重载生效。@SiriLee

### 问题修复

- **快照基准改从会话的当前目录读取。** DSH `0.2.1` 起，相对路径由会话的**当前**目录解析（`working-directory` 服务，会话中途可经 `working_directory` 工具变更）；本版据此读取快照基准——中途切换目录后的写入也能被正确记录与还原，此前固定用不可变的 `header.cwd`。@SiriLee
- **文件其实已还原时，回退不再因单个文件而报错。** 观察同步里只护住了 `resolve`，`fs.stat` 抛错会冒出 `executeRewind`，使一次「其实已还原」的回退报错并丢掉摘要；现在按文件尽力而为。@SiriLee
- **热停用插件不再留下被隐藏的行。** 撤回行的隐藏是本插件对宿主行的改动，桥卸载后无人还原，会话要等页面刷新才恢复；现在卸载时统一还原，并改用可遍历的强引用集、每次刷新清理已脱离的行。@SiriLee
- **回退期间不再做文件历史边界复检。** 标记写入是同步分发，复检会在 `both` 模式正写文件时读到半成品，记下撕裂或回退前的状态；现在有回退在飞就跳过该趟，真正的边界到来自会重新推导。@SiriLee
- **检查点提交被拒时不再泄漏暂存副本。** 提交失败（存储由更新版本写入、或 IO 出错）会把暂存的字节副本留在磁盘且无人认领，此后该会话每次写入类调用都漏一份；现在失败即丢弃，报错照旧。@SiriLee
- **provider 重载后不再握着已释放的 fs 实例。** 注入作用域销毁时清掉捕获的引用，避免之后的回退把已释放实例交给观察同步。@SiriLee

### 其他变更

- **适配 DSH `0.2.1` 线。** 快照基准依赖 `0.2.1` 才提供的工作目录服务，因此声明只覆盖 `>=0.2.1-rc.1 <0.3.0-0`：DSH `0.2.0-rc.x`（当前 npm `latest`）与 `0.2.1` 的 alpha 迭代版都会被启动校验整包跳过，还在 `0.2.0-rc.x` 上的用户请继续用 `0.15.3`。@SiriLee
- **两个环境变量退役（需要迁移）。** `DSH_REWIND_MAX_FILE_BYTES` 与 `DSH_REWIND_SNAPSHOT_DIR` 不再生效，请把值移到配置的 `maxFileBytes` / `snapshotDir`；存储根与上限从此只由配置决定，`$DSH_HOME` 仍经 `dshHome` 提供默认值。@SiriLee

---

> DSH `>=0.2.1-rc.1 <0.3.0-0` supported.

This release summarizes the main changes since `v0.15.3`.

### New Features

- **The snapshot bounds and the sweep cadence now come from plugin config.** Three fields land: `maxFileBytes` (per-file backup cap, `0` disables it), `maxAnchorGroups` (anchor groups kept per session, validated `>= 1`) and `autoSweepIntervalMs` (automatic-cleanup cadence, one day by default), all at their previous defaults; the cap used to need an env var, the group bound was not reachable at all, and the cadence was hardcoded to 24 h. None of the three appears on the configuration card, and a config edit takes effect when the plugin reloads. @SiriLee

### Bug Fixes

- **The snapshot base is read from the Session's current directory.** From DSH `0.2.1`, a relative path resolves against the Session's *current* directory (the `working-directory` service, changeable mid-session through the `working_directory` tool); this release reads the capture base from it, so writes after a mid-session directory change are captured and restored correctly — the immutable `header.cwd` was used before. @SiriLee
- **A rewind no longer fails over a single file when the files are in fact restored.** Only `resolve` was guarded in the observation sync, so a throwing `fs.stat` escaped `executeRewind` — a rewind whose files were already restored reported an error and dropped its summary. It is now best-effort per file. @SiriLee
- **Unloading the plugin no longer leaves hidden rows behind.** Hiding withdrawn rows is this plugin's own mutation of host rows, and nothing reverted it once the bridge unmounted, so a live disable left the transcript truncated until a page reload; the unmount cleanup now restores them, tracking the elements in an iterable strong set and pruning detached rows on every refresh. @SiriLee
- **No file-history boundary pass while a rewind is in flight.** The marker is appended through a synchronous dispatch, so the pass could read the files `both` mode was still writing and record a torn or pre-restore state; it now stands down for a session with a rewind in flight, and the next real boundary re-derives it. @SiriLee
- **A refused checkpoint commit no longer leaks the staged copy.** A failed commit (a store written by a newer build, or an IO failure) left the staged bytes on disk with no owner, so every later write-class call in that session leaked one more copy; the capture is now discarded on failure, with the error still loud. @SiriLee
- **A released fs instance is no longer held across a provider reload.** The captured reference is cleared when its injection scope disposes, so a later rewind cannot hand a released instance to the observation sync. @SiriLee

### Chores

- **Adapted to the DSH `0.2.1` line.** The snapshot base depends on the working-directory service that only `0.2.1` provides, so the declaration covers `>=0.2.1-rc.1 <0.3.0-0` only: DSH `0.2.0-rc.x` (the current npm `latest`) and the `0.2.1` alphas are skipped whole by the startup check — if you are still on `0.2.0-rc.x`, stay on `0.15.3`. @SiriLee
- **Two environment variables are retired (a migration is needed).** `DSH_REWIND_MAX_FILE_BYTES` and `DSH_REWIND_SNAPSHOT_DIR` no longer apply — move their values into the `maxFileBytes` / `snapshotDir` config fields; the store root and the cap are now decided by config alone, with `$DSH_HOME` still feeding the default through `dshHome`. @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.15.3...v0.16.0

## [0.16.0-beta.1] - 2026-10-17

> 适配 DSH `>=0.2.1-rc.1 <0.3.0-0`（公测版）

### 其他变更

- **兼容下限抬到 DSH `0.2.1-rc.1`。** 声明不再覆盖 alpha 迭代版；alpha.4／alpha.5 会被启动校验拒绝。@SiriLee

---

> DSH `>=0.2.1-rc.1 <0.3.0-0` supported. Public beta.

### Chores

- **The compatibility floor rises to DSH `0.2.1-rc.1`.** The declaration no longer covers alphas; the startup check refuses alpha.4 / alpha.5. @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.16.0-alpha.2...v0.16.0-beta.1

## [0.16.0-alpha.2] - 2026-10-16

> 适配 DSH `>=0.2.1-alpha.2 <0.3.0-0`（内测版）

### 新增功能

- **快照上限与自动清理节奏进了插件配置。** 新增 `maxFileBytes`（单文件备份上限，`0` 为不限）、`maxAnchorGroups`（每会话保留的锚点组数，校验 `>= 1`）、`autoSweepIntervalMs`（自动清理间隔，默认一天）三个字段，默认值不变；此前上限只能靠环境变量、锚点组数无法调整、清理节奏写死 24 小时。三项不出现在配置卡上，改配置文件后随插件重载生效。@SiriLee

### 问题修复

- **文件其实已还原时，回退不再因单个文件而报错。** 观察同步里只护住了 `resolve`，`fs.stat` 抛错会冒出 `executeRewind`，使一次「其实已还原」的回退报错并丢掉摘要；现在按文件尽力而为。@SiriLee
- **热停用插件不再留下被隐藏的行。** 撤回行的隐藏是本插件对宿主行的改动，桥卸载后无人还原，会话要等页面刷新才恢复；现在卸载时统一还原，并改用可遍历的强引用集、每次刷新清理已脱离的行。@SiriLee
- **回退期间不再做文件历史边界复检。** 标记写入是同步分发，复检会在 `both` 模式正写文件时读到半成品，记下撕裂或回退前的状态；现在有回退在飞就跳过该趟，真正的边界到来自会重新推导。@SiriLee
- **检查点提交被拒时不再泄漏暂存副本。** 提交失败（存储由更新版本写入、或 IO 出错）会把暂存的字节副本留在磁盘且无人认领，此后该会话每次写入类调用都漏一份；现在失败即丢弃，报错照旧。@SiriLee
- **provider 重载后不再握着已释放的 fs 实例。** 注入作用域销毁时清掉捕获的引用，避免之后的回退把已释放实例交给观察同步。@SiriLee

### 其他变更

- **两个环境变量退役（需要迁移）。** `DSH_REWIND_MAX_FILE_BYTES` 与 `DSH_REWIND_SNAPSHOT_DIR` 不再生效，请把值移到配置的 `maxFileBytes` / `snapshotDir`；存储根与上限从此只由配置决定，`$DSH_HOME` 仍经 `dshHome` 提供默认值。@SiriLee
- **`engines.dsh` 与 peers 同界。** 声明补上上界，成为 `>=0.2.1-alpha.2 <0.3.0-0`；marketplace 与启动校验从此读同一个界。@SiriLee
- **验证目标移到 DSH `0.2.1-alpha.4`。** 它落在已声明的范围内，因此兼容声明不变。@SiriLee

---

> DSH `>=0.2.1-alpha.2 <0.3.0-0` supported. Internal alpha.

### New Features

- **The snapshot bounds and the sweep cadence now come from plugin config.** Three fields land: `maxFileBytes` (per-file backup cap, `0` disables it), `maxAnchorGroups` (anchor groups kept per session, validated `>= 1`) and `autoSweepIntervalMs` (automatic-cleanup cadence, one day by default), all at their previous defaults; the cap used to need an env var, the group bound was not reachable at all, and the cadence was hardcoded to 24 h. None of the three appears on the configuration card, and a config edit takes effect when the plugin reloads. @SiriLee

### Bug Fixes

- **A rewind no longer fails over a single file when the files are in fact restored.** Only `resolve` was guarded in the observation sync, so a throwing `fs.stat` escaped `executeRewind` — a rewind whose files were already restored reported an error and dropped its summary. It is now best-effort per file. @SiriLee
- **Unloading the plugin no longer leaves hidden rows behind.** Hiding withdrawn rows is this plugin's own mutation of host rows, and nothing reverted it once the bridge unmounted, so a live disable left the transcript truncated until a page reload; the unmount cleanup now restores them, tracking the elements in an iterable strong set and pruning detached rows on every refresh. @SiriLee
- **No file-history boundary pass while a rewind is in flight.** The marker is appended through a synchronous dispatch, so the pass could read the files `both` mode was still writing and record a torn or pre-restore state; it now stands down for a session with a rewind in flight, and the next real boundary re-derives it. @SiriLee
- **A refused checkpoint commit no longer leaks the staged copy.** A failed commit (a store written by a newer build, or an IO failure) left the staged bytes on disk with no owner, so every later write-class call in that session leaked one more copy; the capture is now discarded on failure, with the error still loud. @SiriLee
- **A released fs instance is no longer held across a provider reload.** The captured reference is cleared when its injection scope disposes, so a later rewind cannot hand a released instance to the observation sync. @SiriLee

### Chores

- **Two environment variables are retired (a migration is needed).** `DSH_REWIND_MAX_FILE_BYTES` and `DSH_REWIND_SNAPSHOT_DIR` no longer apply — move their values into the `maxFileBytes` / `snapshotDir` config fields; the store root and the cap are now decided by config alone, with `$DSH_HOME` still feeding the default through `dshHome`. @SiriLee
- **`engines.dsh` now shares the peers' bound.** The declaration gains an upper bound and reads `>=0.2.1-alpha.2 <0.3.0-0`, so the marketplace and the startup check read the same range. @SiriLee
- **The verification target moves to DSH `0.2.1-alpha.4`.** It sits inside the declared range, so the compatibility declaration is unchanged. @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.16.0-alpha.1...v0.16.0-alpha.2

## [0.16.0-alpha.1] - 2026-10-09

> 适配 DSH `>=0.2.1-alpha.2`（内测版）

### 问题修复

- **快照基准改从会话的当前目录读取。** DSH `0.2.1-alpha.2` 起，相对路径由会话的**当前**目录解析（新的 `working-directory` 服务，会话中途可经 `working_directory` 工具变更）；本版据此读取快照基准——中途切换目录后的写入也能被正确记录与还原，此前固定用不可变的 `header.cwd`。@SiriLee

### 其他变更

- **适配 DSH `0.2.1-alpha.2`（线切换）。** 本版只支持这一条线：声明下限抬到提供 `working-directory` 服务的内测版。DSH `0.2.0-rc.x`（当前 `latest`）会被启动校验整包跳过，请继续留在 `0.15.3`。@SiriLee

---

> DSH `>=0.2.1-alpha.2` supported. Internal alpha.

### Bug Fixes

- **The snapshot base is read from the Session's current directory.** From DSH `0.2.1-alpha.2`, a relative path resolves against the Session's *current* directory (the new `working-directory` service, changeable mid-session through the `working_directory` tool); this release reads the capture base from it, so writes after a mid-session directory change are captured and restored correctly — the immutable `header.cwd` was used before. @SiriLee

### Chores

- **Adapted to DSH `0.2.1-alpha.2` (a line change).** This release supports that line only: the declared floor rises to the alpha that provides the `working-directory` service. DSH `0.2.0-rc.x` (the current `latest`) is skipped whole by the startup check — stay on `0.15.3`. @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.15.3...v0.16.0-alpha.1

## [0.15.3] - 2026-10-09

> 适配 DSH `>=0.2.0-rc.1`

### 其他变更

- **插件不再包含 `fetch(` 调用。** 回退图片改由会话面的 `readAttachment` 直接取字节，行为不变；静态能力扫描不再把它读成 `network`（`dsh-trust-check` 的误报，liuwenji007/dsh-trust-check#9）。@SiriLee

---

> DSH `>=0.2.0-rc.1` supported.

### Chores

- **The plugin no longer contains a `fetch(` call.** Restored images are read through the session face's `readAttachment`, with the same behavior; a static capability scan no longer reads it as `network` (a false positive confirmed in liuwenji007/dsh-trust-check#9). @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.15.2...v0.15.3

## [0.15.2] - 2026-10-08

> 适配 DSH `>=0.2.0-rc.1`

### 问题修复

- 与其他插件命令重名时，本插件不再整体激活失败：只有重名的那条命令不可用，回退按钮、候选面板与文件快照均照常。客户端改为驱动内部引擎通道 `rewind-plugin`，不再依赖 `/rewind` 这个名字。#49 首次报告了该问题。 @SiriLee
- 回退后，被整体撤回且未产生任何输出（无助手回复、无工具调用）的回合，其摘要行（如「已停止」）会随该回合一起隐藏。#48 首次报告了该问题。 @SiriLee

---

> DSH `>=0.2.0-rc.1` supported

### Bug Fixes

- A command name owned by another plugin no longer fails the whole plugin: only that name is unavailable, while the rewind button, picker and file snapshots keep working. The client now drives the internal `rewind-plugin` engine channel instead of depending on the `/rewind` name. The problem was first reported in #49. @SiriLee
- After a rewind, a fully withdrawn Turn that produced no output (no assistant reply or tool call) now hides its summary row (e.g. "Stopped") with it. The problem was first reported in #48. @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.15.1...v0.15.2

## [0.15.1] - 2026-10-03

> 适配 DSH `>=0.2.0-rc.1`

### 其他变更

- **验证目标移到 DSH `0.2.1-alpha.1`。** 它落在已声明的范围内，因此兼容声明不变。 @SiriLee
- **npm 包更精简。** 仓库专用的 `docs/`、`CONTRIBUTING.md` 与截图不再随包发布，安装后体积从约 750 kB 降到约 381 kB；运行时行为不变。 @SiriLee

---

> DSH `>=0.2.0-rc.1` supported.

### Chores

- **The verification target moves to DSH `0.2.1-alpha.1`.** It sits inside the declared range, so the compatibility declaration is unchanged. @SiriLee
- **A leaner npm package.** Repository-only `docs/`, `CONTRIBUTING.md`, and screenshots no longer ship; the installed size drops from about 750 kB to 381 kB. Runtime behavior is unchanged. @SiriLee

**Full Changelog**: https://github.com/SiriLee/dsh-rewind/compare/v0.15.0...v0.15.1
