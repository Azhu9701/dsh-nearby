<div align="center">

<img src="assets/icon-180.png" width="96" alt="NextSeat" />

# 邻座 · NextSeat

**DSH 的面对面分享空间。** 开一间房，把二维码递出去——你刚在 DSH 里做好的文件、提示词、技能包，直接到在场每个人手里。

[![License: MIT](https://img.shields.io/badge/license-MIT-37E3B5.svg)](LICENSE)
[![DSH Plugin](https://img.shields.io/badge/DSH-plugin-0A0F0E.svg)](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)
[![Version](https://img.shields.io/npm/v/dsh-nearby?color=37E3B5)](https://github.com/Azhu9701/dsh-nearby/releases)

[中文](README.md) · [English](README.en.md)

</div>

![NextSeat](assets/cover.png)

<p align="center"><a href="https://github.com/Azhu9701/dsh-nearby/releases/download/v0.6.0/dsh-nearby-intro.mp4">▶ 看 86 秒介绍视频</a> · <a href="https://github.com/Azhu9701/dsh-nearby/releases">版本说明</a></p>

## 为什么是邻座

在 DSH 里做出来的东西，全都躺在你自己的电脑上。旁边的人说「发我一份」——然后你开始加微信、传网盘、找 U 盘，一次面对面的分享，绕了三个软件。

邻座把这件事缩成一步：**开一间房，把二维码递过去。**

- **对方零安装**：手机浏览器打开就能进，不用装 DSH、不用注册、不用加好友。
- **关房即散**：房间不存在账号和好友关系里，事情办完点关房，端口回收、入口失效。
- **数据不出门**：默认只在局域网内直连，文件落在你自己的机器上，不经过任何第三方服务器。

> 适合：沙龙、课堂、会议、上门交付、展会——任何「人就在旁边」的场合。

## 功能

| 能力 | 说明 |
| --- | --- |
| 一对多房间 | 4 位房间码 + 二维码 + 带 token 的链接；同一 Wi-Fi 下扫码即进 |
| 文件互传 | 单文件最大 2 GiB，大文件按 32 MB 自动分片，SHA-256 校验，流式落盘 |
| 提示词卡片 | 纯 JSON 卡片（标题 / 标签 / 正文 / 作者），只渲染不执行，可一键导入提示词库 |
| 技能包分享 | 本机技能目录打包成 zip 进房间；收到后可一键装进 `~/.dsh/skills`（校验路径穿越与符号链接）|
| 插件包分享 | 勾选本机已装插件，生成一串 `NSP1-…` 插件码（几十个插件也只有几百字符）；对方粘进面板，预览后一键装回 |
| 本地插件分享 | 以目录方式安装（`link:` / `file:`）的插件可以整包放进房间，对方下载后一键装成本地插件 |
| 分享码进房 | 在面板里填 4 位房间码，自动匹配同一 Wi-Fi 下的房间并打开；也可以直接粘完整链接 |
| 房间留言 | 宿主与访客都能留一句话，像白板一样即时可见 |
| 就近发现 | 同一 Wi-Fi 下开着邻座的实例自动出现在「附近的人」，一键进房，连扫码都省了 |
| 远程宿主 | 人不在现场时挂一条 Cloudflare quick tunnel，现场打开 https 链接即可进入 |
| Agent 工具 | `nearby_room` / `nearby_share` / `nearby_inbox`，模型可以自己开房、递东西、读收件箱 |

## 快速开始

环境要求：DeepSeek Harness（桌面端）、Node.js ≥ 20；宿主与访客在同一 Wi-Fi（远程模式除外）。

```sh
# 安装（需要已安装 DeepSeek Harness）
dsh plugin --profile web add dsh-nearby

# 也可以直接从 GitHub 安装
dsh plugin --profile web add github:Azhu9701/dsh-nearby
```

装好后按提示重载（或点侧栏刷新按钮），侧栏出现「邻座」面板。

1. 打开「邻座」，选择 **房间**，点击 **开新房间**。可以给房间取名并设置时长。
2. 点 **邀请访客**，把二维码或链接发给对方。访客用手机浏览器打开，就能收发留言、文件和提示词。
3. 在底部写留言，或点 **添加附件** 选取要分享的内容，再发送。房间访客可以看到房间里的内容。给自己或已配对电脑留东西时，切换到 **电脑收件箱**。
4. 结束时在 **房间设置** 里关房，旧邀请随即失效。房间草稿仍可查看，可以手动改发收件箱。

<p align="center">
  <img src="assets/screenshot-guest.png" width="300" alt="手机访客页" />
</p>

<p align="center"><sub>手机访客页：扫码即进，无需安装 · 文件 / 提示词 / 技能包 / 留言都在这里</sub></p>

![演示](assets/demo.gif)

### 从 DSH 手机 App 使用邻座

新版发送界面需要在已配对的电脑上安装邻座 **0.11.0** 或更新版本，以及支持第三方扩展的 [DSH 移动端插件](https://github.com/WNLUO/dsh-mobile-plugin)。在手机的 **设置 → 扩展** 安装或更新 **邻座 NextSeat**。如果配对了多台电脑，打开扩展时选择一台。要换电脑，退出扩展后重新打开。

- **选择发送去向**。默认发到当前电脑的 **电脑收件箱**，房间访客看不到。要让访客看到，点击顶部的去向并选中开放的房间。不同去向各自保留草稿，关房后可以手动改发收件箱。允许 App 保存草稿后，重新选择原电脑可找回留言和提示词。退出扩展后文件需重新选择。
- **收发与邀请**。底部可以写留言或添加附件。分享记录可以查看全文、保存文件或导入提示词。选择房间后，可打开邀请和房间设置，查看房间码、二维码与访客链接，或开关跨网络访问。
- **确认安装**。收到 ZIP 或插件码后，先预览再申请。在电脑上的邻座打开 **电脑收件箱**，确认或拒绝安装申请。也可以在手机 App 的 **电脑插件 → 邻座 → 电脑收件箱** 中确认，此入口需要设备有管理权限。安装在目标电脑执行，结果会出现在手机扩展的收件箱里。
- **收发大文件**。手机扩展支持单文件上传和保存至多 8 MiB。更大的文件可在 App 的 **电脑插件 → 邻座** 里选择 **电脑收件箱** 或 **房间** 收发。电脑收件箱单文件上限为 2 GiB。房间启用跨网络邀请时，房主从桌面面板传到房间的单文件上限为 95 MiB。

### 分享插件组合和本地插件

1. 在桌面邻座打开 **房间**，点击 **添加附件 → 便携插件包**，选中插件并生成 `NSP1-…` 插件码。可以复制插件码单独发，也可以先添加到草稿，再随留言发到房间。
2. 目录安装的 `link:` 或 `file:` 插件可用 **添加附件 → 本地插件整包**。对方可以下载 ZIP，并从邻座选择安装。
3. 收到插件码后，在电脑收件箱打开 **安装插件码**，或者从房间里收到的插件包进入预览。确认预览结果后再安装或启用，需要升级的插件可在 DSH 插件页更新。

## 工作方式

```mermaid
flowchart LR
    A["DSH 侧栏面板<br/>client.js"] <-->|"同源 HTTP"| B["Host<br/>index.js"]
    B --> C["局域网 HTTP 服务<br/>随机端口"]
    C <--> D["手机浏览器<br/>guest.html · 零安装"]
    B --> E["~/.dsh/storages/dsh_nearby<br/>文件 / 卡片 / 技能包"]
    B -.- F["Cloudflare quick tunnel<br/>可选 · 远程宿主"]
    G["Agent 工具<br/>nearby_room / share / inbox"] --> B
```

- **Host**：房间生命周期、路由、文件落盘、技能打包、隧道管理、Agent 工具。
- **访客页**：单文件 `guest.html`，无框架、无构建，手机浏览器直接打开。
- **没有服务器**：默认不依赖任何中心服务；可选隧道只是把本机端口暂时映射到公网。

## Agent 工具

| 工具 | 用途 |
| --- | --- |
| `nearby_room` | 查状态 / 开房 / 关房；`status` 会列出手边谁开着房 |
| `nearby_share` | 往房间递文件、提示词卡片、技能包、插件包或留言 |
| `nearby_inbox` | 读房间里的收件（文件、卡片、技能包、留言）|

示例：对 Agent 说「开个房间，把这个技能分享给现场的人」，它会调 `nearby_room` 开房、`nearby_share` 打包技能，并告诉你房间码和链接。

## 安全与隐私

- **宿主接口沿用 DSH 的访问检查**。移动扩展、远程收件箱和安装确认接口要求通过 DSH 的 Host、Origin 与会话检查。早期 DSH 缺少连接认证服务时，旧版桌面房间接口沿用原有兼容行为。
- **私网闸门**：访客页默认只接受私有网段来源（127/10/172.16-31/192.168/169.254/ULA/链路本地），公网 IP 一律拒绝。
- **token 鉴权**：房间使用 32 字节随机 token；宿主侧变更接口另要求自定义请求头，作为访问检查之外的第二道。
- **文件名净化**：上传文件名会净化；zip 技能包安装前检查绝对路径、`..` 与符号链接。
- **本地落盘**：数据只落在宿主本机 `~/.dsh/storages/dsh_nearby/`，关房后可自行清理。
- **边界**：局域网内是明文 HTTP，不提供端到端加密，仅适合可信网络；公网模式请勿把链接发到公开群。

## 配置

可选配置文件 `~/.dsh/storages/dsh_nearby/config.json`：

```json
{
  "tunnel": { "kind": "cloudflare", "cloudflared": "/opt/homebrew/bin/cloudflared" },
  "relay": { "sshHost": "", "publicHost": "", "portMin": 39000, "portMax": 39999 }
}
```

- `tunnel.kind`：`cloudflare`（默认，quick tunnel）或 `ssh`（自备 VPS 反向隧道，需要 VPS 放行端口）。
- 环境变量覆盖：`DSH_NEARBY_TUNNEL`、`DSH_NEARBY_RELAY_SSH`、`DSH_NEARBY_RELAY_HOST`、`CLOUDFLARED_BIN`。

## 常见问题

**手机打不开链接？** 先确认手机和电脑在同一个 Wi-Fi，且路由器没有开启 AP 隔离 / 访客网络隔离。可以先用另一台电脑访问面板里显示的 `http://<局域网 IP>:<端口>/` 验证。

**macOS 弹出防火墙提示？** 允许 Node 接受传入连接，否则手机无法访问随机端口。

**开了代理但打不开？** 手机或电脑的系统代理可能把局域网 IP 也代理了；把局域网网段加入 `no_proxy`，或临时关闭代理。

**大文件传一半失败？** 局域网模式单文件上限 2 GiB；公网隧道有单请求大小限制，插件会自动分片，但请保持页面在前台。

**房间关了还能进吗？** 不能。关房后 60 秒内刷新会看到「这个房间已经关了」，之后端口回收、页面无法连接。

## 开发

```sh
node --check index.js
node --check client.js
```

插件结构：`index.js`（Host：路由 / 房间 / 隧道 / Agent 工具）、`client.js`（DSH 侧栏面板）、`guest.html`（手机访客页，零安装）、`cordis.patch.yml`（bundle 挂载）、`vendor/qrcode.cjs`（二维码生成）。


## 赞助

本仓库当前由 [采了么 AI 中转](https://ai.caileme.top) 赞助展示位。

<p align="center">
  <a href="https://ai.caileme.top">
    <img src="assets/sponsors/caileme-banner-github-1200x200-sponsor.png" alt="采了么 AI 中转 · 稳定好用的大模型 API" width="1200">
  </a>
</p>

更多尺寸与深色 / 浅色版本见 [assets/sponsors](assets/sponsors)。

## License

[MIT](LICENSE)
