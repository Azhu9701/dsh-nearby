<div align="center">

<img src="assets/icon-180.png" width="96" alt="NextSeat" />

# NextSeat · 邻座

**A face-to-face sharing space for DSH.** Open a room, hand over the QR code — the files, prompt cards and skill packs you just made in DSH go straight to everyone in the room.

[![License: MIT](https://img.shields.io/badge/license-MIT-37E3B5.svg)](LICENSE)
[![DSH Plugin](https://img.shields.io/badge/DSH-plugin-0A0F0E.svg)](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)
[![Version](https://img.shields.io/npm/v/dsh-nearby?color=37E3B5)](https://github.com/Azhu9701/dsh-nearby/releases)

[中文](README.md) · [English](README.en.md)

</div>

![NextSeat](assets/cover.png)

<p align="center"><a href="https://github.com/Azhu9701/dsh-nearby/releases/download/v0.6.0/dsh-nearby-intro.mp4">▶ Watch the 86-second intro</a> · <a href="https://github.com/Azhu9701/dsh-nearby/releases">Release notes</a></p>

## Why NextSeat

Everything you make in DSH lives on your own computer. Then someone next to you says "send it to me" — and suddenly you are adding them on WeChat, uploading to a drive, or hunting for a USB stick. A face-to-face share takes a detour through three apps.

NextSeat shrinks it to one step: **open a room and hand over the QR code.**

- **Zero install for guests**: opens in a phone browser. No DSH, no sign-up, no friend request.
- **Gone when you close it**: no accounts, no contact lists, no history. Close the room and the entrance disappears.
- **Direct LAN sharing**: Room files travel over the local network by default and received files stay on your computer.

> Built for workshops, classrooms, conferences, on-site delivery and trade shows — anywhere the people you share with are right next to you.

## Features

| Capability | Details |
| --- | --- |
| One-to-many room | 4-digit room code + QR code + tokenized link; scan and join on the same Wi-Fi |
| File transfer | Desktop uploads to the room, computer inbox, or library depend on available storage. Guests can upload files up to 2 GiB each. Uploads stream to disk with SHA-256 hashing |
| Prompt cards | Plain-JSON cards (title / tags / body / author), render-only, one-click import into your prompt library |
| Skill packs | Package a local skill directory as a zip; recipients can install it into `~/.dsh/skills` with path-traversal and symlink checks |
| Plugin packs | Tick installed plugins and get one `NSP1-…` code (a couple of plugins is ~136 characters); the other side pastes it, previews, and installs |
| Local plugin sharing | Plugins installed from a folder (`link:` / `file:`) can be packed whole into the room; the other side downloads and installs them as a local plugin in one click |
| Join by share code | Type the 4-digit room code or paste a link; the panel joins the room in place so you can read and post without a browser |
| Room notes | Host and guests can leave a line, visible to everyone like a whiteboard |
| Library | Keeps delivered artifacts with their sources; the timeline has list and grid views, and details preview images inline plus PDFs, video, audio and code text without downloading |
| Plugin bubble | A floating bubble on the left edge of a conversation lists every installed plugin, sorted by usage; click a name to open that plugin's own UI, or copy its install code to share |
| Join from the mobile app | Enter a room code in the mobile extension to join inside the app, read and post, and send files up to 8 MiB without switching to a browser |
| Nearby discovery | Other NextSeat instances on the same Wi-Fi show up under "Nearby" — one click to join, no QR needed |
| Remote host | Optional Cloudflare quick tunnel when you are away; the room gets an https link for people on site |
| Agent tools | `nearby_room` / `nearby_share` / `nearby_inbox` — the model can open rooms, share things and read the inbox |

## Quick start

Requirements: DeepSeek Harness (desktop), Node.js 20+, and the host and guests on the same Wi-Fi (unless using remote mode).

```sh
# Install (DeepSeek Harness required)
dsh plugin --profile web add dsh-nearby

# Or install straight from GitHub
dsh plugin --profile web add github:Azhu9701/dsh-nearby
```

Reload when prompted (or press the refresh button in the sidebar), then open the **NextSeat** panel.

1. Open **NextSeat**, select **Room**, and click **Open a room**. You can name the room and set its duration.
2. Click **Invite guests** and share the QR code or link. Guests can send and receive notes, files, and prompts from their phone browser.
3. Write a note or use **Add attachment** in the composer, then send. Room guests can see everything shared to the room. Use **Computer inbox** for content that should stay between the computer and its paired devices.
4. Close the room from **Room settings** when done. The invitation expires immediately. You can still view an unsent room draft and choose to move it to the inbox.

<p align="center">
  <img src="assets/screenshot-guest.png" width="300" alt="Guest page on a phone" />
</p>

<p align="center"><sub>Guest page: scan to join, no install — files, prompts, skill packs and notes all in one place</sub></p>

![Demo](assets/demo.gif)

### Share model access

Open a room on the computer, choose **Share model access**, pick a quota source, and generate the QR code. Guests on the same Wi-Fi can scan it to chat in their browser.

- **Caileme**: Enter a spending limit and open the Caileme authorization page to sign in and confirm. Back in NextSeat, choose a model and create the invite. NextSeat uses the open-source [Sign in with New API SDK](https://github.com/Azhu9701/sign-in-with-newapi/tree/fb3928be0f522128dcf1cadd495965bceb3715d0/packages/ts) with the host computer’s browser. Caileme meters usage and lets you manage authorizations on its [token page](https://ai.caileme.top/keys).
- **Magpie**: Run local Magpie on its default port `3425`, choose a text chat model eligible for sharing, and set the token limit and lifetime. NextSeat issues a short-lived key and uses Magpie's own metering. If your Magpie version treats invalid keys as unauthenticated local requests, enable local network sharing in **Magpie → Settings → Network and sharing**. NextSeat issues keys only after verifying that Magpie rejects an invalid key on the route guests will use.

All guests share the quota. Guests receive a chat link and can start new calls until the quota runs out, the link expires, the host disables it, or the room closes. Generate a new QR code after restarting the host computer.

**Use a remote model in the current session**: As the host, check **Invite into a session across networks** and send the invitation through NextSeat's HTTPS tunnel. As the recipient, copy the full link and click **Use shared model** at the top of the current DeepSeek Harness session. Paste the link if clipboard access is unavailable. One session can claim each invitation. The next message uses the shared model and sends the request's conversation context to it. When the quota runs out or the invitation expires, NextSeat removes the temporary model and restores the session's original model, preserving the conversation. You can also switch back early. The host computer and its HTTPS tunnel must stay online.

### Library and conversation sharing

- On the computer, open **NextSeat → Library → Add** to save Markdown, PDFs, images, videos or other files. You can also choose a skill or plugin from the local catalog, save an item from a room or inbox, or add your own note, link or prompt. Search the timeline or filter by workspace, source conversation, date or collection.
- **Auto-archive** saves delivered DSH files with their sources for registered workspaces. It is on by default and keeps any earlier opt-outs. **Collect from conversation** lets the configured DSH model review recent delivered file names and descriptions, then saves the selected available files locally. Open any result to see earlier versions and its source.
- The timeline switches between **list and grid** views (remembered). Details show images inline and preview PDFs, video, audio and code or text files without downloading them.
- In a conversation, click **Share to NextSeat**, select messages and review what guests will see before sending to the room. Use **Add attachment → Choose from library** in the room to share a specific artifact version. Message-only shares stay in the room. For mixed shares, the library history retains the chosen artifacts and attachments. Older conversation archives remain on disk and are hidden from the library and search.
- A desktop session authenticated as the DSH owner can manage the library and grant read-only access to paired phones. Room guests can read the copies shared to their room.

### Use NextSeat in the DSH mobile app

The mobile home screen is available from NextSeat **0.12.2**. Install NextSeat and a version of the [DSH mobile plugin](https://github.com/WNLUO/dsh-mobile-plugin) that supports third-party extensions on the paired computer. On your phone, install or update **NextSeat** in **Settings → Extensions**. Choose a computer when opening the extension if you have several paired. Reopen the extension to switch computers.

- **Browse the library** (NextSeat **0.12.3** or newer). Tap **Library** on the mobile home screen. For first use, generate a one-time code under **NextSeat → Library → Mobile access** on the computer and enter it on your phone. Search that computer's timeline, view older versions, sources and room share records, and save original attachments up to 8 MiB. You can revoke access from the computer. The paired device needs DSH file read and write permission.
- **Choose where to send.** The **Computer inbox** is selected by default. Visits to a room do not expose the inbox. To share with guests, tap the room under **Send to**. Each destination keeps its own draft, and you can move an unsent draft to the inbox after closing a room. If you allow the app to save drafts, notes and prompts are restored when you select the original computer again. Pick files again after leaving the extension.
- **Share and invite.** Pick a file, write a note or prompt, or select a skill or plugin from the paired computer, all from the home screen. Use **Open a room** to create a guest room and then **Invite guests** to see the code, QR code, invitation link, and settings. Use **Join a room** with someone else's room code or invitation link; from **0.12.13** the extension joins the room in the app, so you can read, post and send files up to 8 MiB without opening a browser. The newest items for the selected destination appear below the composer.
- **Confirm installations.** Preview a received ZIP or plugin code and submit an installation request. To approve or decline it, open the **Computer inbox** in NextSeat on the computer or use **Computer plugins → NextSeat → Computer inbox** in the app with device management permission. Installation runs on the selected computer. The result appears in the extension's inbox.
- **Transfer larger files.** The extension can pick or save files up to 8 MiB each. For larger files, open NextSeat on the receiving computer or choose **Computer inbox** or **Room** under **Computer plugins → NextSeat** in the app with device management permission. If the connection limits upload size, upload directly on the receiving computer.

### Plugin bubble in conversations

A floating bubble sits on the left edge of a DSH conversation and opens a list of **every installed plugin**:

- Sorted by usage; plugins used in the last 24 hours carry a small "Recent" tag. Click a plugin name to open that plugin's own UI.
- The share icon on the right copies the plugin's install code, ready to paste into a NextSeat room or inbox.
- Plugins without any UI stay in a collapsed "Background plugins" group with just their name and an enable switch.
- The bubble can be dragged and remembers its position. Use **NextSeat settings** in the panel sidebar to hide the bubble or turn dragging off.

The panel header has two buttons: **Reload plugins** swaps plugin code and rebuilds the interface without interrupting a running reply (needs dsh-unlag installed); **Restart DSH** quits and reopens the app, keeping conversation history.

These preferences stay on your computer.

### Share plugin sets and local plugins

1. Open **Room** in the desktop panel and choose **Add attachment → Portable plugin pack**. Select plugins and generate an `NSP1-…` code. Copy the code to share it separately, or add it to the draft and send it to the room.
2. For plugins installed from `link:` or `file:` directories, use **Add attachment → Local plugin archive**. Recipients can download the ZIP and choose to install it through NextSeat.
3. To use a plugin code, choose **Install from code** in the computer inbox or open the preview from a pack shared in the room. Review the plan before installing or enabling any plugins. For an upgrade, use the DSH plugins settings.

## How it works

```mermaid
flowchart LR
    A["DSH sidebar panel<br/>client.js"] <-->|"same-origin HTTP"| B["Host<br/>index.js"]
    B --> C["LAN HTTP server<br/>random port"]
    C <--> D["Phone browser<br/>guest.html · zero install"]
    B --> E["~/.dsh/storages/dsh_nearby<br/>files / cards / skill packs"]
    B -.- F["Cloudflare quick tunnel<br/>optional · remote host"]
    G["Agent tools<br/>nearby_room / share / inbox"] --> B
```

- **Host**: room lifecycle, routes, file storage, skill packaging, tunnel management, Agent tools.
- **Guest page**: a single `guest.html`, no framework and no build step, opened directly by a phone browser.
- **No server**: nothing central is required by default; the optional tunnel only maps the local port to the public internet temporarily.

## Agent tools

| Tool | Purpose |
| --- | --- |
| `nearby_room` | Status / open / close; `status` lists who nearby has a room open |
| `nearby_share` | Share a file, prompt card, skill pack, plugin pack or note into the room |
| `nearby_inbox` | Read what is in the room (files, cards, skill packs, notes) |

Example: ask the agent to "open a room and share this skill with the people here" — it calls `nearby_room` to open, `nearby_share` to package the skill, and replies with the room code and link.

## Security & privacy

- **Host routes use DSH's access checks**. The mobile extension, remote inbox, and installation approval routes require DSH's Host, Origin, and session checks. The original desktop room routes retain their compatibility behavior on early versions of DSH without the connection authentication service.
- **Private-network gate**: the guest page only accepts private sources by default (127/10/172.16-31/192.168/169.254/ULA/link-local); public IPs are rejected.
- **Token auth**: each room uses a 32-byte random token; host mutation endpoints additionally require a custom header as a second layer behind the access check.
- **Filename sanitising**: uploads are sanitised; skill zips are checked for absolute paths, `..` and symlinks before install.
- **Local storage**: everything lands under `~/.dsh/storages/dsh_nearby/` on the host; delete it whenever you like.
- **Boundary**: LAN traffic is plain HTTP, no end-to-end encryption; use it on trusted networks only. Do not post a public tunnel link in a public group.

## Configuration

Optional config at `~/.dsh/storages/dsh_nearby/config.json`:

```json
{
  "tunnel": { "kind": "cloudflare", "cloudflared": "/opt/homebrew/bin/cloudflared" },
  "relay": { "sshHost": "", "publicHost": "", "portMin": 39000, "portMax": 39999 }
}
```

- `tunnel.kind`: `cloudflare` (default, quick tunnel) or `ssh` (your own VPS reverse tunnel; open the port range on the VPS).
- Environment overrides: `DSH_NEARBY_TUNNEL`, `DSH_NEARBY_RELAY_SSH`, `DSH_NEARBY_RELAY_HOST`, `CLOUDFLARED_BIN`.

## Troubleshooting

**Phone can't open the link?** Make sure both devices are on the same Wi-Fi and the router does not isolate clients (AP isolation / guest network). Try the plain `http://<LAN IP>:<port>/` from another computer first.

**macOS firewall prompt?** Allow Node to accept incoming connections, otherwise the random port is unreachable from the phone.

**Proxy interferes?** A system proxy may also proxy LAN addresses. Add the local subnet to `no_proxy` or turn the proxy off temporarily.

**How can guests transfer large files?** On the same local network, use the room’s direct LAN link to upload a file up to 2 GiB in one request. For guests on other networks, NextSeat automatically splits uploads over 95 MiB into chunks of up to 32 MiB. The 2 GiB per-file limit still applies. Clients that support HTTP Range can resume interrupted downloads while the file is available.

**Room already closed?** It is gone. For 60 seconds after closing, refreshing shows "this room is closed"; after that the port is released and the page cannot connect.

## Development

```sh
node --check index.js
node --check client.js
```

Layout: `index.js` (Host: routes / rooms / tunnel / Agent tools), `client.js` (DSH sidebar panel), `guest.html` (zero-install phone page), `cordis.patch.yml` (bundle mount), `vendor/qrcode.cjs` (QR generation).


## Sponsors

This repository currently features a sponsor slot from [Caileme AI Hub](https://ai.caileme.top).

<p align="center">
  <a href="https://ai.caileme.top">
    <img src="assets/sponsors/caileme-banner-github-1200x200-sponsor.png" alt="Caileme AI Hub — stable large-model API" width="1200">
  </a>
</p>

More sizes and dark / light variants live under [assets/sponsors](assets/sponsors).

## License

[MIT](LICENSE)
