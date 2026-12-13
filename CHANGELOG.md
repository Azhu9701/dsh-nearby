# Changelog

## 0.12.16

- 插件气泡右上角新增「重载插件」按钮：换掉插件代码并重建界面，正在生成的回复与排队消息保留（需要本机装有 dsh-unlag）。
- 新增「重启 DSH」按钮：完全退出并重新打开应用，会话记录保留，正在生成的回复会中断；需要二次确认。

## 0.12.15

- 桌面面板的「加入房间」改为在应用内接入：填房间码或粘链接后直接查看房间内容、发言、发送文件，不再跳浏览器；「附近的人」里也能一键接入。
- 房间的访客接口开放跨域访问，桌面面板与手机扩展都能在应用内接入。

## 0.12.14

- 插件气泡按 B 版视觉重做：更大圆角、胶囊搜索框、每个插件配图标，悬停浮起、面板与列表有入场动画（跟随系统减少动效设置）。
- 插件按使用频率排序，最近 24 小时用过的显示小号「最近」标记；打开插件即记录。
- 后台插件同样按使用频率排序。

## 0.12.13

- 气泡列出全部已安装插件，本地安装的插件不再被过滤掉；不可导出的插件不显示分享图标。
- 点插件行时按显示名在侧栏里找入口，菜单里的条目也能匹配到。

## 0.12.12

- 气泡里的插件整行可点，点插件名直接进入插件界面；右侧只保留一个分享图标。

## 0.12.11

- 气泡里的「打开」改为按插件显示名找到侧栏入口并点击，直接进入插件自己的界面；找不到时再退回切换面板。
- 气泡插件列表去掉简介，只保留名称和包名，列表更紧凑。

## 0.12.10

- 插件气泡可以拖动，位置会记住；「邻座设置」新增“允许拖动气泡”开关。
- 气泡里的插件分成两类：能在侧边栏打开使用的排在前面，点「打开」直接进对应面板；纯后台插件默认折叠，只显示名称和启用开关。
- 后台插件的启用开关会真正切换插件状态，不再只是展示。

## 0.12.9

- 会话页面左缘新增插件气泡：点开查看已安装插件，可一键复制插件码分享到房间；侧栏「邻座设置」里可以关闭气泡。
- 资料库默认使用网格视图，切换视图会记住选择。
- 预览格式扩展：PDF 内嵌打开，视频、音频可直接播放，代码与配置类文本文件在详情中显示原文。

## 0.12.8

- 采了么登录点「登录采了么并授权」或「重新授权」后直接打开授权页，不再只显示一个链接。
- 资料库时间线支持列表和网格两种视图，切换后记住选择；网格里图片资料显示缩略图。
- 资料详情直接内嵌图片，并在对话框里预览 Markdown、txt、json 等文本文件，不必先下载。

## 0.12.7

- 被分享的人在手机邻座里直接接入房间：输入房间码或粘贴邀请链接后，在扩展内进入房间查看内容和发言，不再跳转浏览器。没有 App 或旧版 App 时仍可用浏览器打开。
- 手机端接入房间后可以发文件：经 App 联网桥分片上传，单文件最大 8 MiB。房间的访客接口接受 base64 分片。
- 访客页顶部显示接入状态，并提供退出入口。

## 0.12.6

- 房主可用采了么的限额令牌生成聊天二维码。同一 Wi‑Fi 的访客扫码即聊，共用令牌额度。令牌到期、链接停用或关房后停止访问。
- 房主也可选择本机 Magpie 的文字模型，设置 token 上限和有效期。邻座签发短期密钥，停用链接或关房时撤销密钥。
- 房主可通过 HTTPS 发出一次性模型邀请。接收方复制链接，在当前会话点「使用分享模型」，下一条消息使用共享模型。
- 共享额度用尽或邀请到期后，接收方会话自动切回原模型，模型选择器移除临时模型。
- 采了么分享复用开源 Sign in with New API SDK。房主通过采了么授权页登录确认额度，回到邻座选择模型即可发码。

## 0.12.5

- 资料库聚焦交付成果。默认归档和一键收集只处理已交付的文件，保留原件、版本和出处。可从电脑目录将技能和本地插件保存为 ZIP。
- 会话顶部的「分享到邻座」直接打开消息勾选和访客预览。只能向已确认的房间发送所选内容。
- 电脑和手机的资料时间线及分享历史只显示成果。原有对话归档保存在本机，混合分享的历史保留已发出的成果版本和附件。

## 0.12.4

- 桌面面板向房间、电脑收件箱和资料库上传原始文件时，取消固定单文件上限。可上传大小取决于电脑可用存储空间。
- 同一局域网发现优先使用直传链接，访客可用一个请求上传最大 2 GiB 的文件。跨网络访客上传超过 95 MiB 的文件时自动分片，每片最多 32 MiB。
- 文件传输使用更大的流缓冲。支持 HTTP Range 的客户端可继续下载仍可访问的文件。

## 0.12.3

- 手机首页可打开所选电脑的资料库，搜索时间线，浏览历史版本和房间分享记录，并保存 8 MiB 以内的原始附件。
- 在电脑资料库的「手机访问」中生成一次性授权码或撤销手机访问。手机端按配对电脑保存只读授权。

## 0.12.2

- 手机首页集中显示所选电脑、开房邀请、加入房间和两种发送去向。文件、提示词、技能、插件码和安装申请都有文字入口。
- 发送区下方按最新优先显示收件箱记录或房间动态。查看安装申请时保留当前发送去向和草稿。

## 0.12.1

- 已注册工作区默认归档 DSH 后续交付的文件。手动关闭过的工作区继续保持关闭。
- 会话和资料库可一键收集。用 DSH 配置的模型筛选当前会话的近期成果，将选中的原文和仍可读取的交付文件保存到本机，保留出处。

## 0.12.0

- 新增私有资料库和时间线。保存笔记、链接、提示词、文件与收件，用工作区、会话、合集、日期或关键词查找。
- 按工作区开启自动归档后，DSH 已交付的文件保存到本机。修订保留旧版本和对应的会话出处。可从会话中手动保存回复和交付文件。
- 选择资料版本和会话消息，预览后发送到当前房间。访客可查看共享副本和下载附件。房主关房后仍能从时间线找到当时发出的版本。

## 0.11.0

- 电脑端、手机扩展和访客页统一使用按时间排列的内容和底部发送栏。收件箱与房间分开显示，发送前可看到目的地和可见范围。
- 换发送去向可找回原草稿。关闭房间后可以改发到电脑收件箱，新房间有独立邀请链接。手机允许保存草稿时，重新选择原电脑可恢复未发送的留言和提示词。
- 手机安装申请进入电脑收件箱，由电脑端确认。电脑端可在邀请面板管理远程链接。
- 适配新版 DSH 的宿主路由鉴权，修复开房和分享接口报 503。

## 0.10.0

- 手机端支持设置主持人和房间时长、查看参与者和各线路地址、复制邀请、开关远程访客链接。
- 从手机导入提示词、清理远程收件箱、导出和粘贴插件码、预览要安装的插件。技能、本地插件包和插件组合可在手机提交安装请求，在 DSH 电脑插件页面确认并查看结果。
- DSH 电脑插件页面的远程收件箱支持流式上传和下载大文件。手机扩展本身的系统文件选择与保存仍为单文件 8 MiB。

## 0.9.0

- 在手机上选定已配对的电脑，把文件、留言、提示词、技能包和插件发到这台电脑的远程收件箱，或发给它当前房间的访客。
- 远程收件箱独立保存，关房和重启后仍可查看、保存文件或导入提示词。
- 手机文件分片传输，单文件上传和保存上限为 8 MiB。换电脑或重开房间后，旧的发送目标会失效。

## 0.8.0

- 新增 DSH 手机扩展。在手机上管理配对电脑的房间、查看二维码、按房间码查找、发留言和提示词、分享本地插件包。
- 手机扩展可选取最多 1 MiB 的单个文件，并保存最多 8 MiB 的单个房间文件。更大的文件继续通过访客页传输。
- 宿主接口兼容新版 DSH 的连接认证，手机接口只允许已认证连接。

## 0.7.0

- 新增「有分享码？」入口：在面板里填 4 位房间码，自动匹配同一 Wi-Fi 下附近的房间并打开；也可以直接粘完整房间链接。
- 新增本地插件分享：以目录方式安装的插件（`link:` / `file:`）可以整包放进房间，对方下载后一键装成本地插件。
- 新增 `/dsh-nearby/api/local-plugins`、`/share-local-plugin`、`/install-local-plugin`、`/match-room` 四个宿主接口。
- 访客页支持插件包条目与下载。

## 0.6.3 — 2026-11-17

Share **plugins**, not just files — the thing the person next to you usually wants most.

- **Plugin packs.** Tick the plugins you have installed, get one short code (`NSP1-…`, deflate + base64url), and put it in the room. People who run DSH paste it in the panel and install everything in one go.
- Host endpoints `/dsh-nearby/api/{plugins,export-plugins,preview-plugins,apply-plugins,share-pack}`; entries installed from `link:`/`file:`/git/URLs are reported as not portable instead of silently dropped.
- Nothing is installed without a preview: `apply-plugins` lists every row as install / enable / manual-update before anything runs, and stops at the first failure.
- Guests without DSH still see the pack (plugin list + copy button); guests with DSH can copy the code from the phone page.
- Room feed understands `pack` items in the panel and on the guest page.

## 0.6.2 — 2026-11-17

Adopts the plugin-directory publishing contract, following `dsh-plugin-share`.

- **Host routes now go through DSH's access check.** Every `/dsh-nearby/api/*` route calls `connection.requestRejection` before touching any state, so the Host/Origin fence (DNS rebinding, cross-site calls) and browser authentication apply. Skipped automatically on hosts that do not expose `connection`.
- Declare `peerDependencies` on `@deepseek-ai/dsh-client-ui-conversation` (`>=0.2.0-rc.1 <0.3.0-0`) so the version gate can refuse an incompatible runtime.
- Ship `README.md`, `README.en.md`, `CHANGELOG.md`, `screenshots.json` and `assets/` inside the published package.
- Add `screenshots.json` (market screenshot declaration) and `test/manifest.test.mjs` pinning the publishing contract; CI now runs the tests and verifies the packed tarball.

## 0.6.1 — 2026-11-15

- Publish to npm as `dsh-nearby` (the package is no longer private).
- `dsh plugin --profile web add dsh-nearby` is now the primary install command.
- Declare `engines.dsh` so the plugin market can match supported DSH versions.

## 0.6.0 — 2026-11-14

First public release.

- One-to-many LAN rooms: 4-digit code, QR code and tokenized join link.
- Zero-install guest page in a phone browser: files, prompt cards, skill packs and room notes.
- Streaming uploads with SHA-256, 2 GiB per-file limit and 32 MB chunking.
- Prompt-card import into the local prompt library.
- Skill-pack sharing and one-click install into `~/.dsh/skills` with path/symlink checks.
- Nearby discovery over UDP broadcast on the same Wi-Fi.
- Optional remote-host mode via Cloudflare quick tunnel (or a self-hosted SSH relay).
- Agent tools: `nearby_room`, `nearby_share`, `nearby_inbox`.
- DSH sidebar panel with live room state, QR code, participant list and inbox.
