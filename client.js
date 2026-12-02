/**
 * 邻座 · NextSeat — client half (DSH web panel).
 *
 * Open a room for guests or receive shares from paired devices in the
 * remote inbox. Prompt cards can be saved to the local prompt library.
 */
window.__ModuleLoader__.load({
  id: 'dsh-nearby',
  factory(require) {
    const React = require('react')
    const { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } = React
    const h = React.createElement

    const API = '/dsh-nearby/api'
    const INBOX = '/remote-inbox'
    const INSTALL_REQUESTS = '/install-requests'
    const MAX_INBOX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024
    const MAX_ROOM_RELAY_UPLOAD_BYTES = 95 * 1024 * 1024
    const PANEL_LOCALE = 'dsh-nearby.panel'
    const INBOX_LOCALE = 'dsh-nearby.inbox'
    const INSTALL_LOCALE = 'dsh-nearby.installRequests'
    function dictionaries(messages) {
      const entries = Object.entries(messages)
      return {
        zh: Object.fromEntries(entries.map(([key, [zh]]) => [key, zh])),
        en: Object.fromEntries(entries.map(([key, [, en]]) => [key, en])),
      }
    }

    const PANEL_LABELS = dictionaries({
      title: ['邻座', 'NextSeat'],
      thisComputer: ['本机', 'This computer'],
      destinations: ['分享去向', 'Share destinations'],
      room: ['房间', 'Room'],
      roomClosed: ['当前没有开放的房间', 'No room open'],
      roomAudience: ['房间访客可见', 'Visible to room guests'],
      inboxAudience: ['房间访客看不到', 'Private from room guests'],
      join: ['加入房间', 'Join a room'],
      joinCode: ['房间码或邀请链接', 'Room code or invite link'],
      joinPlaceholder: ['输入四位房间码，或粘贴链接', 'Enter a four-digit code or paste a link'],
      joining: ['正在查找…', 'Finding the room…'],
      joinMissing: ['附近没有找到这间房。请核对房间码，或向房主索取最新邀请链接。', 'No room found nearby. Check the code or ask the host for a current invite link.'],
      joinFound: ['找到的房间链接', 'Room link'],
      enterRoom: ['进入房间', 'Enter room'],
      nearby: ['附近的人', 'People nearby'],
      nearbyError: ['读不到附近的人。', 'Could not load nearby people.'],
      nearbyDisabled: ['本机未开启局域网发现。', 'Local network discovery is off on this computer.'],
      nearbyEmpty: ['同一 Wi-Fi 下打开邻座的人会出现在这里。', 'People who open NextSeat on the same Wi-Fi will appear here.'],
      neighbor: ['邻居', 'Nearby device'],
      loading: ['读取中…', 'Loading…'],
      refresh: ['刷新', 'Refresh'],
      stateError: ['读不到房间状态。', 'Could not load the room status.'],
      idleTitle: ['开个房间，大家就能分享', 'Open a room to share with guests'],
      idleDescription: ['拿到邀请链接的人可以在浏览器里收发内容。', 'People with an invite link can share from their browser.'],
      openRoom: ['开新房间', 'Open a room'],
      openAndInvite: ['开房并邀请', 'Open and invite'],
      opening: ['正在开房…', 'Opening the room…'],
      openError: ['开房失败。', 'Could not open the room.'],
      roomName: ['房间名', 'Room name'],
      hostName: ['我的称呼', 'Your name'],
      duration: ['开放时长', 'Room duration'],
      allowRelay: ['允许跨网络加入', 'Allow access from other networks'],
      roomCode: ['房间码', 'Room code'],
      copyRoomCode: ['复制房间码', 'Copy room code'],
      visitorsOnline: ['位访客在线', 'guests online'],
      noVisitors: ['等待访客加入', 'Waiting for guests'],
      timeLeft: ['还剩', 'Time left'],
      timeExpired: ['已到时间', 'Time expired'],
      hour: ['小时', 'h'],
      minute: ['分', 'min'],
      second: ['秒', 's'],
      invite: ['邀请访客', 'Invite guests'],
      settings: ['房间设置', 'Room settings'],
      participants: ['房间里的人', 'Room visitors'],
      online: ['在线', 'Online'],
      offline: ['离线', 'Offline'],
      roomFolder: ['房间文件目录', 'Room files folder'],
      closeRoom: ['关闭房间', 'Close room'],
      closeHint: ['关闭后，访客将无法继续收发，已有邀请链接会失效。', 'Guests will lose access and existing invite links will expire.'],
      closeConfirm: ['确认关闭', 'Confirm closure'],
      closeError: ['关闭房间失败。', 'Could not close the room.'],
      cancel: ['取消', 'Cancel'],
      dismiss: ['关闭', 'Close'],
      shrinkQr: ['缩小二维码', 'Shrink QR code'],
      enlargeQr: ['放大二维码', 'Enlarge QR code'],
      qr: ['访客邀请二维码', 'Guest invite QR code'],
      retryQr: ['重试二维码', 'Retry QR code'],
      loadingQr: ['正在加载二维码…', 'Loading QR code…'],
      localLink: ['本机预览链接', 'Local preview link'],
      localOnly: ['这台电脑只有本机地址。访客可以通过跨网络邀请加入。', 'This computer only has a loopback address. Use a cross-network link to invite guests.'],
      copyInvite: ['复制邀请文案', 'Copy invitation'],
      inviteText: ['来邻座房间', 'Join my NextSeat room'],
      relay: ['跨网络邀请', 'Cross-network invite'],
      relayDescription: ['开启后，持有外网链接的访客可以进房。单个文件最多 95 MiB。', 'Guests can join from other networks with the public link. Up to 95 MiB per file.'],
      relayLink: ['跨网络邀请链接', 'Cross-network invite link'],
      relayStarting: ['正在启动访客线路…', 'Starting cross-network access…'],
      relayFailed: ['访客线路未能启动。', 'Could not start cross-network access.'],
      openLink: ['打开', 'Open'],
      copyLink: ['复制', 'Copy'],
      copied: ['已复制', 'Copied'],
      copyError: ['复制失败，可以手动选中内容复制。', 'Could not copy. Select the content and copy it manually.'],
      attach: ['添加附件', 'Add attachment'],
      attachFile: ['文件', 'Files'],
      attachCard: ['提示词卡片', 'Prompt card'],
      attachSkill: ['技能包', 'Skill archive'],
      attachPack: ['便携插件包', 'Portable plugin pack'],
      attachPlugin: ['本地插件整包', 'Local plugin archive'],
      removeFile: ['移除附件', 'Remove attachment'],
      sendRoom: ['发到房间', 'Send to room'],
      sendInbox: ['发到收件箱', 'Send to inbox'],
      noteInput: ['留言', 'Note'],
      composePlaceholder: ['写条留言，或添加附件…', 'Write a note or add an attachment…'],
      stageAttachment: ['添加到草稿', 'Add to draft'],
      unfinishedCard: ['未完成的提示词', 'Unfinished prompt card'],
      clearDraft: ['移除旧草稿', 'Remove previous draft'],
      sentRoom: ['已发到房间', 'Sent to the room'],
      sentInbox: ['已发到收件箱', 'Sent to the inbox'],
      sendError: ['发送失败，请重试。', 'Could not send. Try again.'],
      fileLimit: ['单文件上限', 'File size limit'],
      fileTooLarge: ['文件超过单文件上限', 'The file exceeds the size limit of'],
      cardTitle: ['标题', 'Title'],
      cardTags: ['标签', 'Tags'],
      cardBody: ['提示词正文', 'Prompt text'],
      draftKept: ['上一间房的草稿已保留。', 'Your draft from the previous room is still here.'],
      moveDraft: ['改发收件箱', 'Move draft to inbox'],
      inboxDraftExists: ['收件箱已有草稿。请先发送或清空它。', 'Send or clear the existing inbox draft first.'],
      roomChanged: ['原房间已关闭或更换。', 'The original room has closed or changed.'],
      roomAlreadyOpen: ['已有房间开放，请使用当前房间。', 'A room is already open. Use the current room.'],
      roomFull: ['房间已满。', 'The room is full.'],
      me: ['我', 'Me'],
      guest: ['访客', 'Guest'],
      missingRoomItem: ['这条分享已经不在房间里。', 'This share is no longer in the room.'],
      installError: ['安装失败。', 'Could not install.'],
      installedRestart: ['已安装，重启 DSH 后生效。', 'Installed. Restart DSH to apply the changes.'],
      installed: ['已安装', 'Installed'],
      nothingToInstall: ['没有需要安装或启用的插件。', 'No plugins to install or enable.'],
      copyHash: ['复制校验前缀', 'Copy checksum prefix'],
      previewInstall: ['预览安装', 'Preview installation'],
      installLocal: ['装成本地插件', 'Install as local plugin'],
      installSkill: ['装成技能', 'Install as skill'],
      noAttachments: ['还没有附件', 'No attachments yet'],
      roomReady: ['房间准备好了', 'The room is ready'],
      roomReadyDescription: ['发条留言，或把要分享的资料放进来。', 'Write a note or add something to share.'],
      entryCount: ['条分享', 'shares'],
      allEntries: ['查看全部', 'View all'],
      attachmentsOnly: ['只看附件', 'Attachments only'],
      searchItems: ['搜索名称或说明', 'Search names or descriptions'],
      listError: ['读不到列表。', 'Could not load the list.'],
      noMatches: ['没有匹配项。', 'No items match.'],
      noSkills: ['本机没有可分享的技能。', 'No skills are available to share.'],
      noLocalPlugins: ['本机没有可整包分享的插件。', 'No local plugin archives are available to share.'],
      noPluginManager: ['这台电脑的 DSH 没有插件管理服务。', 'Plugin management is unavailable on this computer.'],
      noPortablePlugins: ['本机没有可打成便携包的插件。', 'No plugins can be packaged as portable here.'],
      pluginDisabled: ['已停用', 'Disabled'],
      generatePack: ['生成插件码', 'Generate plugin code'],
      copyPack: ['复制插件码', 'Copy plugin code'],
      packHint: ['选择插件生成插件码，可复制或添加到草稿。', 'Select plugins to generate a code you can copy or add to the draft.'],
      packError: ['插件码操作失败。', 'Could not process the plugin code.'],
      pluginCode: ['插件码', 'Plugin code'],
      installPack: ['安装插件码', 'Install from code'],
    })

    const INBOX_LABELS = dictionaries({
      title: ['电脑收件箱', 'Computer inbox'],
      source: ['本机和配对设备的分享', 'Shares from this computer and paired devices'],
      hint: ['在手机端邻座选这台电脑，再选电脑收件箱发送。', 'In NextSeat on your phone, select this computer and choose its inbox.'],
      loading: ['读取收件中…', 'Loading the inbox…'],
      loadError: ['读不到电脑收件箱。', 'Could not load the computer inbox.'],
      authRequired: ['连接未获授权，请重新登录或连接这台电脑。', 'Access denied. Sign in or reconnect to this computer.'],
      empty: ['收件箱还是空的', 'The inbox is empty'],
      uploadTooLarge: ['文件超过 2 GiB 上限', 'The file exceeds the 2 GiB limit'],
      uploadFull: ['收件箱已满', 'The inbox is full'],
      uploadError: ['上传失败', 'Upload failed'],
      uploadInterrupted: ['上传中断', 'Upload interrupted'],
      uploadSaving: ['正在保存到收件箱…', 'Saving to the inbox…'],
      savingRoom: ['正在保存到房间…', 'Saving to the room…'],
      uploaded: ['已发到收件箱', 'Sent to the inbox'],
      uploadedRoom: ['已发到房间', 'Sent to the room'],
      share: ['分享', 'Share'],
      file: ['文件', 'File'],
      skill: ['技能包', 'Skill archive'],
      plugin: ['本地插件包', 'Local plugin archive'],
      pack: ['插件码', 'Plugin code'],
      card: ['提示词', 'Prompt'],
      note: ['留言', 'Note'],
      device: ['配对设备', 'Paired device'],
      author: ['作者', 'Author'],
      saveFile: ['保存文件', 'Save file'],
      saveSkill: ['保存技能包', 'Save skill archive'],
      savePlugin: ['保存插件包', 'Save plugin archive'],
      view: ['查看全文', 'View full content'],
      hide: ['收起内容', 'Collapse content'],
      reading: ['读取全文中…', 'Loading the full content…'],
      readError: ['读不到全文', 'Could not load the full content'],
      missing: ['这条分享已经不在收件箱里', 'This share is no longer in the inbox'],
      copy: ['复制全文', 'Copy full content'],
      copySuccess: ['已复制', 'Copied'],
      copyError: ['复制失败，可以手动选中内容复制', 'Could not copy. Select the full content to copy it manually.'],
      previewPack: ['预览本机安装', 'Preview local installation'],
      previewPackError: ['读不到安装预览', 'Could not load the installation preview'],
      previewPackEmpty: ['插件码里没有可预览的项目。', 'This plugin code has no items to preview.'],
      import: ['导入提示词库', 'Import into prompt library'],
      imported: ['已导入提示词库', 'Imported into the prompt library'],
      duplicate: ['这张已经导入过了', 'This prompt has already been imported'],
      importError: ['导入失败', 'Import failed'],
      remove: ['删除', 'Delete'],
      removed: ['已删除', 'Deleted'],
      removeError: ['删除失败', 'Delete failed'],
      confirm: ['删除这条收件？', 'Delete this share?'],
      confirmRemove: ['确认删除', 'Confirm delete'],
      cancel: ['取消', 'Cancel'],
    })

    const INSTALL_LABELS = dictionaries({
      title: ['安装请求', 'Install request'],
      loadError: ['读不到安装请求，请刷新重试。', 'Could not load install requests. Refresh to try again.'],
      authRequired: [INBOX_LABELS.zh.authRequired, INBOX_LABELS.en.authRequired],
      pack: ['插件码', 'Plugin code'],
      skill: ['技能包', 'Skill archive'],
      plugin: ['本地插件包', 'Local plugin archive'],
      target: ['安装到', 'Install on'],
      computer: ['这台电脑', 'This computer'],
      phone: ['手机', 'Phone'],
      name: ['名称', 'Name'],
      skillId: ['技能 ID', 'Skill ID'],
      version: ['版本', 'Version'],
      unspecifiedVersion: ['未指定', 'Unspecified'],
      unpinnedVersion: ['未固定，安装时从源获取', 'Unpinned, resolved at install time'],
      size: ['大小', 'Size'],
      sha256: ['SHA-256', 'SHA-256'],
      action: ['操作', 'Action'],
      install: ['安装', 'Install'],
      enable: ['启用', 'Enable'],
      skip: ['跳过', 'Skip'],
      'manual-update': ['需手动升级', 'Manual update required'],
      changes: ['将执行的操作', 'Requested changes'],
      pending: ['待确认', 'Awaiting confirmation'],
      running: ['安装中', 'Installing'],
      succeeded: ['处理完成', 'Completed'],
      failed: ['安装失败', 'Installation failed'],
      rejected: ['已拒绝', 'Rejected'],
      cancelled: ['已取消', 'Cancelled'],
      approve: ['批准安装…', 'Approve install…'],
      confirm: ['确认批准', 'Confirm approval'],
      confirmHint: ['批准后，这台电脑将执行上面列出的安装或启用操作。', 'This computer will perform the install or enable actions above.'],
      reject: ['拒绝', 'Reject'],
      cancel: ['取消', 'Cancel'],
      submitting: ['正在提交…', 'Submitting…'],
      decisionError: ['提交决定失败，请刷新后重试。', 'Could not submit the decision. Refresh and try again.'],
      requestExpired: ['这条请求已过期，请在手机上重新发起。', 'This request expired. Submit a new request from your phone.'],
      anotherInstalling: ['另一条请求正在安装，完成后可再批准。', 'Another request is installing. You can approve this one when it finishes.'],
      installed: ['已安装或启用', 'Installed or enabled'],
      failedPackage: ['失败的项目', 'Failed package'],
      restart: ['重启 DSH 后生效。', 'Restart DSH to apply the changes.'],
    })
    const INBOX_KINDS = {
      file: { icon: 'file', save: 'saveFile' },
      skill: { icon: 'skill', save: 'saveSkill' },
      plugin: { icon: 'plugin', save: 'savePlugin' },
      pack: { icon: 'pack', readable: true },
      card: { icon: 'card', readable: true },
      note: { readable: true },
    }

    /* ---------------------------------------------------------------- */
    /* helpers                                                          */
    /* ---------------------------------------------------------------- */

    async function call(path, options) {
      const opts = options || {}
      const headers = Object.assign({ 'x-dsh-nearby': '1' }, opts.headers || {})
      if (opts.body && typeof opts.body === 'string' && !headers['content-type']) {
        headers['content-type'] = 'application/json'
      }
      let res
      try {
        res = await fetch(API + path, Object.assign({}, opts, { headers }))
      } catch (error) {
        if (opts.signal?.aborted) throw error
        throw new Error('host-unavailable')
      }
      const data = await res.json().catch(() => null)
      if (!res.ok || data?.ok !== true) {
        throw Object.assign(new Error(data?.error || data?.detail || 'HTTP ' + res.status), {
          status: res.status, code: data?.error, detail: data?.detail,
        })
      }
      return data
    }

    function isAccessDenied(status) {
      return status === 401 || status === 403
    }

    function useLabels({ subscribe, getLocale, translate }, dictionaries) {
      const locale = useSyncExternalStore(subscribe, getLocale)
      const labels = locale.startsWith('zh') ? dictionaries.zh : dictionaries.en
      function t(key, fallback) {
        const value = translate?.(key)
        return value && value !== key ? value : labels[key] ?? fallback
      }
      return { locale, t }
    }

    function useFileUploads({ onSuccess, onError }) {
      const [uploads, setUploads] = useState([])
      const active = useRef(new Map())

      useEffect(() => () => {
        for (const xhr of active.current.values()) {
          xhr.onabort = null
          xhr.abort()
        }
        active.current.clear()
      }, [])

      function uploadFiles(files, target) {
        const { key, roomId, path, maxBytes, tooLarge, errorText, interrupted } = target
        setUploads((current) => current.filter((item) => item.key !== key || !item.error))
        for (const entry of files) {
          const { id, file } = entry
          if (active.current.has(id)) continue
          const error = file.size > maxBytes ? tooLarge : ''
          const upload = { id, key, roomId, name: file.name, pct: 0, error }
          setUploads((current) => [...current, upload])
          if (error) continue

          function update(fields) {
            setUploads((current) => current.map((item) => item.id === id ? { ...item, ...fields } : item))
          }

          const xhr = new XMLHttpRequest()
          const query = new URLSearchParams({ name: file.name })
          if (roomId) query.set('roomId', roomId)
          function fail(message) {
            active.current.delete(id)
            update({ error: message })
            onError(message, upload)
          }
          xhr.upload.onprogress = (event) => {
            const total = event.lengthComputable ? event.total : file.size
            if (total > 0) update({ pct: Math.min(100, Math.floor(event.loaded / total * 100)) })
          }
          xhr.upload.onload = () => update({ pct: 100 })
          xhr.onload = () => {
            let data
            try {
              data = JSON.parse(xhr.responseText)
            } catch {
              // A proxy may return an error page instead of JSON.
            }
            if (xhr.status < 200 || xhr.status >= 300 || data?.ok !== true) {
              fail(errorText(data?.error || data?.detail, xhr.status))
              return
            }
            active.current.delete(id)
            setUploads((current) => current.filter((item) => item.id !== id))
            onSuccess(entry, upload)
          }
          xhr.onerror = xhr.onabort = () => fail(interrupted)
          active.current.set(id, xhr)
          try {
            xhr.open('POST', API + path + '?' + query)
            xhr.setRequestHeader('x-dsh-nearby', '1')
            xhr.setRequestHeader('content-type', 'application/octet-stream')
            xhr.send(file)
          } catch {
            fail(interrupted)
          }
        }
      }

      return { uploads, uploadFiles }
    }

    function UploadProgress({ uploads, saving }) {
      if (!uploads.length) return null
      return h('div', { className: 'dn-upload' }, uploads.map(({ id, name, pct, error }) =>
        h('div', { key: id },
          h('div', { className: 'dn-line', role: error ? 'alert' : undefined },
            name, ' · ', error || (pct === 100 ? saving : pct + '%'),
          ),
          error ? null : h('div', {
            className: 'dn-bar', role: 'progressbar', 'aria-label': name, 'aria-valuenow': pct,
            'aria-valuetext': pct === 100 ? saving : undefined,
          }, h('i', { style: { width: pct + '%' } })),
        ),
      ))
    }

    function fmtSize(n, binary = false) {
      if (!n) return '0 B'
      const units = binary ? ['B', 'KiB', 'MiB', 'GiB', 'TiB'] : ['B', 'KB', 'MB', 'GB', 'TB']
      let v = n
      let i = 0
      while (v >= 1024 && i < units.length - 1) {
        v /= 1024
        i += 1
      }
      return (i === 0 ? v : v.toFixed(v >= 10 ? 0 : 1)) + ' ' + units[i]
    }

    function fmtLeft(ms, t, withSeconds = true) {
      if (!(ms > 0)) return t('timeExpired')
      const minutes = Math.floor(ms / 60000)
      const seconds = Math.floor(ms % 60000 / 1000)
      const hours = Math.floor(minutes / 60)
      const units = []
      if (hours) units.push(hours + ' ' + t('hour'))
      if (minutes % 60 || !withSeconds && !hours) units.push(minutes % 60 + ' ' + t('minute'))
      if (withSeconds && !hours) units.push(seconds + ' ' + t('second'))
      return units.join(' ')
    }

    async function copyText(text, root) {
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(text)
          return
        } catch {
          // Try selection-based copy on LAN HTTP pages and restricted WebViews.
        }
      }
      const originalFocus = document.activeElement
      const field = document.createElement('textarea')
      field.className = 'dn-copy-buffer'
      field.readOnly = true
      field.value = text
      const container = root.querySelector('dialog[open] .dn-dialog-body') || root
      container.append(field)
      try {
        field.select()
        if (!document.execCommand('copy')) throw new Error('no-clipboard')
      } finally {
        field.remove()
        originalFocus?.focus({ preventScroll: true })
      }
    }

    const CSS = `
      .dn-root {
        flex: 1; min-height: 0; min-width: 0; overflow: hidden; position: relative;
        container-type: inline-size; color: var(--dsw-alias-label-primary);
        background: var(--dsw-alias-bg-base); font-size: 14px; line-height: 1.5;
        --dn-gutter: clamp(16px, 4cqi, 36px);
      }
      .dn-root *, .dn-root *::before, .dn-root *::after { box-sizing: border-box; }
      .dn-root [hidden] { display: none !important; }
      .dn-shell {
        display: grid; grid-template-columns: clamp(172px, 23%, 224px) minmax(0, 1fr);
        height: 100%; padding-top: var(--dsh-frame-top-clearance, 0px);
      }
      .dn-rail {
        display: flex; flex-direction: column; gap: 18px; padding: 18px 12px 14px;
        background: var(--dsw-alias-bg-layer-1); border-inline-end: 1px solid var(--dsw-alias-border-l2);
      }
      .dn-device, .dn-nav-btn, .dn-rail-action { display: flex; align-items: center; gap: 10px; min-width: 0; }
      .dn-device { padding: 3px 8px; }
      .dn-destinations { display: grid; gap: 4px; min-width: 0; }
      .dn-nav-btn, .dn-rail-action {
        text-align: start; width: 100%; padding: 8px; border: 1px solid transparent;
        border-radius: 10px; background: transparent; color: inherit; font: inherit; cursor: pointer;
      }
      .dn-nav-btn:hover, .dn-rail-action:hover, .dn-option:hover { background: var(--dsw-alias-interactive-bg-hover); }
      .dn-nav-btn[aria-current=page] {
        background: var(--dsw-alias-interactive-bg-active); border-color: var(--dsw-alias-border-l2);
      }
      .dn-nav-copy, .dn-copy { display: grid; gap: 1px; flex: 1; min-width: 0; overflow-wrap: anywhere; }
      .dn-nav-copy strong, .dn-nav-copy small {
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .dn-root small, .dn-meta { font-size: 12px; color: var(--dsw-alias-label-secondary); }
      .dn-rail-action { margin-top: auto; font-size: 13px; }
      .dn-icon { flex: none; vertical-align: middle; }
      .dn-mark, .dn-avatar {
        flex: none; display: grid; place-items: center; width: 34px; height: 34px; border-radius: 9px;
        background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary);
      }
      .dn-mark.muted { background: transparent; color: var(--dsw-alias-label-secondary); }
      .dn-avatar { width: 32px; height: 32px; border-radius: 50%; font-size: 13px; font-weight: 650; }
      .dn-avatar.mine { background: var(--dsw-alias-interactive-bg-active); }
      .dn-count, .dn-badge {
        display: inline-flex; align-items: center; min-height: 22px; padding: 0 7px; border-radius: 7px;
        background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 12px;
      }
      .dn-count { color: var(--dsw-alias-label-primary); }
      .dn-main { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; min-width: 0; min-height: 0; }
      .dn-header { border-bottom: 1px solid var(--dsw-alias-border-l2); }
      .dn-inner { width: 100%; max-width: 872px; margin-inline: auto; padding-inline: var(--dn-gutter); }
      .dn-context {
        display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
        gap: 10px 16px; min-height: 91px; padding-block: 14px;
      }
      .dn-context-copy { display: grid; gap: 4px; min-width: 0; }
      .dn-heading { margin: 0; font-size: clamp(19px, 3.2cqi, 26px); line-height: 1.15; overflow-wrap: anywhere; }
      .dn-context-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; }
      .dn-dot { width: 7px; height: 7px; flex: none; border-radius: 50%; background: var(--dsw-alias-state-success-primary); }
      .dn-dot.off { background: var(--dsw-alias-state-idle-primary); }
      .dn-stream { overflow: auto; min-height: 0; overscroll-behavior: contain; scrollbar-gutter: stable; }
      .dn-stream-body { padding-block: 16px 22px; min-height: 100%; display: flex; flex-direction: column; gap: 12px; }
      .dn-stream-tools { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
      .dn-day { display: block; margin: 8px 0 3px; color: var(--dsw-alias-label-secondary); font-size: 12px; font-weight: 500; }
      .dn-empty {
        display: grid; justify-items: center; align-content: center; gap: 8px; flex: 1;
        margin-block: 24px; text-align: center; color: var(--dsw-alias-label-secondary);
      }
      .dn-empty > .dn-mark { width: 48px; height: 48px; border-radius: 13px; margin-bottom: 4px; }
      .dn-empty h2 { margin: 0; color: var(--dsw-alias-label-primary); font-size: 17px; }
      .dn-empty p { margin: 0; max-width: 350px; }
      .dn-empty .dn-acts { justify-content: center; margin-top: 6px; }
      .dn-entry { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 10px; }
      .dn-entry-meta { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 9px; margin: 0 0 5px; }
      .dn-note { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
      .dn-snippet, .dn-desc { color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
      .dn-snippet { white-space: pre-wrap; margin: 8px 0 0; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
      .dn-attachment { padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 11px; background: var(--dsw-alias-bg-layer-1); }
      .dn-attachment-top { display: flex; align-items: center; gap: 9px; }
      .dn-attachment-title { margin: 0; font-size: 14px; line-height: 1.35; }
      .dn-attachment-controls { margin-top: 8px; }
      .dn-attachment-top + .dn-attachment-controls { margin-top: 9px; }
      .dn-inbox-content, .dn-code {
        margin: 8px 0; padding: 8px 10px; max-height: 240px; overflow: auto; white-space: pre-wrap;
        overflow-wrap: anywhere; font-size: 12px; color: var(--dsw-alias-label-primary);
        background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px;
      }
      .dn-tags, .dn-acts { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
      .dn-tags { margin-top: 7px; }
      .dn-install-details {
        display: grid; grid-template-columns: minmax(0, max-content) minmax(0, 1fr); gap: 3px 12px;
        margin: 8px 0 0; font-size: 12px; overflow-wrap: anywhere;
      }
      .dn-install-details dt { color: var(--dsw-alias-label-secondary); }
      .dn-install-details dd { margin: 0; }
      .dn-plan { list-style: none; margin: 8px 0 0; padding: 0; overflow-wrap: anywhere; }
      .dn-plan li { padding: 6px 0; border-top: 1px solid var(--dsw-alias-border-l1); }
      .dn-install-state[data-status=pending] { color: var(--dsw-alias-label-primary); }
      .dn-install-state[data-status=failed] { color: var(--dsw-alias-state-error-primary); }
      .dn-btn {
        display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 36px;
        padding: 6px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px;
        background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary);
        font: inherit; font-size: 13px; font-weight: 550; cursor: pointer; text-decoration: none;
      }
      .dn-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
      .dn-btn.primary { background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); }
      .dn-btn.primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); }
      .dn-btn.small { min-height: 31px; padding: 4px 9px; font-size: 12px; }
      .dn-btn.naked { border-color: transparent; background: transparent; }
      .dn-btn.danger { color: var(--dsw-alias-state-error-primary); }
      .dn-btn.icon { min-width: 36px; padding-inline: 8px; }
      .dn-btn:disabled { opacity: .52; cursor: default; }
      .dn-root :is(button, a, input, select, textarea, [tabindex]):focus-visible {
        outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px;
      }
      .dn-input, .dn-select, .dn-textarea {
        display: block; min-width: 0; width: 100%; padding: 7px 9px; border: 1px solid var(--dsw-alias-border-l2);
        border-radius: 8px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit;
      }
      .dn-textarea { resize: vertical; }
      .dn-label { display: grid; gap: 5px; margin: 0; color: var(--dsw-alias-label-secondary); font-size: 13px; }
      .dn-label > :is(input, select, textarea) { color: var(--dsw-alias-label-primary); }
      .dn-label-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
      .dn-compose-shell { border-top: 1px solid var(--dsw-alias-border-l2); }
      .dn-composer { padding-block: 10px 14px; display: grid; gap: 7px; }
      .dn-audience { display: flex; align-items: center; gap: 6px; }
      .dn-compose-line {
        display: flex; align-items: end; gap: 6px; padding: 5px; border: 1px solid var(--dsw-alias-border-l2);
        border-radius: 12px; background: var(--dsw-alias-bg-layer-1);
      }
      .dn-compose-line:focus-within { border-color: var(--dsw-alias-border-selected); }
      .dn-compose-input {
        flex: 1; min-width: 0; min-height: 36px; max-height: 104px; padding: 7px 8px;
        border: 0; background: transparent; color: inherit; font: inherit; resize: none; field-sizing: content;
      }
      .dn-compose-input:focus-visible { outline-offset: -2px; border-radius: 7px; }
      .dn-draft-files { display: flex; flex-wrap: wrap; gap: 6px; max-height: 88px; overflow: auto; }
      .dn-draft-file {
        display: inline-flex; align-items: center; min-width: 0; max-width: 100%; gap: 6px;
        padding-inline-start: 8px; background: var(--dsw-alias-bg-layer-2); border-radius: 8px;
      }
      .dn-draft-file :is(span, .dn-pill-edit) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .dn-pill-edit { border: 0; background: transparent; color: inherit; font: inherit; cursor: pointer; text-decoration: underline; }
      .dn-warn, .dn-status { border-radius: 8px; padding: 7px 10px; overflow-wrap: anywhere; }
      .dn-warn { color: var(--dsw-alias-state-error-primary); background: var(--dsw-alias-bg-layer-2); }
      .dn-status { color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); }
      .dn-warn > .dn-acts, .dn-status > .dn-acts { margin-top: 7px; }
      .dn-upload { display: grid; gap: 5px; max-height: 96px; overflow: auto; color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .dn-line { overflow-wrap: anywhere; }
      .dn-line[role=alert] { color: var(--dsw-alias-state-error-primary); }
      .dn-bar { height: 4px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); }
      .dn-bar i { display: block; height: 100%; border-radius: inherit; background: var(--dsw-alias-brand-primary); }
      .dn-toast {
        position: absolute; z-index: 2; inset-inline-end: 14px; inset-block-start: calc(var(--dsh-frame-top-clearance, 0px) + 8px);
        width: max-content; max-width: calc(100% - 28px); padding: 9px 14px; border-radius: 10px;
        border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-overlay); overflow-wrap: anywhere;
      }
      .dn-dialog {
        margin: auto; width: min(510px, calc(100vw - 28px)); max-height: min(680px, calc(100dvh - 32px));
        padding: 0; overflow: auto; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-overlay);
        border: 1px solid var(--dsw-alias-border-l2); border-radius: 15px;
      }
      .dn-dialog::backdrop { background: color-mix(in srgb, var(--dsw-alias-label-primary) 22%, transparent); }
      .dn-dialog-head {
        position: sticky; z-index: 1; top: 0; display: flex; align-items: center; justify-content: space-between;
        gap: 12px; padding: 10px 16px; border-bottom: 1px solid var(--dsw-alias-border-l2); background: inherit;
      }
      .dn-dialog-head h2 { margin: 0; font-size: 17px; overflow-wrap: anywhere; }
      .dn-dialog-body, .dn-form { display: grid; gap: 11px; }
      .dn-dialog-body { padding: 14px 16px 16px; }
      .dn-dialog-body p, .dn-dialog-body h3 { margin: 0; }
      .dn-dialog-body h3 { font-size: 14px; }
      .dn-form-actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 6px; }
      .dn-option {
        width: 100%; min-width: 0; display: flex; align-items: center; gap: 9px; margin: 0; padding: 7px 8px;
        text-align: start; font: inherit; color: inherit; background: transparent; cursor: pointer;
        border: 1px solid var(--dsw-alias-border-l2); border-radius: 9px;
      }
      .dn-option.aux { cursor: default; }
      .dn-option.aux:hover { background: transparent; }
      .dn-section-list { display: grid; gap: 6px; }
      .dn-check { display: flex; gap: 7px; align-items: start; cursor: pointer; }
      .dn-check input, .dn-option input { flex: none; accent-color: var(--dsw-alias-brand-primary); }
      .dn-qr-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
      .dn-room-code { display: block; font-size: 29px; font-weight: 650; letter-spacing: .13em; }
      .dn-qr { display: block; width: 108px; height: 108px; border-radius: 4px; }
      .dn-qr.big { width: min(56vw, 220px); height: auto; }
      .dn-link-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
      .dn-link-row input { flex: 1 1 150px; font-size: 12px; }
      .dn-relay { border-top: 1px solid var(--dsw-alias-border-l2); padding-top: 8px; }
      .dn-relay summary { cursor: pointer; padding: 4px 0; }
      .dn-relay > div { display: grid; gap: 7px; margin-top: 7px; }
      .dn-path { font-size: 12px; overflow-wrap: anywhere; }
      .dn-copy-buffer { position: fixed; inset: 0 auto auto 0; opacity: 0; pointer-events: none; }
      @container (max-width: 650px) {
        .dn-shell { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
        .dn-rail {
          display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px; padding: 6px var(--dn-gutter);
          border-inline-end: 0; border-bottom: 1px solid var(--dsw-alias-border-l2);
        }
        .dn-device { display: none; }
        .dn-destinations { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .dn-nav-btn { gap: 4px; padding: 5px; }
        .dn-nav-btn .dn-mark { width: 26px; height: 26px; }
        .dn-rail-action { margin: 0; align-self: stretch; width: auto; }
        .dn-context { min-height: 75px; padding-block: 10px; }
      }
      @container (max-width: 420px) {
        .dn-root .dn-shell { --dn-gutter: 12px; }
        .dn-nav-btn > .dn-mark { display: none; }
        .dn-nav-copy small { font-size: 10px; }
        .dn-rail-action { padding-inline: 5px; font-size: 12px; }
        .dn-rail-action .dn-icon { display: none; }
        .dn-entry { gap: 7px; }
        .dn-avatar { width: 26px; height: 26px; }
        .dn-compose-line .dn-btn { font-size: 12px; }
      }
    `

    function isRemoteClient() {
      try {
        const h = (window.location && window.location.hostname) || ''
        if (!h || h === 'localhost' || h === '127.0.0.1' || h === '::1' || /\.local$/i.test(h)) return false
        if (/^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h)) return false
        if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return false
        if (/^(fe80|fc|fd)/i.test(h)) return false
        return true
      } catch {
        return false
      }
    }

    const ICONS = {
      room: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M22 21v-2a4 4 0 0 0-3-4M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM16 3a4 4 0 0 1 0 8',
      inbox: 'm4 4-2 9v6a1 1 0 0 0 1 1h18a1 1 0 0 0 1-1v-6l-2-9ZM2 13h6l2 3h4l2-3h6',
      desktop: 'M3 4h18v13H3zM12 17v4m-4 0h8',
      join: 'M10 3H4v18h6m-2-9h14m-4-4 4 4-4 4',
      file: 'M14 2H5v20h14V7zM14 2v6h5M8 12h8m-8 4h8',
      card: 'M3 5h18v14H3zM7 9h7m-7 4h10',
      skill: 'm12 2 9 5v10l-9 5-9-5V7zm0 10v10m9-15-9 5-9-5m5-2 9 5',
      pack: 'M4 4h16v16H4zM8 9l-3 3 3 3m8-6 3 3-3 3m-3-7-2 10',
      plugin: 'M10 2v5m4-5v5M7 7h10v4a5 5 0 0 1-10 0zM12 16v6',
      lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3',
      invite: 'M15 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM20 8v8m-4-4h8',
      plus: 'M12 5v14M5 12h14',
      close: 'm6 6 12 12M18 6 6 18',
      more: 'M5 12h.01M12 12h.01M19 12h.01',
      send: 'M4 12h15m-6-6 6 6-6 6',
      download: 'M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4',
      refresh: 'M20 11a8 8 0 1 0-2 6m2-12v6h-6',
    }

    function Icon({ name, size = 18 }) {
      return h('svg', {
        className: 'dn-icon', width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: name === 'more' ? 3 : 1.65,
        strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      }, h('path', { d: ICONS[name] }))
    }

    function Mark({ name, muted = false }) {
      return h('span', { className: 'dn-mark' + (muted ? ' muted' : '') }, h(Icon, { name }))
    }

    function Button({ variant = '', glyph, label, children, ...props }) {
      const className = 'dn-btn ' + variant + (label ? ' icon' : '')
      return h('button', { type: 'button', className, 'aria-label': label, title: label, ...props },
        glyph ? h(Icon, { name: glyph, size: children ? 15 : 18 }) : null, children,
      )
    }

    function Empty({ glyph, title, description, children }) {
      return h('div', { className: 'dn-empty' },
        h(Mark, { name: glyph }), h('h2', null, title),
        description ? h('p', null, description) : null,
        children ? h('div', { className: 'dn-acts' }, children) : null,
      )
    }

    function usePoll(path, interval, enabled = true) {
      const [data, setData] = useState(null)
      const [error, setError] = useState(null)
      const read = useRef(null)
      const load = useCallback(async (replace) => {
        if (!enabled || (read.current && !replace)) return
        read.current?.abort()
        const controller = new AbortController()
        read.current = controller
        try {
          const result = await call(path, { signal: controller.signal, cache: 'no-store' })
          if (controller.signal.aborted) return
          if (result.ok !== true) throw new Error('bad-response')
          setData(result)
          setError(null)
        } catch (error) {
          if (controller.signal.aborted) return
          if (isAccessDenied(error.status)) setData(null)
          setError(error)
        } finally {
          if (read.current === controller) read.current = null
        }
      }, [path, enabled])

      useEffect(() => {
        if (!enabled) return
        function visible() {
          if (document.visibilityState !== 'hidden') void load(false)
        }
        visible()
        const timer = setInterval(visible, interval)
        document.addEventListener('visibilitychange', visible)
        return () => {
          clearInterval(timer)
          document.removeEventListener('visibilitychange', visible)
        }
      }, [interval, enabled, load])

      useEffect(() => () => {
        read.current?.abort()
        read.current = null
      }, [path, enabled])

      return { data, setData, error, refresh: () => load(true) }
    }

    function Stamp({ at, locale }) {
      if (!at) return null
      const date = new Date(at)
      return h('time', {
        className: 'dn-meta', dateTime: date.toISOString(), title: date.toLocaleString(locale),
      }, date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' }))
    }

    function Entry({ at, author, own, locale, children, entryId, kind }) {
      return h('article', { className: 'dn-entry', 'data-entry': entryId, 'data-kind': kind },
        h('span', { className: 'dn-avatar' + (own ? ' mine' : ''), 'aria-hidden': true }, Array.from(author)[0]),
        h('div', null,
          h('div', { className: 'dn-entry-meta' }, h('strong', null, author), h(Stamp, { at, locale })),
          children,
        ),
      )
    }

    function Attachment({ glyph, title, meta, badge, action, children }) {
      return h('div', { className: 'dn-attachment' },
        h('div', { className: 'dn-attachment-top' },
          h(Mark, { name: glyph }),
          h('div', { className: 'dn-copy' }, h('h3', { className: 'dn-attachment-title' }, title), h('small', null, meta)),
          badge, action,
        ),
        children,
      )
    }

    function PlanRows({ rows, t, label, showUnpinned }) {
      return h('ul', { className: 'dn-plan', 'aria-label': label }, rows.map((row) =>
        h('li', { key: row.name },
          h('code', null, row.name),
          h('div', { className: 'dn-meta' }, [
            row.version || (showUnpinned ? t(row.action === 'install' ? 'unpinnedVersion' : 'unspecifiedVersion') : ''),
            t(row.action, row.action), row.note,
          ].filter(Boolean).join(' · ')),
        ),
      ))
    }

    function getText(item) {
      return item?.card?.body ?? item?.pack?.code ?? item?.text
    }

    function ContentEntry({ item, roomId, isInbox, locale, t, labels, actions }) {
      const [details, setDetails] = useState(null)
      const [expanded, setExpanded] = useState(false)
      const [confirming, setConfirming] = useState(false)
      const [pending, setPending] = useState('')
      const [imported, setImported] = useState(false)
      const [packPreview, setPackPreview] = useState(null)
      const [error, setError] = useState('')
      const contentId = useId()
      const confirmId = useId()
      const kind = Object.hasOwn(INBOX_KINDS, item.kind) ? item.kind : 'share'
      const type = INBOX_KINDS[kind] || {}
      const title = item.title || item.name || t(kind)
      const own = item.dir === 'to-guests' || item.dir === 'from-host'
      const author = own ? labels('me') : item.from || (isInbox ? t('device') : labels('guest'))
      const base = isInbox ? INBOX : ''
      const query = '?' + new URLSearchParams(isInbox ? { id: item.id } : { id: item.id, roomId })
      const note = kind === 'note'
      const preview = note ? item.text || item.preview : item.preview
      const text = getText(details) ?? (note && !item.truncated ? preview : undefined)
      const tags = details?.card?.tags ?? item.tags

      async function perform(which, fallback, run) {
        setError('')
        setPending(which)
        try {
          await run()
        } catch (error) {
          if (error.message === 'not-found') {
            if (isInbox) actions.removeInbox(item.id)
            actions.say(isInbox ? t('missing') : labels('missingRoomItem'), true)
          } else if (error.message === 'room-changed') {
            setError(labels('roomChanged'))
            void actions.refreshRoom()
          } else {
            setError(isAccessDenied(error.status) ? t('authRequired') : error.detail || fallback)
          }
        } finally {
          setPending('')
        }
      }

      async function toggleDetails() {
        if (expanded || details) {
          setExpanded(!expanded)
          return
        }
        await perform('read', t('readError'), async () => {
          const result = await call(base + '/item' + query)
          if (typeof getText(result.item) !== 'string') throw new Error('bad-response')
          setDetails(result.item)
          setExpanded(true)
        })
      }

      async function importPrompt() {
        await perform('import', t('importError'), async () => {
          const result = await post(base + '/import', isInbox ? { id: item.id } : { id: item.id, roomId })
          if (result.ok !== true) throw new Error('bad-response')
          setImported(true)
          actions.say(t(result.duplicate ? 'duplicate' : 'imported'))
        })
      }

      async function previewPack() {
        const code = details?.pack?.code || item.pack?.code
        if (!isInbox) {
          actions.openPack(code, roomId)
          return
        }
        await perform('pack', t('previewPackError'), async () => {
          const result = await post('/preview-plugins', { code })
          if (!Array.isArray(result.rows)) throw new Error('bad-response')
          setPackPreview(result.rows)
        })
      }

      async function remove() {
        await perform('remove', t('removeError'), async () => {
          const result = await post(INBOX + '/remove', { id: item.id })
          if (result.ok !== true) throw new Error('bad-response')
          actions.removeInbox(item.id)
          actions.say(t('removed'))
        })
      }

      async function install(path) {
        await perform('install', labels('installError'), async () => {
          const result = await post(path, { id: item.id, roomId })
          if (result.ok !== true) throw new Error('bad-response')
          actions.say(labels(result.application === 'restart-required' ? 'installedRestart' : 'installed'))
        })
      }

      const download = type.save ? h('a', {
        className: 'dn-btn small', href: API + base + '/file' + query, download: item.name || '',
      }, h(Icon, { name: 'download', size: 15 }), t(type.save)) : null
      const copyFull = () => actions.copy(text, { success: t('copySuccess'), error: t('copyError') })
      const more = h(Button, {
        variant: 'small naked', disabled: !!pending, 'aria-expanded': expanded, 'aria-controls': contentId,
        onClick: toggleDetails,
      }, t(pending === 'read' ? 'reading' : expanded ? 'hide' : 'view'))
      const removeButton = isInbox ? h(Button, {
        variant: 'small naked', disabled: !!pending, 'aria-expanded': confirming, 'aria-controls': confirmId,
        onClick: () => setConfirming(!confirming),
      }, t('remove')) : null
      const confirmRemoval = isInbox ? h('div', { id: confirmId, hidden: !confirming, className: 'dn-status dn-attachment-controls', role: 'group', 'aria-label': t('confirm') },
        t('confirm'), h('div', { className: 'dn-acts' },
          h(Button, { variant: 'small', disabled: !!pending, onClick: () => setConfirming(false) }, t('cancel')),
          h(Button, { variant: 'small danger', disabled: !!pending, onClick: remove }, t('confirmRemove')),
        ),
      ) : null
      const extra = h('div', { id: contentId, hidden: !expanded }, expanded ? h(React.Fragment, null,
        details?.card?.author ? h('div', { className: 'dn-meta' }, t('author') + ' ' + details.card.author) : null,
        h('pre', { className: 'dn-inbox-content', tabIndex: 0 }, kind === 'pack' ? h('code', null, text) : text),
        h('div', { className: 'dn-acts' },
          h(Button, { variant: 'small', onClick: copyFull }, t('copy')),
          kind === 'pack' && details?.pack?.code && (isInbox || !item.pack?.code)
            ? h(Button, { variant: 'small', disabled: !!pending, onClick: previewPack }, t('previewPack')) : null,
        ),
        packPreview ? packPreview.length
          ? h(PlanRows, { rows: packPreview, label: t('previewPack'), t: actions.installLabels })
          : h('div', { className: 'dn-meta', role: 'status' }, t('previewPackEmpty')) : null,
      ) : null)
      const errorNode = error ? h('p', { role: 'alert', className: 'dn-warn dn-attachment-controls' }, error) : null

      return h(Entry, { at: item.at, author, own, locale, entryId: item.id, kind }, note
        ? h(React.Fragment, null,
            !expanded ? h('p', { className: 'dn-note' }, preview || t('note'), item.truncated && '…') : null,
            h('div', { className: 'dn-acts' },
              item.truncated ? more : h(Button, { variant: 'small naked', onClick: copyFull, disabled: typeof text !== 'string' }, t('copy')),
              removeButton,
            ),
            extra, confirmRemoval, errorNode,
          )
        : h(Attachment, { glyph: type.icon || 'file', title, meta: [t(kind), type.save && fmtSize(item.size)].filter(Boolean).join(' · '), action: download },
            !expanded && preview ? h('p', { className: 'dn-snippet' }, preview) : null,
            tags?.length ? h('div', { className: 'dn-tags' }, tags.map((tag, index) => h('span', { className: 'dn-badge', key: index }, tag))) : null,
            h('div', { className: 'dn-acts dn-attachment-controls' },
              type.readable ? more : null,
              kind === 'card' ? h(Button, {
                variant: 'small', disabled: !!pending || imported, onClick: importPrompt,
              }, t(imported ? 'imported' : 'import')) : null,
              !isInbox && kind === 'file' ? h(Button, {
                variant: 'small naked', onClick: () => actions.copy(item.sha256 ? 'sha256:' + item.sha256 : item.name),
              }, labels('copyHash')) : null,
              !isInbox && kind === 'pack' && item.pack?.code ? h(Button, {
                variant: 'small', onClick: previewPack,
              }, labels('previewInstall')) : null,
              !isInbox && kind === 'plugin' ? h(Button, {
                variant: 'small', disabled: !!pending, onClick: () => install('/install-local-plugin'),
              }, labels('installLocal')) : null,
              !isInbox && (kind === 'skill' || kind === 'file' && /\.zip$/i.test(item.name || '')) ? h(Button, {
                variant: 'small', disabled: !!pending, onClick: () => install('/install-skill'),
              }, labels('installSkill')) : null,
              removeButton,
            ),
            extra, confirmRemoval, errorNode,
          ),
      )
    }

    function InstallRequestItem({ request, locale, t, confirming, busy, hasRunning, onConfirm, decide, error }) {
      const { kind, title, status, from, target, createdAt, details = {}, result } = request
      const confirmId = useId()
      const isPack = kind === 'pack'
      const statusLabel = t(status, status)

      function field(key, value) {
        if (value === undefined || value === null || value === '') return null
        return h(React.Fragment, { key }, h('dt', null, t(key, key)), h('dd', null, value))
      }

      return h(Entry, {
        at: createdAt, author: from || t('phone'), locale, entryId: request.id, kind: 'install-request',
      }, h(Attachment, {
        glyph: INBOX_KINDS[kind]?.icon || 'skill', title: title || t(kind, kind),
        meta: t('title') + ' · ' + t(kind, kind),
        badge: h('span', { className: 'dn-badge dn-install-state', role: 'status', 'data-status': status }, statusLabel),
      },
        h('dl', { className: 'dn-install-details' },
          field('target', target || t('computer')),
          field('name', details.name !== title ? details.name : null),
          field('skillId', kind === 'skill' && details.id !== title ? details.id : null),
          field('version', isPack ? null : details.version || t('unspecifiedVersion')),
          field('action', isPack ? null : t('install')),
          field('size', typeof details.size === 'number' ? fmtSize(details.size) : null),
          field('sha256', details.sha256 ? h('code', null, details.sha256) : null),
        ),
        details.description ? h('p', { className: 'dn-snippet' }, details.description) : null,
        details.rows?.length ? h(PlanRows, { rows: details.rows, t, label: t('changes'), showUnpinned: true }) : null,
        result ? h(React.Fragment, null,
          h('dl', { className: 'dn-install-details' }, field('installed', result.installed), field('failedPackage', result.failed)),
          result.error ? h('div', { className: 'dn-warn dn-attachment-controls' }, result.error) : null,
          result.restart || result.application === 'restart-required'
            ? h('div', { className: 'dn-status dn-attachment-controls' }, t('restart')) : null,
        ) : null,
        status === 'pending' ? h(React.Fragment, null,
          h('div', { className: 'dn-acts dn-attachment-controls' },
            h(Button, { variant: 'small', disabled: !!busy, onClick: () => decide(false) }, t('reject')),
            h(Button, {
              variant: 'primary small', disabled: !!busy || hasRunning, 'aria-expanded': confirming,
              'aria-controls': confirmId, onClick: onConfirm,
            }, busy === request.id ? t('submitting') : t('approve')),
          ),
          h('div', { className: 'dn-status dn-attachment-controls', id: confirmId, hidden: !confirming },
            t('confirmHint'),
            h('div', { className: 'dn-acts' },
              h(Button, { variant: 'small', disabled: !!busy, onClick: onConfirm }, t('cancel')),
              h(Button, { variant: 'primary small', disabled: !!busy || hasRunning, onClick: () => decide(true) }, t('confirm')),
            ),
          ),
        ) : null,
        error ? h('div', { className: 'dn-warn dn-attachment-controls', role: 'alert' }, error) : null,
      ))
    }

    function Stream({ children, streamKey, newest, length, label }) {
      const stream = useRef(null)
      const nearBottom = useRef(true)

      useLayoutEffect(() => {
        nearBottom.current = true
        stream.current.scrollTop = stream.current.scrollHeight
      }, [streamKey])
      useLayoutEffect(() => {
        if (nearBottom.current) stream.current.scrollTop = stream.current.scrollHeight
      }, [newest, length])

      return h('section', {
        ref: stream, className: 'dn-stream', tabIndex: 0, 'aria-label': label,
        onScroll: ({ currentTarget }) => {
          nearBottom.current = currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight < 50
        },
      }, h('div', { className: 'dn-inner dn-stream-body' }, children))
    }

    function Sheet({ title, name, onDismiss, closeLabel, children }) {
      const ref = useRef(null)
      const titleId = useId()
      const closeRef = useRef(null)
      useLayoutEffect(() => {
        const dialog = ref.current
        dialog.showModal()
        return () => dialog.close()
      }, [])
      useLayoutEffect(() => {
        const target = ref.current.querySelector('[data-initial-focus]') || closeRef.current
        target?.focus({ preventScroll: true })
      }, [name])
      return h('dialog', {
        ref, className: 'dn-dialog', 'data-sheet': name, 'aria-labelledby': titleId,
        onCancel: (event) => { event.preventDefault(); onDismiss() },
      },
        h('div', { className: 'dn-dialog-head' }, h('h2', { id: titleId }, title),
          h('button', { ref: closeRef, type: 'button', className: 'dn-btn naked icon', 'aria-label': closeLabel, onClick: onDismiss }, h(Icon, { name: 'close' })),
        ),
        h('div', { className: 'dn-dialog-body' }, children),
      )
    }

    const EMPTY_CARD = { title: '', tags: '', body: '' }
    const EMPTY_DRAFT = { note: '', card: EMPTY_CARD, cardReady: false, files: [], extras: [], error: '' }
    const BUSY_UPLOAD = (upload) => !upload.error
    const ROOM_ATTACHMENT_PATHS = { skill: '/share-skill', pack: '/share-pack', plugin: '/share-local-plugin' }

    function hasCardDraft(card) {
      return Boolean(card.title.trim() || card.body.trim() || card.tags.trim())
    }

    function hasDraft(draft) {
      return Boolean(draft.note.trim() || hasCardDraft(draft.card) || draft.files.length || draft.extras.length)
    }

    function post(path, body) {
      return call(path, { method: 'POST', body: JSON.stringify(body) })
    }

    function operationError(error, t, inbox, fallback) {
      if (isAccessDenied(error.status)) return inbox('authRequired')
      const code = error.code || error.message
      if (code === 'inbox-full') return inbox('uploadFull')
      if (code === 'room-changed' || code === 'no-room') return t('roomChanged')
      if (code === 'room-already-open' || code === 'room-opening') return t('roomAlreadyOpen')
      if (code === 'room-full' || error.status === 507) return t('roomFull')
      return error.detail || fallback
    }

    function useAction() {
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const working = useRef(false)
      async function run(action, onError) {
        if (working.current) return
        working.current = true
        setBusy(true)
        setError('')
        try {
          await action()
        } catch (error) {
          setError(onError(error))
        } finally {
          working.current = false
          setBusy(false)
        }
      }
      return { busy, error, clearError: () => setError(''), run }
    }

    function useOnce(path, revision = '') {
      const [result, setResult] = useState(null)
      const [error, setError] = useState(null)
      const [attempt, setAttempt] = useState(0)
      useEffect(() => {
        const controller = new AbortController()
        call(path, { signal: controller.signal, cache: 'no-store' }).then((data) => {
          if (!controller.signal.aborted) setResult({ path, revision, attempt, data })
        }).catch((error) => {
          if (!controller.signal.aborted) setError({ path, revision, attempt, error })
        })
        return () => controller.abort()
      }, [path, revision, attempt])
      return {
        data: result?.path === path && result.revision === revision && result.attempt === attempt ? result.data : null,
        error: error?.path === path && error.revision === revision && error.attempt === attempt ? error.error : null,
        retry: () => setAttempt((current) => current + 1),
      }
    }

    function Notice({ error, children }) {
      return h('div', { className: error ? 'dn-warn' : 'dn-status', role: error ? 'alert' : 'status' }, children)
    }

    function Composer({ target, draft, uploads, saving, busy, t, onChange, onSend, onAttach, onEditCard }) {
      const activeUpload = uploads.some(BUSY_UPLOAD)
      const sendLabel = t(target.roomId ? 'sendRoom' : 'sendInbox')
      const cardPresent = hasCardDraft(draft.card)
      const cardReady = draft.cardReady && draft.card.body.trim()
      const controlsDisabled = busy || activeUpload
      const canSend = !controlsDisabled && !!(draft.note.trim() || draft.files.length || draft.extras.length || cardReady)
      function draftAttachment({ id, kind, title, edit, remove }) {
        return h('div', { className: 'dn-draft-file', key: id || 'card', 'data-staged': kind },
          h(Icon, { name: kind, size: 14 }),
          edit ? h('button', { className: 'dn-pill-edit', type: 'button', disabled: controlsDisabled, onClick: edit, title }, title)
            : h('span', { title }, title),
          h(Button, {
            variant: 'small naked', glyph: 'close', label: t('removeFile') + ' ' + title,
            disabled: controlsDisabled, onClick: () => onChange(target.key, remove),
          }),
        )
      }
      function submit(event) {
        event.preventDefault()
        if (canSend) onSend(target, draft)
      }
      return h('footer', { className: 'dn-compose-shell' }, h('form', {
        className: 'dn-inner dn-composer', 'data-composer': target.roomId ? 'room' : 'inbox', onSubmit: submit,
      },
        h('small', { className: 'dn-audience' }, h(Icon, { name: target.roomId ? 'room' : 'lock', size: 15 }),
          t(target.roomId ? 'roomAudience' : 'inboxAudience'),
        ),
        cardPresent || draft.files.length || draft.extras.length ? h('div', { className: 'dn-draft-files' },
          cardPresent ? draftAttachment({
            kind: 'card', title: cardReady ? draft.card.title.trim() || t('attachCard') : t('unfinishedCard'),
            edit: onEditCard, remove: (current) => ({ ...current, card: EMPTY_CARD, cardReady: false }),
          }) : null,
          ...draft.files.map(({ id, file }) => draftAttachment({
            id, kind: 'file', title: file.name,
            remove: (current) => ({ ...current, files: current.files.filter((entry) => entry.id !== id) }),
          })),
          ...draft.extras.map(({ id, kind, title }) => draftAttachment({
            id, kind, title,
            remove: (current) => ({ ...current, extras: current.extras.filter((entry) => entry.id !== id) }),
          })),
        ) : null,
        h(UploadProgress, { uploads, saving }),
        draft.error ? h(Notice, { error: true }, draft.error) : null,
        h('div', { className: 'dn-compose-line' },
          h('textarea', {
            className: 'dn-compose-input', name: 'text', 'aria-label': t('noteInput'), value: draft.note,
            placeholder: t('composePlaceholder'), maxLength: 2000, rows: 1, onChange: (event) => {
              const note = event.target.value
              onChange(target.key, (current) => ({ ...current, note, error: '' }))
            },
            onKeyDown: (event) => {
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return
              submit(event)
            },
          }),
          h(Button, {
            variant: 'naked', glyph: 'plus', label: t('attach'), 'aria-haspopup': 'dialog',
            disabled: busy || activeUpload, 'data-action': 'attach', onClick: onAttach,
          }),
          h(Button, { type: 'submit', variant: 'primary', title: sendLabel, disabled: !canSend, 'data-action': 'send' }, sendLabel),
        ),
      ))
    }

    function AttachmentPicker({ target, t, uploadHint, onFiles, select }) {
      const picker = useRef(null)
      const options = [
        ['file', 'file', t('attachFile'), uploadHint],
        ['card', 'card', t('attachCard')],
        ['skill', 'skill', t('attachSkill')],
        ['pack', 'pack', t('attachPack')],
        ['plugin', 'plugin', t('attachPlugin')],
      ]
      return h(React.Fragment, null,
        h('small', { className: 'dn-audience' }, h(Icon, { name: target.roomId ? 'room' : 'lock', size: 15 }),
          t(target.roomId ? 'roomAudience' : 'inboxAudience'),
        ),
        h('input', {
          type: 'file', ref: picker, hidden: true, multiple: true, name: 'files',
          onChange: (event) => {
            const files = Array.from(event.target.files || [])
            event.target.value = ''
            if (files.length) onFiles(files)
          },
        }),
        h('div', { className: 'dn-section-list' }, options.map(([type, icon, label, caption]) =>
          h('button', {
            key: type, type: 'button', className: 'dn-option', 'data-attach': type,
            'data-initial-focus': type === 'file' ? '' : undefined,
            onClick: type === 'file' ? () => picker.current.click() : () => select(type),
          }, h(Mark, { name: icon }), h('span', { className: 'dn-copy' }, h('strong', null, label), caption && h('small', null, caption))),
        )),
      )
    }

    function CardForm({ target, card, t, active, update, stage }) {
      function field(name) {
        return {
          value: card[name], name, onChange: (event) => {
            const value = event.target.value
            update(target.key, (draft) => ({ ...draft, cardReady: false, card: { ...draft.card, [name]: value } }))
          },
        }
      }
      return h('form', {
        className: 'dn-form', onSubmit: (event) => {
          event.preventDefault()
          if (active && card.body.trim()) stage(target)
        },
      },
        h('small', null, t(target.roomId ? 'roomAudience' : 'inboxAudience')),
        h('div', { className: 'dn-label-row' },
          h('label', { className: 'dn-label' }, t('cardTitle'), h('input', { ...field('title'), className: 'dn-input', maxLength: 120, 'data-initial-focus': '' })),
          h('label', { className: 'dn-label' }, t('cardTags'), h('input', { ...field('tags'), className: 'dn-input', maxLength: 120 })),
        ),
        h('label', { className: 'dn-label' }, t('cardBody'), h('textarea', { ...field('body'), className: 'dn-textarea', rows: 5, maxLength: 20000, required: true })),
        !active ? h(Notice, { error: true }, t('roomChanged')) : null,
        h('div', { className: 'dn-form-actions' }, h(Button, {
          type: 'submit', variant: 'primary', disabled: !active || !card.body.trim(),
        }, t('stageAttachment'))),
      )
    }

    function OpenRoomForm({ host, t, onOpen, onError }) {
      const [name, setName] = useState('')
      const [hostName, setHostName] = useState(host)
      const [minutes, setMinutes] = useState(120)
      const [relay, setRelay] = useState(isRemoteClient)
      const action = useAction()
      return h('form', {
        className: 'dn-form', onSubmit: (event) => {
          event.preventDefault()
          void action.run(() => onOpen({ name: name.trim(), hostName: hostName.trim(), minutes, relay }), onError)
        },
      },
        h('label', { className: 'dn-label' }, t('roomName'), h('input', {
          className: 'dn-input', name: 'roomName', value: name, maxLength: 60, 'data-initial-focus': '',
          onChange: (event) => setName(event.target.value),
        })),
        h('div', { className: 'dn-label-row' },
          h('label', { className: 'dn-label' }, t('hostName'), h('input', {
            className: 'dn-input', name: 'hostName', value: hostName, maxLength: 40,
            onChange: (event) => setHostName(event.target.value),
          })),
          h('label', { className: 'dn-label' }, t('duration'), h('select', {
            className: 'dn-select', name: 'minutes', value: minutes, onChange: (event) => setMinutes(Number(event.target.value)),
          }, [30, 60, 120, 240, 480].map((value) => h('option', { key: value, value }, fmtLeft(value * 60000, t, false))))),
        ),
        h('label', { className: 'dn-check' }, h('input', {
          type: 'checkbox', checked: relay, onChange: (event) => setRelay(event.target.checked),
        }), t('allowRelay')),
        action.error ? h(Notice, { error: true }, action.error) : null,
        h('div', { className: 'dn-form-actions' }, h(Button, {
          type: 'submit', variant: 'primary', disabled: action.busy,
        }, t(action.busy ? 'opening' : 'openAndInvite'))),
      )
    }

    function httpUrl(input) {
      try {
        const url = new URL(input)
        return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : ''
      } catch {
        return ''
      }
    }

    function JoinRoom({ t, copy }) {
      const [input, setInput] = useState('')
      const [match, setMatch] = useState('')
      const nearby = usePoll('/nearby', 3000)
      const action = useAction()
      const peers = nearby.data?.peers || []
      async function join() {
        const code = input.trim()
        if (!code) return
        const link = httpUrl(code)
        if (link) {
          setMatch(link)
          window.open(link, '_blank', 'noopener,noreferrer')
          return
        }
        await action.run(async () => {
          const result = await call('/match-room?code=' + encodeURIComponent(code))
          const url = result.found && httpUrl(result.joinUrl)
          if (!url) throw new Error('no-match')
          setMatch(url)
          window.open(url, '_blank', 'noopener,noreferrer')
        }, () => t('joinMissing'))
      }
      return h(React.Fragment, null,
        h('form', { className: 'dn-form', onSubmit: (event) => { event.preventDefault(); void join() } },
          h('label', { className: 'dn-label' }, t('joinCode'), h('input', {
            required: true, className: 'dn-input', name: 'code', maxLength: 2048, value: input,
            autoComplete: 'off', placeholder: t('joinPlaceholder'), 'data-initial-focus': '', disabled: action.busy,
            onChange: (event) => { setInput(event.target.value); setMatch(''); action.clearError() },
          })),
          h('div', { className: 'dn-form-actions' }, h(Button, {
            variant: 'primary', type: 'submit', disabled: action.busy || !input.trim(),
          }, t(action.busy ? 'joining' : 'join'))),
        ),
        action.error ? h(Notice, { error: true }, action.error) : null,
        match ? h(LinkRow, { url: match, title: t('joinFound'), t, copy, preview: t('enterRoom') }) : null,
        h('h3', null, t('nearby')),
        nearby.error ? h(Notice, { error: true }, t('nearbyError')) : !nearby.data ? h('small', { role: 'status' }, t('loading'))
          : !nearby.data.enabled ? h('small', null, t('nearbyDisabled'))
            : !peers.length ? h('small', null, t('nearbyEmpty')) : h('div', { className: 'dn-section-list' }, peers.map((peer) => {
              const url = httpUrl(peer.room?.joinUrl)
              return h('div', { className: 'dn-option aux', key: peer.id },
                h(Mark, { name: 'room' }), h('div', { className: 'dn-copy' },
                  h('strong', null, peer.name || peer.host || t('neighbor')),
                  h('small', null, peer.room ? [peer.room.name, peer.room.code].filter(Boolean).join(' · ') : t('roomClosed')),
                ),
                url ? h('a', { className: 'dn-btn small', href: url, target: '_blank', rel: 'noopener noreferrer' }, t('enterRoom')) : null,
              )
            })),
      )
    }

    function LinkRow({ url, title, t, copy, preview = t('openLink') }) {
      const field = useRef(null)
      return h('div', { className: 'dn-link-row' },
        h('input', {
          ref: field, className: 'dn-input', 'aria-label': title, title, value: url, readOnly: true,
          onFocus: (event) => event.currentTarget.select(),
        }),
        h(Button, { variant: 'small', onClick: async () => {
          if (!(await copy(url))) { field.current?.focus(); field.current?.select() }
        } }, t('copyLink')),
        h('a', { className: 'dn-btn small', href: url, target: '_blank', rel: 'noopener noreferrer' }, preview),
      )
    }

    function Invite({ room, t, copy, onRelay, onError }) {
      const qr = useOnce('/qr?' + new URLSearchParams({ roomId: room.id }), room.joinUrl)
      const [large, setLarge] = useState(false)
      const relay = room.relay
      const enabled = relay?.state === 'up' || relay?.state === 'starting'
      const relayAction = useAction()
      const [relayOpen, setRelayOpen] = useState(enabled)
      const localUrls = room.urls || []
      const localOnly = localUrls.length === 1 && localUrls[0].local
      return h(React.Fragment, null,
        h('div', { className: 'dn-qr-row' },
          h('div', null, h('small', null, t('roomCode')), h('strong', { className: 'dn-room-code' }, room.code),
            h(Button, { variant: 'small', onClick: () => copy(room.code) }, t('copyRoomCode')),
          ),
          qr.data?.dataUrl ? h('button', {
            type: 'button', className: 'dn-btn naked', 'aria-label': t(large ? 'shrinkQr' : 'enlargeQr'),
            'aria-pressed': large, onClick: () => setLarge(!large),
          }, h('img', { className: 'dn-qr' + (large ? ' big' : ''), src: qr.data.dataUrl, alt: t('qr') }))
            : qr.error ? h(Button, { variant: 'small', onClick: qr.retry }, t('retryQr'))
              : h('small', { role: 'status' }, t('loadingQr')),
        ),
        ...localUrls.map(({ url, local, iface }) => h(LinkRow, { key: url, url, title: local ? t('localLink') : iface, t, copy })),
        localOnly && !enabled ? h(Notice, null, t('localOnly')) : null,
        h(Button, {
          variant: 'small', onClick: () => copy(t('inviteText') + ' ' + room.code + '\n' + room.joinUrl),
        }, t('copyInvite')),
        h('details', { className: 'dn-relay', open: relayOpen, onToggle: (event) => setRelayOpen(event.currentTarget.open) },
          h('summary', null, t('relay')),
          h('div', null,
            h('small', null, t('relayDescription')),
            h('label', { className: 'dn-check' }, h('input', {
              type: 'checkbox', role: 'switch', checked: enabled, 'aria-checked': enabled, disabled: relayAction.busy,
              onChange: (event) => {
                const checked = event.target.checked
                void relayAction.run(() => onRelay(checked), onError)
              },
            }), t('allowRelay')),
            relay?.state === 'up' && relay.url ? h(LinkRow, { url: relay.url, title: t('relayLink'), t, copy }) : null,
            relay?.state === 'starting' ? h('small', { role: 'status' }, t('relayStarting')) : null,
            relay?.state === 'failed' ? h(Notice, { error: true }, relay.error || t('relayFailed')) : null,
            relayAction.error ? h(Notice, { error: true }, relayAction.error) : null,
          ),
        ),
      )
    }

    function RoomSettings({ room, t, onCloseRoom, onError }) {
      const [confirm, setConfirm] = useState(false)
      const action = useAction()
      const participants = room.participants || []
      return h(React.Fragment, null,
        h('h3', null, t('participants')),
        participants.length ? h('div', { className: 'dn-acts' }, participants.map((person) =>
          h('span', { className: 'dn-badge', key: person.id, title: t(person.online ? 'online' : 'offline') },
            h('span', { className: person.online ? 'dn-dot' : 'dn-dot off', 'aria-hidden': true }), '\u00a0', person.name,
          ),
        )) : h('small', null, t('noVisitors')),
        room.inboxDir ? h('div', null, h('small', null, t('roomFolder')), h('div', { className: 'dn-path' }, h('code', null, room.inboxDir))) : null,
        confirm ? h('div', { className: 'dn-status', role: 'group', 'aria-label': t('closeRoom') },
          t('closeHint'), h('div', { className: 'dn-acts' },
            h(Button, { disabled: action.busy, onClick: () => setConfirm(false) }, t('cancel')),
            h(Button, { variant: 'danger', disabled: action.busy, onClick: () => void action.run(onCloseRoom, onError) }, t('closeConfirm')),
          ),
        ) : h('div', { className: 'dn-acts' }, h(Button, { variant: 'danger', onClick: () => setConfirm(true) }, t('closeRoom'))),
        action.error ? h(Notice, { error: true }, action.error) : null,
      )
    }

    function ShareSelection({ kind, target, t, active, stage }) {
      const [query, setQuery] = useState('')
      const source = useOnce(kind === 'skill' ? '/skills' : '/local-plugins')
      const list = source.data?.[kind === 'skill' ? 'skills' : 'entries'] || []
      const match = query.trim().toLowerCase()
      const filtered = list.filter((item) => [item.id, item.name, item.title, item.description].join(' ').toLowerCase().includes(match))
      return h(React.Fragment, null,
        h('small', null, t(target.roomId ? 'roomAudience' : 'inboxAudience')),
        !active ? h(Notice, { error: true }, t('roomChanged')) : null,
        h('input', {
          className: 'dn-input', type: 'search', value: query, 'aria-label': t('searchItems'), placeholder: t('searchItems'),
          'data-initial-focus': '', onChange: (event) => setQuery(event.target.value),
        }),
        source.error ? h(Notice, { error: true }, h('span', null, t('listError')), h('div', { className: 'dn-acts' },
          h(Button, { variant: 'small', onClick: source.retry }, t('refresh')),
        )) : !source.data ? h('small', { role: 'status' }, t('loading'))
          : !filtered.length ? h('small', null, t(list.length ? 'noMatches' : kind === 'skill' ? 'noSkills' : 'noLocalPlugins'))
            : h('div', { className: 'dn-section-list' }, filtered.map((item) => {
              const id = kind === 'skill' ? item.id : item.name
              return h('div', { className: 'dn-option aux', key: id },
                h(Mark, { name: kind }),
                h('div', { className: 'dn-copy' }, h('strong', null, item.title || item.name),
                  h('small', null, [id, item.version, fmtSize(item.bytes)].filter(Boolean).join(' · ')),
                  item.description ? h('small', { className: 'dn-snippet' }, item.description) : null,
                ),
                h(Button, { variant: 'small', disabled: !active, onClick: () => stage(item.title || item.name, { name: id }) }, t('stageAttachment')),
              )
            })),
      )
    }

    function SharePack({ target, locale, t, active, stage, copy, onError }) {
      const [picked, setPicked] = useState([])
      const [code, setCode] = useState('')
      const source = useOnce('/plugins?' + new URLSearchParams({ language: locale }))
      const action = useAction()
      const entries = source.data?.entries || []
      async function generate() {
        const result = await post('/export-plugins', { names: picked })
        if (typeof result.code !== 'string' || !result.code) throw new Error('bad-response')
        setCode(result.code)
      }
      return h(React.Fragment, null,
        h('small', null, t(target.roomId ? 'roomAudience' : 'inboxAudience')),
        h('p', { className: 'dn-meta' }, t('packHint')),
        !active ? h(Notice, { error: true }, t('roomChanged')) : null,
        source.error ? h(Notice, { error: true }, h('span', null, t('listError')), h('div', { className: 'dn-acts' },
          h(Button, { variant: 'small', onClick: source.retry }, t('refresh')),
        )) : !source.data ? h('small', { role: 'status' }, t('loading'))
          : !entries.length ? h('small', null, t(source.data.available === false ? 'noPluginManager' : 'noPortablePlugins'))
            : h('div', { className: 'dn-section-list' }, entries.map((entry, index) =>
              h('label', { className: 'dn-option', key: entry.name },
                h('input', {
                  type: 'checkbox', checked: picked.includes(entry.name), disabled: action.busy,
                  'data-initial-focus': index === 0 ? '' : undefined,
                  onChange: (event) => {
                    setPicked(event.target.checked ? [...picked, entry.name] : picked.filter((name) => name !== entry.name))
                    setCode('')
                  },
                }),
                h('span', { className: 'dn-copy' }, h('strong', null, entry.title || entry.name),
                  h('small', null, [entry.name + (entry.version ? '@' + entry.version : ''), entry.enabled === false ? t('pluginDisabled') : ''].filter(Boolean).join(' · ')),
                ),
              ),
            )),
        h('div', { className: 'dn-acts' }, h(Button, {
          disabled: !picked.length || action.busy, onClick: () => void action.run(generate, onError),
        }, t('generatePack'))),
        code ? h(React.Fragment, null,
          h('pre', { className: 'dn-code', tabIndex: 0 }, code),
          h('div', { className: 'dn-form-actions' },
            h(Button, { onClick: () => copy(code) }, t('copyPack')),
            h(Button, { variant: 'primary', disabled: !active || action.busy, onClick: () => stage(t('attachPack'), { code }) }, t('stageAttachment')),
          ),
        ) : null,
        action.error ? h(Notice, { error: true }, action.error) : null,
      )
    }

    function ReceivePack({ initialCode = '', roomId, active, t, installLabels, onError, installed }) {
      const [input, setInput] = useState(initialCode)
      const [preview, setPreview] = useState(null)
      const action = useAction()
      const code = input.trim()
      async function showPreview() {
        setPreview(null)
        const result = await post('/preview-plugins', { code, roomId })
        if (!Array.isArray(result.rows)) throw new Error('bad-response')
        setPreview({ code, rows: result.rows })
      }
      async function apply() {
        const result = await post('/apply-plugins', { code: preview.code, roomId })
        if (!Array.isArray(result.done)) throw new Error('bad-response')
        const failed = result.done.find((row) => !row.ok)
        if (failed) throw Object.assign(new Error('pack-install-failed'), { detail: [failed.name, failed.error].filter(Boolean).join(' · ') })
        installed(result.done.length ? result.restart ? 'installedRestart' : 'installed' : 'nothingToInstall')
      }
      return h('form', { className: 'dn-form', onSubmit: (event) => {
        event.preventDefault()
        if (code && active) void action.run(showPreview, onError)
      } },
        h('label', { className: 'dn-label' }, t('pluginCode'), h('textarea', {
          className: 'dn-textarea', rows: 4, required: true, value: input, disabled: action.busy, maxLength: 96 * 1024,
          'data-initial-focus': '', onChange: (event) => { setInput(event.target.value); setPreview(null); action.clearError() },
        })),
        preview?.rows.length ? h(PlanRows, { rows: preview.rows, t: installLabels, label: t('previewInstall'), showUnpinned: true })
          : preview ? h('small', { role: 'status' }, t('nothingToInstall')) : null,
        !active || action.error ? h(Notice, { error: true }, !active ? t('roomChanged') : action.error) : null,
        h('div', { className: 'dn-form-actions' },
          h(Button, { type: 'submit', disabled: !code || !active || action.busy }, t('previewInstall')),
          preview?.rows.some((row) => row.action === 'install' || row.action === 'enable') ? h(Button, {
            variant: 'primary', disabled: !active || action.busy, onClick: () => void action.run(apply, onError),
          }, t('installPack')) : null,
        ),
      )
    }

    function NearbyPanel({ inboxLocale, installLocale, panelLocale }) {
      const { locale, t } = useLabels(panelLocale, PANEL_LABELS)
      const { t: inbox } = useLabels(inboxLocale, INBOX_LABELS)
      const { t: installLabels } = useLabels(installLocale, INSTALL_LABELS)
      const [destination, setDestination] = useState('room')
      const [sheet, setSheet] = useState(null)
      const [drafts, setDrafts] = useState({})
      const [onlyAttachments, setOnlyAttachments] = useState(false)
      const [toast, setToast] = useState(null)
      const [sending, setSending] = useState('')
      const [confirming, setConfirming] = useState('')
      const [decisionError, setDecisionError] = useState(null)
      const [decision, setDecision] = useState('')
      const root = useRef(null)
      const shareId = useRef(0)
      const sendingNow = useRef(false)
      const deciding = useRef(false)
      const timer = useRef(null)
      const state = usePoll('/state', 2000)
      const inboxFeed = usePoll(INBOX, 15000)
      const requests = usePoll(INSTALL_REQUESTS, decision || confirming ? 2500 : 5000)
      const room = state.data?.room
      const isInbox = destination === 'inbox'
      const roomKey = room ? 'room:' + room.id : ''
      const target = isInbox ? { key: 'inbox' } : room ? { key: roomKey, roomId: room.id } : null
      const inboxItems = inboxFeed.data?.items || []
      const installRequests = requests.data?.requests || []
      const pendingCount = installRequests.filter((request) => request.status === 'pending').length
      const hasRunning = installRequests.some((request) => request.status === 'running')
      const host = state.data?.defaultHostName || t('thisComputer')
      const uploadLimit = room?.maxFileBytes ?? (room?.relay?.state === 'up'
        ? MAX_ROOM_RELAY_UPLOAD_BYTES : state.data?.maxFileBytes ?? MAX_INBOX_UPLOAD_BYTES)

      useEffect(() => () => clearTimeout(timer.current), [])

      function say(msg, error = false) {
        setToast({ msg, error })
        clearTimeout(timer.current)
        timer.current = setTimeout(() => setToast(null), 3200)
      }

      async function copy(text, messages) {
        try {
          await copyText(text, root.current)
          say(messages?.success || t('copied'))
          return true
        } catch {
          say(messages?.error || t('copyError'), true)
          return false
        }
      }

      function changeDraft(key, update) {
        setDrafts((all) => ({ ...all, [key]: update(all[key] || EMPTY_DRAFT) }))
      }

      function openSheet(type, target) {
        setSheet({ type, target })
      }

      function dismiss(selected = sheet) {
        setSheet((current) => current === selected ? null : current)
      }

      function finish(file, upload) {
        changeDraft(upload.key, (draft) => ({ ...draft, files: draft.files.filter((entry) => entry.id !== file.id) }))
        say(inbox(upload.roomId ? 'uploadedRoom' : 'uploaded'))
        void (upload.roomId ? state.refresh() : inboxFeed.refresh())
      }

      const fileUploads = useFileUploads({
        onSuccess: finish,
        onError(message, upload) {
          if (upload.roomId && message === t('roomChanged')) void state.refresh()
        },
      })
      const activeUploads = target ? fileUploads.uploads.filter((upload) => upload.key === target.key &&
        (!upload.error || (drafts[target.key] || EMPTY_DRAFT).files.some((file) => file.id === upload.id))) : []
      const oldRoomKey = Object.keys(drafts).reverse().find((key) => key !== 'inbox' && key !== roomKey && hasDraft(drafts[key]))
      const oldDraft = oldRoomKey ? drafts[oldRoomKey] : null
      const oldDraftBusy = oldDraft && (sending === oldRoomKey || fileUploads.uploads.some((entry) => entry.key === oldRoomKey && !entry.error))

      function chooseDestination(next) {
        setDestination(next)
        setOnlyAttachments(false)
        setConfirming('')
      }

      function moveDraft() {
        if (!oldDraft || oldDraftBusy) return
        if (hasDraft(drafts.inbox || EMPTY_DRAFT)) {
          say(t('inboxDraftExists'), true)
          return
        }
        setDrafts((all) => {
          const { [oldRoomKey]: previous, ...rest } = all
          if (!previous) return all
          return { ...rest, inbox: { ...previous, error: '' } }
        })
        chooseDestination('inbox')
      }

      function clearOldDraft() {
        if (oldDraftBusy) return
        setDrafts((all) => {
          const { [oldRoomKey]: removed, ...rest } = all
          return removed ? rest : all
        })
      }

      function stageExtra(selected, kind, title, input) {
        const entry = { id: ++shareId.current, kind, title, input }
        changeDraft(selected.key, (draft) => ({ ...draft, extras: [...draft.extras, entry], error: '' }))
        dismiss()
      }

      function selectFiles(selected, files) {
        const added = files.map((file) => ({ id: ++shareId.current, file }))
        changeDraft(selected.key, (draft) => ({ ...draft, files: [...draft.files, ...added], error: '' }))
        dismiss()
      }

      async function onSend(selected, draft) {
        const { key, roomId } = selected
        if (sendingNow.current || (roomId && room?.id !== roomId)) return
        const note = draft.note.trim()
        const card = draft.cardReady && draft.card.body.trim() ? draft.card : null
        changeDraft(key, (current) => ({ ...current, error: '' }))
        if (draft.files.length) {
          const maxBytes = roomId ? uploadLimit : MAX_INBOX_UPLOAD_BYTES
          fileUploads.uploadFiles(draft.files, {
            ...selected, maxBytes, path: roomId ? '/share' : INBOX + '/upload',
            tooLarge: roomId ? t('fileTooLarge') + ' ' + fmtSize(maxBytes, true) : inbox('uploadTooLarge'),
            interrupted: inbox('uploadInterrupted'),
            errorText: (message, status) => {
              if (status === 413) return roomId ? t('fileTooLarge') + ' ' + fmtSize(maxBytes, true) : inbox('uploadTooLarge')
              return operationError({ status, code: message }, t, inbox, inbox('uploadError'))
            },
          })
        }
        if (!note && !card && !draft.extras.length) return
        sendingNow.current = true
        setSending(key)
        const errors = new Set()
        let sent = false
        async function submit(path, body, clear) {
          try {
            await post(path, body)
            changeDraft(key, clear)
            sent = true
          } catch (error) {
            errors.add(operationError(error, t, inbox, t('sendError')))
          }
        }
        try {
          if (note) await submit(roomId ? '/note' : INBOX + '/send', roomId ? { roomId, text: note } : { kind: 'note', text: note },
            (current) => current.note === draft.note ? { ...current, note: '' } : current)
          if (card) await submit(roomId ? '/share-card' : INBOX + '/send', roomId ? { ...card, roomId } : { ...card, kind: 'card' },
            (current) => current.card === card ? { ...current, card: EMPTY_CARD, cardReady: false } : current)
          for (const entry of draft.extras) {
            const path = roomId ? ROOM_ATTACHMENT_PATHS[entry.kind] : INBOX + '/send'
            const body = roomId ? { ...entry.input, roomId } : { ...entry.input, kind: entry.kind }
            await submit(path, body, (current) => ({ ...current, extras: current.extras.filter(({ id }) => id !== entry.id) }))
          }
          if (sent) say(t(roomId ? 'sentRoom' : 'sentInbox'))
          if (errors.size) changeDraft(key, (current) => ({ ...current, error: [...errors].join(' · ') }))
          void (roomId ? state.refresh() : inboxFeed.refresh())
        } finally {
          sendingNow.current = false
          setSending('')
        }
      }

      function removeInbox(id) {
        inboxFeed.setData((previous) => previous && { ...previous, items: previous.items.filter((item) => item.id !== id) })
        void inboxFeed.refresh()
      }

      async function decide(request, approve) {
        if (deciding.current) return
        deciding.current = true
        setDecision(request.id)
        setDecisionError(null)
        try {
          const result = await post(INSTALL_REQUESTS + '/decision', { id: request.id, approve })
          if (result.request?.id !== request.id) throw new Error('bad-response')
          requests.setData((previous) => previous && {
            ...previous, requests: previous.requests.map((item) => item.id === request.id ? result.request : item),
          })
          setConfirming('')
        } catch (error) {
          const messages = { 'install-expired': 'requestExpired', 'install-busy': 'anotherInstalling' }
          const key = isAccessDenied(error.status) ? 'authRequired' : messages[error.code] || 'decisionError'
          setDecisionError({ id: request.id, message: installLabels(key) })
        } finally {
          void requests.refresh()
          deciding.current = false
          setDecision('')
        }
      }

      const actions = {
        say, copy, removeInbox, refreshRoom: state.refresh, installLabels,
        openPack: (code, roomId) => {
          if (room?.id === roomId) setSheet({ type: 'receive', code, target: { roomId } })
        },
      }
      const entries = (isInbox ? inboxItems : room?.items || []).map((item) => ({ key: 'share:' + item.id, at: item.at, item }))
      if (isInbox) entries.push(...installRequests.map((request) => ({ key: 'install:' + request.id, at: request.createdAt, request })))
      entries.sort((a, b) => (a.at || 0) - (b.at || 0))
      const filtered = onlyAttachments ? entries.filter(({ item }) => item?.kind !== 'note') : entries
      const heading = isInbox ? inbox('title') : room?.name || t('room')

      function navButton(scope, name, caption, glyph, count) {
        return h('button', {
          className: 'dn-nav-btn', type: 'button', 'data-destination': scope, 'aria-current': destination === scope ? 'page' : undefined,
          onClick: () => chooseDestination(scope),
        },
          h(Mark, { name: glyph, muted: destination !== scope }),
          h('span', { className: 'dn-nav-copy' }, h('strong', { title: name }, name), h('small', null, caption)),
          count ? h('span', { className: 'dn-count', 'aria-label': count + ' ' + installLabels('pending') }, count) : null,
        )
      }

      function context() {
        return h('header', { className: 'dn-header' }, h('div', { className: 'dn-inner dn-context' },
          h('div', { className: 'dn-context-copy' },
            h('h1', { className: 'dn-heading' }, heading),
            isInbox ? h('small', { className: 'dn-context-meta' }, h(Icon, { name: 'lock', size: 14 }), host, ' · ', inbox('source'))
              : room ? h('small', { className: 'dn-context-meta' },
                  h('span', { className: 'dn-dot', 'aria-hidden': true }), t('roomCode') + ' ' + room.code,
                  '·', room.onlineCount ? room.onlineCount + ' ' + t('visitorsOnline') : t('noVisitors'),
                  '·', t('timeLeft') + ' ' + fmtLeft(room.expiresAt - Date.now(), t),
                ) : h('small', null, t('roomClosed')),
          ),
          isInbox ? h('div', { className: 'dn-acts' },
            h(Button, { variant: 'small', 'aria-haspopup': 'dialog', 'data-action': 'receive-pack', onClick: () => openSheet('receive') }, t('installPack')),
            h(Button, { variant: 'small naked', glyph: 'refresh', label: t('refresh'), onClick: () => { void inboxFeed.refresh(); void requests.refresh() } }),
          ) : room ? h('div', { className: 'dn-acts' },
            h(Button, { variant: 'primary', glyph: 'invite', 'data-action': 'invite', 'aria-haspopup': 'dialog', onClick: () => openSheet('invite', target) }, t('invite')),
            h(Button, { glyph: 'more', label: t('settings'), 'data-action': 'room-settings', 'aria-haspopup': 'dialog', onClick: () => openSheet('settings', target) }),
          ) : null,
        ))
      }

      function emptyView() {
        if (!isInbox && !state.data) return state.error ? h(Empty, {
          glyph: 'room', title: operationError(state.error, t, inbox, t('stateError')),
        }, h(Button, { onClick: state.refresh }, t('refresh'))) : h('small', { role: 'status' }, t('loading'))
        if (!isInbox && !room) return h(Empty, { glyph: 'room', title: t('idleTitle'), description: t('idleDescription') },
          h(Button, { variant: 'primary', glyph: 'plus', 'data-action': 'open-room', 'aria-haspopup': 'dialog', onClick: () => openSheet('open') }, t('openRoom')),
        )
        if (filtered.length) return null
        if (onlyAttachments) return h(Empty, { glyph: 'file', title: t('noAttachments') })
        if (!isInbox) return h(Empty, { glyph: 'room', title: t('roomReady'), description: t('roomReadyDescription') })
        if (inboxFeed.error || requests.error) return null
        if (!inboxFeed.data || !requests.data) return h('small', { role: 'status' }, inbox('loading'))
        return h(Empty, { glyph: 'inbox', title: inbox('empty'), description: inbox('hint') })
      }

      function showSheet() {
        if (!sheet) return null
        const selected = sheet.target
        const active = !selected?.roomId || room?.id === selected.roomId
        const cannotUseRoom = !active && ['invite', 'settings', 'attach'].includes(sheet.type)
        const failed = (error, fallback) => {
          if (selected?.roomId || sheet.type === 'open') void state.refresh()
          return operationError(error, t, inbox, t(fallback))
        }
        let title
        let body
        switch (sheet.type) {
          case 'open':
            title = t('openRoom')
            body = h(OpenRoomForm, { host: state.data?.defaultHostName || '', t, onError: (error) => failed(error, 'openError'),
              onOpen: async (options) => {
                const opened = await post('/open', { ...options, keepExisting: true })
                if (!opened.room?.id) throw new Error('bad-response')
                state.setData((previous) => ({ ...previous, room: opened.room }))
                setSheet((current) => current === sheet ? { type: 'invite', target: { key: 'room:' + opened.room.id, roomId: opened.room.id } } : current)
                void state.refresh()
              },
            })
            break
          case 'join':
            title = t('join')
            body = h(JoinRoom, { t, copy })
            break
          case 'invite':
            title = t('invite')
            body = active ? h(Invite, { room, t, copy, onError: (error) => failed(error, 'relayFailed'),
              onRelay: async (enabled) => {
                await post('/room-relay', { roomId: selected.roomId, enabled })
                await state.refresh()
              },
            }) : null
            break
          case 'settings':
            title = t('settings')
            body = active ? h(RoomSettings, { room, t, onError: (error) => failed(error, 'closeError'),
              onCloseRoom: async () => {
                await post('/close', { roomId: selected.roomId })
                dismiss()
                state.setData((previous) => previous?.room?.id === selected.roomId ? { ...previous, room: null } : previous)
                void state.refresh()
              },
            }) : null
            break
          case 'attach':
            title = t('attach')
            body = h(AttachmentPicker, { target: selected, t, uploadHint: t('fileLimit') + ' ' + fmtSize(selected.roomId ? uploadLimit : MAX_INBOX_UPLOAD_BYTES, true),
              select: (type) => openSheet(type, selected), onFiles: (files) => selectFiles(selected, files),
            })
            break
          case 'card':
            title = t('attachCard')
            body = h(CardForm, { target: selected, card: (drafts[selected.key] || EMPTY_DRAFT).card, t, active,
              update: changeDraft, stage: (target) => {
                changeDraft(target.key, (draft) => ({ ...draft, cardReady: true, error: '' }))
                dismiss()
              },
            })
            break
          case 'skill':
          case 'plugin':
            title = t(sheet.type === 'skill' ? 'attachSkill' : 'attachPlugin')
            body = h(ShareSelection, { kind: sheet.type, target: selected, t, active,
              stage: (title, input) => stageExtra(selected, sheet.type, title, input),
            })
            break
          case 'pack':
            title = t('attachPack')
            body = h(SharePack, { target: selected, locale, t, active, copy, onError: (error) => failed(error, 'packError'),
              stage: (title, input) => stageExtra(selected, 'pack', title, input),
            })
            break
          case 'receive':
            title = t('installPack')
            body = h(ReceivePack, { initialCode: sheet.code, roomId: selected?.roomId, active, t, installLabels, onError: (error) => failed(error, 'packError'),
              installed: (message) => { dismiss(); say(t(message)); void state.refresh() },
            })
            break
        }
        return h(Sheet, { title, name: sheet.type, onDismiss: () => dismiss(), closeLabel: t('dismiss') },
          cannotUseRoom ? h(Notice, { error: true }, t('roomChanged')) : body,
          toast ? h('div', { className: toast.error ? 'dn-warn' : 'dn-status', role: toast.error ? 'alert' : 'status' }, toast.msg) : null,
        )
      }

      let day = ''
      return h('div', { className: 'dn-root', ref: root },
        h('style', null, CSS),
        h('div', { className: 'dn-shell' },
          h('nav', { className: 'dn-rail', 'aria-label': t('destinations') },
            h('div', { className: 'dn-device' }, h(Mark, { name: 'desktop' }),
              h('span', { className: 'dn-nav-copy' }, h('strong', { title: host }, host), h('small', null, t('thisComputer'))),
            ),
            h('div', { className: 'dn-destinations' },
              navButton('room', room?.name || t('room'), room ? t('roomAudience') : t('roomClosed'), 'room'),
              navButton('inbox', inbox('title'), t('inboxAudience'), 'inbox', pendingCount),
            ),
            h('button', { className: 'dn-rail-action', type: 'button', 'aria-haspopup': 'dialog', 'data-action': 'join', onClick: () => openSheet('join') },
              h(Icon, { name: 'join' }), t('join'),
            ),
          ),
          h('main', { className: 'dn-main', 'data-destination-view': destination },
            context(),
            h(Stream, { streamKey: target?.key || 'idle', newest: filtered.at(-1)?.key, length: filtered.length, label: heading },
              isInbox && inboxFeed.error ? h(Notice, { error: true }, inbox(isAccessDenied(inboxFeed.error.status) ? 'authRequired' : 'loadError')) : null,
              isInbox && requests.error ? h(Notice, { error: true }, installLabels(isAccessDenied(requests.error.status) ? 'authRequired' : 'loadError')) : null,
              !isInbox && state.data && state.error ? h(Notice, { error: true }, operationError(state.error, t, inbox, t('stateError'))) : null,
              !isInbox && oldDraft ? h(Notice, null, t('draftKept'), h('div', { className: 'dn-acts' },
                h(Button, { variant: 'small', onClick: moveDraft, disabled: oldDraftBusy }, t('moveDraft')),
                h(Button, { variant: 'small naked', onClick: clearOldDraft, disabled: oldDraftBusy }, t('clearDraft')),
              )) : null,
              onlyAttachments || entries.some(({ item }) => item?.kind !== 'note') ? h('div', { className: 'dn-stream-tools' },
                h('small', null, entries.length + ' ' + t('entryCount')),
                h(Button, { variant: 'small naked', 'aria-pressed': onlyAttachments, onClick: () => setOnlyAttachments(!onlyAttachments) }, t(onlyAttachments ? 'allEntries' : 'attachmentsOnly')),
              ) : null,
              emptyView(),
              ...filtered.map(({ key, at, item, request }) => {
                const date = at ? new Date(at).toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' }) : ''
                const newDay = date && day !== date
                day = date
                return h(React.Fragment, { key },
                  newDay ? h('h2', { className: 'dn-day' }, date) : null,
                  request ? h(InstallRequestItem, { request, locale, t: installLabels, confirming: confirming === request.id,
                    busy: decision || (requests.error ? 'refresh' : ''), hasRunning,
                    onConfirm: () => setConfirming(confirming === request.id ? '' : request.id), decide: (approve) => void decide(request, approve),
                    error: decisionError?.id === request.id ? decisionError.message : '',
                  }) : h(ContentEntry, { item, roomId: room?.id, isInbox, locale, t: inbox, labels: t, actions }),
                )
              }),
            ),
            target ? h(Composer, { target, draft: drafts[target.key] || EMPTY_DRAFT, uploads: activeUploads, t,
              saving: inbox(isInbox ? 'uploadSaving' : 'savingRoom'), busy: !!sending,
              onChange: changeDraft, onSend, onAttach: () => openSheet('attach', target), onEditCard: () => openSheet('card', target),
            }) : null,
          ),
        ),
        showSheet(),
        toast && !sheet ? h('div', { className: 'dn-toast' + (toast.error ? ' dn-warn' : ''), role: toast.error ? 'alert' : 'status' }, toast.msg) : null,
      )
    }

    function PanelIcon(props) {
      const size = (props && props.size) || 16
      const active = !!(props && props.active)
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: active ? 2 : 1.7,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
        },
        h('circle', { cx: 12, cy: 12, r: 2.2, fill: 'currentColor', stroke: 'none' }),
        h('path', { d: 'M7.7 7.7a6 6 0 0 0 0 8.6' }),
        h('path', { d: 'M16.3 7.7a6 6 0 0 1 0 8.6' }),
        h('path', { d: 'M4.9 4.9a10 10 0 0 0 0 14.2' }),
        h('path', { d: 'M19.1 4.9a10 10 0 0 1 0 14.2' }),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const locale = ctx.get?.('locale')
        if (locale) ctx.effect(() => {
          const unregister = [
            ...Object.entries(PANEL_LABELS).map(([id, labels]) => locale.register(PANEL_LOCALE, id, labels)),
            ...Object.entries(INBOX_LABELS).map(([id, labels]) => locale.register(INBOX_LOCALE, id, labels)),
            ...Object.entries(INSTALL_LABELS).map(([id, labels]) => locale.register(INSTALL_LOCALE, id, labels)),
          ]
          return () => unregister.forEach((dispose) => dispose())
        })
        const localeProps = (namespace) => ({
          getLocale: () => locale?.getSnapshot().active ?? 'zh',
          subscribe: (listener) => locale?.subscribe(listener) ?? (() => {}),
          translate: locale?.bind(namespace),
        })
        const inboxLocale = localeProps(INBOX_LOCALE)
        const installLocale = localeProps(INSTALL_LOCALE)
        const panelLocale = localeProps(PANEL_LOCALE)
        const Panel = () => h(NearbyPanel, { panelLocale, inboxLocale, installLocale })
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            { name: 'sidebar.panellist', id: 'dsh-nearby', order: 40, label: () => PANEL_LABELS[panelLocale.getLocale().startsWith('zh') ? 'zh' : 'en'].title },
            PanelIcon,
          ),
        )
        ctx.slots.inject('main', () =>
          ctx.slots.register({ name: 'main', key: 'dsh-nearby' }, Panel),
        )
      },
    }
  },
})
