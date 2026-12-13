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
    const LIBRARY = '/library'
    const PANEL_ID = 'dsh-nearby'
    const LEGACY_ROOM_RELAY_UPLOAD_BYTES = 95 * 1024 * 1024
    const PANEL_LOCALE = 'dsh-nearby.panel'
    const INBOX_LOCALE = 'dsh-nearby.inbox'
    const INSTALL_LOCALE = 'dsh-nearby.installRequests'
    const LIBRARY_LOCALE = 'dsh-nearby.library'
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
      appSettings: ['邻座设置', 'NextSeat settings'],
      appSettingsHint: ['插件气泡贴在会话页面左缘，点开可以查看并分享已安装的插件。', 'The plugin bubble sits on the left edge of a conversation; open it to browse and share installed plugins.'],
      pluginBubbleTitle: ['已安装插件', 'Installed plugins'],
      pluginBubbleShare: ['复制插件码', 'Copy plugin code'],
      pluginBubbleCopied: ['已复制 {name} 的插件码，可以发到邻座房间。', 'Copied the code for {name}. Paste it into a NextSeat room.'],
      pluginBubbleCopyFailed: ['复制失败，请重试。', 'Could not copy. Try again.'],
      pluginBubbleOpen: ['打开', 'Open'],
      pluginBubbleOpenPanel: ['打开邻座面板', 'Open NextSeat panel'],
      pluginBubbleUsable: ['可直接使用', 'Ready to open'],
      pluginBubbleBackground: ['后台插件', 'Background plugins'],
      pluginBubbleToggleFailed: ['开关没有生效，请重试。', 'The toggle did not apply. Try again.'],
      pluginBubbleDraggable: ['允许拖动气泡', 'Allow dragging the bubble'],
      pluginBubbleSorted: ['按使用频率排序', 'Sorted by usage'],
      bubbleReload: ['重载插件', 'Reload plugins'],
      bubbleReloaded: ['插件已重载，界面已重建。', 'Plugins reloaded; the interface was rebuilt.'],
      bubbleReloadPending: ['部分插件要重启 DSH 才能生效。', 'Some plugins need a DSH restart to take effect.'],
      bubbleReloadUnavailable: ['本机没有可用的插件热重载（需要 dsh-unlag）。', 'Hot plugin reload is unavailable (dsh-unlag is not installed).'],
      bubbleRestart: ['重启 DSH', 'Restart DSH'],
      bubbleRestartConfirm: ['确认重启', 'Confirm restart'],
      bubbleRestartHint: ['重启会中断正在生成的回复，会话记录会保留。', 'Restarting interrupts a running reply; conversation history is kept.'],
      pluginBubbleRecent: ['最近', 'Recent'],
      pluginBubbleShow: ['在会话左侧显示插件气泡', 'Show the plugin bubble beside the conversation'],
      pluginBubbleOff: ['未启用', 'disabled'],
      joinCode: ['房间码或邀请链接', 'Room code or invite link'],
      joinPlaceholder: ['输入四位房间码，或粘贴链接', 'Enter a four-digit code or paste a link'],
      joining: ['正在查找…', 'Finding the room…'],
      joinMissing: ['附近没有找到这间房。请核对房间码，或向房主索取最新邀请链接。', 'No room found nearby. Check the code or ask the host for a current invite link.'],
      joinFound: ['找到的房间链接', 'Room link'],
      joinedLeave: ['退出房间', 'Leave room'],
      joinedBrowser: ['在浏览器打开', 'Open in browser'],
      joinedNotePlaceholder: ['发一条留言到这个房间…', 'Send a note to this room…'],
      joinedSend: ['发到房间', 'Send'],
      joinedFiles: ['发送文件', 'Send files'],
      joinedGuest: ['电脑这边', 'This computer'],
      joinedSending: ['正在发送', 'Sending'],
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
      cailemeChat: ['分享模型额度', 'Share model access'],
      cailemeLoginBudget: ['授权上限（元）', 'Authorization limit (CNY)'],
      cailemeLoginStart: ['登录采了么并授权', 'Sign in to Caileme and authorize'],
      cailemeLoginOpen: ['打开采了么授权页', 'Open Caileme authorization'],
      cailemeLoginWaiting: ['请在本机浏览器完成采了么授权。', 'Finish authorization in a browser on this computer.'],
      cailemeLoginCountdown: ['授权链接剩余时间', 'Time left to authorize'],
      cailemeLoginRetry: ['重新授权', 'Restart authorization'],
      cailemeLoginExpired: ['授权链接已过期。重新授权可继续使用浏览器登录态。', 'This link expired. Restart authorization to reuse your browser sign-in.'],
      cailemeLoginCancelled: ['授权已取消，可以重新授权。', 'Authorization was cancelled. You can restart it.'],
      cailemeLoginExchangeFailed: ['未能换取授权令牌，请重新授权。', 'The authorization token could not be retrieved. Authorize again.'],
      cailemeLoginManage: ['管理采了么授权', 'Manage Caileme authorizations'],
      cailemeLoginReady: ['采了么授权已完成。', 'Caileme authorization is ready.'],
      cailemeLoginFailed: ['授权未完成，请重试。', 'Authorization did not complete. Try again.'],
      cailemeChatHint: ['在采了么创建一把专用令牌，设置有限额度和到期时间。同一 Wi‑Fi 的访客扫码就能聊，共用这把令牌的额度。', 'Create a dedicated Caileme key with a finite quota and expiration. Guests on the same Wi-Fi can scan to chat and share this key’s quota.'],
      cailemeChatTokenPage: ['打开采了么令牌页', 'Open Caileme tokens'],
      cailemeChatKey: ['采了么限额令牌', 'Limited Caileme key'],
      cailemeChatModel: ['模型 ID', 'Model ID'],
      cailemeChatCreate: ['生成聊天二维码', 'Create chat QR code'],
      modelInviteRemote: ['跨网络邀请到对方当前会话', 'Invite into a session across networks'],
      modelInviteCreate: ['生成远程邀请', 'Create remote invitation'],
      modelInviteHttps: ['远程邀请需要邻座的 HTTPS 跨网络通道。请检查跨网络邀请状态后重试。', 'Remote invites require NextSeat’s HTTPS tunnel. Check the cross-network invitation and retry.'],
      modelInviteUse: ['使用分享模型', 'Use shared model'],
      modelInviteUseHint: ['从剪贴板领取邻座邀请并切换当前会话。使用期间，本会话的请求和所需上下文会发给分享方的模型。', 'Read a NextSeat invite from the clipboard and switch this session. Requests and their context go to the sharer’s model.'],
      modelInvitePaste: ['粘贴邻座远程邀请链接', 'Paste the NextSeat remote invitation'],
      modelInviteInvalid: ['没有找到可用的邻座远程邀请链接。', 'No valid NextSeat remote invite was found.'],
      modelInviteEnded: ['邀请已到期，或房主关闭了分享。', 'The invite expired or the host closed the share.'],
      modelInviteClaimed: ['这张邀请已被领取。', 'This invite has already been claimed.'],
      modelInviteUnavailable: ['无法领取邀请，请检查对方的邻座是否在线。', 'Could not claim the invite. Check the host’s NextSeat connection.'],
      modelInviteUnsupported: ['当前 DeepSeek Harness 配置无法切换到共享模型。', 'This DeepSeek Harness setup cannot switch to a shared model.'],
      modelInviteSelected: ['下一条消息使用', 'Next message will use'],
      modelInviteRestore: ['切回原模型', 'Switch back'],
      cailemeChatStop: ['停用聊天链接', 'Disable chat link'],
      cailemeChatLink: ['聊天链接', 'Chat link'],
      cailemeChatQuota: ['最近核对的令牌余额', 'Last checked key balance'],
      cailemeChatExpiry: ['聊天到期时间', 'Chat expires'],
      cailemeChatLimits: ['请在采了么给这把令牌设有限额度和到期时间。', 'Set a finite quota and expiration for this key in Caileme.'],
      cailemeChatBadKey: ['令牌无效，或已无法从采了么读取用量。', 'Caileme did not accept this key or could not return its quota.'],
      cailemeChatBadModel: ['请填写这把令牌可用的模型 ID。', 'Enter a model ID available to this key.'],
      cailemeChatNoLan: ['这台电脑没有可用的局域网地址。', 'This computer has no LAN address for sharing.'],
      cailemeChatEnded: ['令牌已过期，或房间已关闭。', 'The key expired or the room closed.'],
      cailemeChatLinkEnded: ['聊天链接已到期。', 'The chat link expired.'],
      cailemeChatUsed: ['这把令牌的额度已用完。', 'This key has exhausted its quota.'],
      cailemeChatExists: ['这个房间已有聊天链接，或正在生成。', 'This room already has a chat link or is creating one.'],
      cailemeChatOwner: ['只有房主能管理模型额度。', 'Only the owner can manage model access.'],
      cailemeChatError: ['暂时无法设置聊天，请检查连接后重试。', 'Chat setup is unavailable. Check your connection and retry.'],
      modelChatSource: ['额度来源', 'Quota source'],
      magpieChatHint: ['邻座会为同一 Wi‑Fi 的访客签发短期密钥。所有访客共用 token 上限，关房立即停止聊天。', 'NextSeat issues a short-lived key for guests on the same Wi-Fi. Guests share the token limit, and closing the room ends chat.'],
      magpieChatTokens: ['Token 上限', 'Token limit'],
      magpieChatMinutes: ['有效期（分钟）', 'Expires in (minutes)'],
      magpieChatModel: ['选择聊天模型', 'Choose a chat model'],
      magpieChatModelGone: ['该模型已不可用，请刷新模型列表并重新选择。', 'This model is no longer available. Refresh the list and choose again.'],
      magpieChatModelsEmpty: ['Magpie 里没有可用的文字聊天模型。', 'Magpie has no text chat models.'],
      magpieChatUnavailable: ['连不上本机 Magpie，请确认它已启动。', 'Could not reach local Magpie. Check that it is running.'],
      magpieChatSharing: ['请在 Magpie → 设置 → 网络与共享中开启局域网共享，以验证访客请求使用受限密钥。', 'In Magpie → Settings → Network and sharing, enable local network sharing so guest calls require a limited key.'],
      magpieChatStrict: ['本机 Magpie 未拒绝无效密钥，无法安全签发。', 'This Magpie gateway accepted an invalid key. Limited sharing is unavailable.'],
      magpieChatBudget: ['请填写有效的 token 上限和有效期。', 'Enter a valid token limit and lifetime.'],
      magpieChatShort: ['房间剩余时间不足 1 分钟，请重新开房。', 'The room has less than a minute left. Open a new room.'],
      magpieChatStopped: ['聊天链接已停用。Magpie 未确认撤销短期密钥，密钥仍会按时到期。', 'The chat link is disabled. Magpie did not confirm revocation. The key will still expire.'],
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
      lanLink: ['局域网直传链接', 'Direct LAN link'],
      localOnly: ['这台电脑只有本机地址。访客可以通过跨网络邀请加入。', 'This computer only has a loopback address. Use a cross-network link to invite guests.'],
      copyInvite: ['复制邀请文案', 'Copy invitation'],
      inviteText: ['来邻座房间', 'Join my NextSeat room'],
      relay: ['跨网络邀请', 'Cross-network invite'],
      relayDescription: ['外网访客可用跨网络链接进房。同一局域网的访客可用局域网链接直传。', 'Guests on other networks can use the cross-network link. Guests on the same LAN can transfer directly with the LAN link.'],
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
      fileStorageLimit: ['可上传的文件大小取决于这台电脑的可用存储空间。', 'File size depends on the available storage on this computer.'],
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
      uploadRequestTooLarge: ['当前连接限制了上传大小。请直接在接收电脑上打开邻座再试。', 'This connection limits upload size. Try opening NextSeat directly on the receiving computer.'],
      diskFull: ['这台电脑的可用存储空间不足。', 'There is not enough storage space on this computer.'],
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
    const LIBRARY_LABELS = dictionaries({
      title: ['资料库', 'Library'],
      private: ['本机私有资料库', 'Private library on this computer'],
      mobileAccess: ['手机访问', 'Phone access'],
      mobileAccessDescription: ['使用授权码的手机可在 App 内浏览和下载这台电脑的私有资料。你可以随时撤销访问。', 'The phone that uses the code can browse and download this computer’s private library in the app. You can revoke access anytime.'],
      mobileAccessInstructions: ['在手机 App 选中这台电脑，打开「邻座 → 资料库」，输入授权码。', 'In the phone app, select this computer, open NextSeat → Library, and enter the code.'],
      mobileAccessLifetime: ['授权码只能使用一次，有效期 10 分钟。', 'The code works once and expires after 10 minutes.'],
      mobileAccessIssue: ['生成授权码', 'Generate access code'],
      mobileAccessReplace: ['生成新授权码', 'Generate a new code'],
      mobileAccessIssuing: ['正在生成授权码…', 'Generating access code…'],
      mobileAccessCode: ['手机访问授权码', 'Phone access code'],
      mobileAccessExpires: ['到期时间 {time}', 'Expires at {time}'],
      mobileAccessExpired: ['授权码已过期，可以生成新码。', 'The access code expired. You can generate a new one.'],
      mobileAccessCopy: ['复制授权码', 'Copy access code'],
      mobileAccessIssueError: ['无法生成授权码，请重试。', 'Could not generate an access code. Try again.'],
      mobileAccessRevoke: ['撤销所有手机访问', 'Revoke all phone access'],
      mobileAccessRevokeHint: ['所有已授权的手机将无法继续访问资料库，未使用的授权码也会失效。', 'All authorized phones will lose library access, and any unused access code will expire.'],
      mobileAccessRevokeConfirm: ['确认撤销', 'Confirm revocation'],
      mobileAccessRevoking: ['正在撤销手机访问…', 'Revoking phone access…'],
      mobileAccessRevoked: ['已撤销所有手机访问，未使用的授权码已失效。', 'All phone access was revoked and any unused code has expired.'],
      mobileAccessRevokeError: ['无法撤销手机访问，请重试。', 'Could not revoke phone access. Try again.'],
      viewMode: ['视图', 'View'],
      viewList: ['列表', 'List'],
      viewGrid: ['网格', 'Grid'],
      loading: ['读取中…', 'Loading…'],
      timeline: ['资料时间线', 'Library timeline'],
      search: ['搜索资料、正文或标签', 'Search library content or tags'],
      workspace: ['工作区', 'Workspace'],
      workspaces: ['所有工作区', 'All workspaces'],
      local: ['本机资料', 'This computer'],
      collection: ['合集', 'Collection'],
      collections: ['所有合集', 'All collections'],
      session: ['会话', 'Conversation'],
      sessions: ['所有会话', 'All conversations'],
      thisSession: ['本会话资料', 'Conversation library'],
      shareSession: ['分享到邻座', 'Share to NextSeat'],
      collect: ['一键收集', 'Collect from conversation'],
      collecting: ['正在筛选并收集…', 'Selecting and collecting…'],
      collectHelp: ['一键收集说明', 'About conversation collection'],
      collectHint: ['一键收集会用 DSH 配置的模型筛选本会话近期的交付文件，并把选中的文件保存到本机。', 'Your configured DSH model selects recent delivered files from this conversation. NextSeat saves the selected files locally.'],
      collectEmpty: ['近期没有待收集的资料。', 'No recent material to collect.'],
      collectNoSelection: ['这次没有筛选到适合入库的资料。', 'No material was selected for the library.'],
      collectSaved: ['已收集 {count} 份资料。', 'Saved {count} to the library.'],
      collectPartial: ['有 {count} 份资料已变化或无法读取。', '{count} changed or could not be read.'],
      collectModelUnavailable: ['请在 DSH 中配置可用的默认模型，然后重试。', 'Set an available default model in DSH and try again.'],
      collectModelFailed: ['模型未能完成筛选，请重试。', 'The model could not complete the selection. Try again.'],
      collectBusy: ['另一项收集正在进行，请稍后再试。', 'A collection is already running. Try again shortly.'],
      collectMissing: ['读不到这个会话。', 'This conversation is unavailable.'],
      collectError: ['收集失败，请重试。', 'Could not collect. Try again.'],
      automatic: ['自动归档交付文件', 'Auto-archive delivered files'],
      automaticHint: ['工作区默认开启。开启后，后续交付的文件会自动存到本机资料库。', 'On by default for workspaces. New delivered files are automatically saved to the local library.'],
      automaticUnavailable: ['当前无法连接交付文件归档服务。', 'Delivered file archiving is unavailable.'],
      add: ['添加资料', 'Add to library'],
      archive: ['存到资料库', 'Save to library'],
      fromLibrary: ['从资料库选', 'Choose from library'],
      saved: ['已保存', 'Saved'],
      revised: ['已编辑', 'Edited'],
      shared: ['已分享', 'Shared'],
      'library-share': ['资料分享', 'Library share'],
      save: ['保存', 'Save'],
      saving: ['正在保存…', 'Saving…'],
      saveError: ['保存失败，请重试。', 'Could not save. Try again.'],
      invalid: ['请检查标题、链接、标签或合集。', 'Check the title, link, tags, or collections.'],
      tooLarge: ['内容或文件超过资料库上限。', 'The content or file exceeds the library size limit.'],
      quota: ['资料库存储空间不足。', 'The library is out of storage space.'],
      missingItem: ['这份资料或版本已找不到。', 'This item or version is no longer available.'],
      loadError: ['读不到资料库。', 'Could not load the library.'],
      empty: ['还没有资料', 'Your library is empty'],
      emptyHint: ['添加文档、图片、视频、PDF、技能或插件，也可以保存会话交付的文件。', 'Add documents, images, videos, PDFs, skills, or plugins. You can also save files delivered in conversations.'],
      older: ['加载更早的记录', 'Load earlier events'],
      edit: ['编辑最新版本', 'Edit latest version'],
      saveVersion: ['保存新版本', 'Save new version'],
      versions: ['历史版本', 'Version history'],
      version: ['版本', 'Version'],
      versionChoose: ['选择版本', 'Choose a version'],
      itemTitle: ['标题', 'Title'],
      tags: ['标签', 'Tags'],
      tagHint: ['用逗号分隔', 'Separate with commas'],
      kind: ['资料类型', 'Type'],
      note: ['笔记', 'Note'],
      link: ['链接', 'Link'],
      file: ['文件', 'File'],
      markdown: ['Markdown 文档', 'Markdown document'],
      image: ['图片', 'Image'],
      video: ['视频', 'Video'],
      pdf: ['PDF', 'PDF'],
      card: ['提示词', 'Prompt card'],
      message: ['会话消息', 'Conversation message'],
      localSkill: ['已安装的技能', 'Installed skill'],
      localPlugin: ['本地插件', 'Local plugin'],
      chooseCatalog: ['选择', 'Choose'],
      changeCatalog: ['重新选择', 'Choose another'],
      source: ['来源', 'Source'],
      sourceQuote: ['原话', 'Source quote'],
      browseSession: ['打开原会话', 'Open original conversation'],
      sourceUnavailable: ['原会话已无法打开。', 'The original conversation is unavailable.'],
      body: ['正文', 'Content'],
      url: ['链接地址', 'Link URL'],
      files: ['附件', 'Attachments'],
      replaceFile: ['选择替换文件', 'Choose replacement file'],
      audience: ['房间访客可见', 'Visible to room guests'],
      target: ['分享到房间', 'Share to room'],
      roomRequired: ['请先开放一个房间。', 'Open a room first.'],
      openRoom: ['前往房间', 'Go to room'],
      roomRequiredToShare: ['可以先勾选消息，开房后再预览。', 'Select messages now, then open a room to preview the share.'],
      useRoom: ['改用 {room}', 'Use {room}'],
      useFirstRoom: ['使用 {room}', 'Use {room}'],
      sentToRoom: ['已分享到 {room}', 'Shared to {room}'],
      preview: ['预览分享', 'Preview share'],
      makePreviewError: ['无法预览这次分享。', 'Could not preview this share.'],
      expired: ['预览已过期，请重新预览。', 'The preview expired. Preview again.'],
      shareError: ['分享失败，请重试。', 'Could not share. Try again.'],
      confirm: ['确认发到房间', 'Confirm and send'],
      shareAttachments: ['添加资料库附件', 'Add attachments from library'],
      messages: ['选择会话消息', 'Choose conversation messages'],
      progressReply: ['进度回复', 'Progress reply'],
      selectedMessages: ['已选 {count} 条消息', '{count} messages selected'],
      selectedArtifacts: ['已选 {count} 份资料', '{count} materials selected'],
      selectAll: ['全选当前可读消息', 'Select all available messages'],
      selected: ['已选', 'Selected'],
      addToShare: ['加入分享', 'Add to share'],
      noMessages: ['本会话还没有可分享的消息。', 'There are no shareable messages in this conversation.'],
      sessionError: ['读不到本会话的已完成消息。', 'Could not load finalized messages for this conversation.'],
      user: ['用户', 'User'],
      assistant: ['助手', 'Assistant'],
      back: ['返回修改', 'Back to selection'],
      historyError: ['读不到当时分享的内容。', 'Could not load the shared snapshot.'],
      fromDate: ['起始日期', 'Start date'],
      toDate: ['结束日期', 'End date'],
      noMatches: ['没有匹配的记录', 'No matching events'],
      reset: ['清除筛选', 'Clear filters'],
      removeSelection: ['移除所选资料', 'Remove selected item'],
      attachmentOnly: ['预览中仅列出文件名和大小。', 'The preview lists file names and sizes.'],
      titleDefault: ['留空使用文件名', 'Leave blank to use the filename'],
      saveDeliverable: ['保存交付文件到资料库', 'Save deliverable to library'],
      selectionLimit: ['一次可分享 24 份资料和 80 条消息。请减少所选内容。', 'A share can include up to 24 items and 80 messages. Select fewer items or messages.'],
      shareTooLarge: ['分享正文超过上限。请减少资料或消息。', 'The share is too large. Select fewer items or messages.'],
      discardQuestion: ['放弃这次编辑或选择？', 'Discard these changes or selections?'],
      keepEditing: ['继续', 'Continue editing'],
      discard: ['放弃', 'Discard'],
      olderMessages: ['加载更早的消息', 'Load earlier messages'],
      historyLimited: ['只显示当前可读的消息。', 'Only available messages are shown.'],
      messageTooLong: ['这条消息超过分享上限，这里只显示节选。', 'This message is too long to share. An excerpt is shown.'],
      selectAllUnavailable: ['可选消息超过一次分享上限，请分次选择。', 'The available messages exceed the share limit. Select a smaller set.'],
      sourceUnlocated: ['已打开原会话，但未能定位到原文。', 'The conversation is open. The exact source could not be located.'],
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
          const error = Number.isFinite(maxBytes) && file.size > maxBytes ? tooLarge : ''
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
              fail(errorText(data, xhr.status))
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

    function fileUploadHint(maxBytes, t) {
      if (maxBytes === null) return t('fileStorageLimit')
      if (Number.isFinite(maxBytes)) return t('fileLimit') + ' ' + fmtSize(maxBytes, true)
      return ''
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
      .dn-root *, .dn-root *::before, .dn-root *::after, .dn-dialog, .dn-dialog * { box-sizing: border-box; }
      :is(.dn-root, .dn-dialog) [hidden] { display: none !important; }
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
      :is(.dn-root, .dn-dialog) small, .dn-meta { font-size: 12px; color: var(--dsw-alias-label-secondary); }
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
      :is(.dn-root, .dn-dialog) :is(button, a, input, select, textarea, [tabindex]):focus-visible {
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
        padding: 0; overflow: auto; overscroll-behavior: contain;
        color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-overlay);
        border: 1px solid var(--dsw-alias-border-l2); border-radius: 15px; font-size: 14px; line-height: 1.5;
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
      .dn-library-scroll {
        min-height: 0; overflow: auto; overscroll-behavior: contain; scrollbar-gutter: stable;
      }
      .dn-library-inner { display: grid; align-content: start; gap: 18px; padding-block: 16px 30px; }
      .dn-library-controls { display: grid; gap: 9px; }
      .dn-library-filters {
        display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 145px), 1fr)); gap: 8px;
      }
      .dn-library-filters .dn-select, .dn-library-filters .dn-input { min-height: 37px; }
      .dn-library-auto { display: flex; align-items: center; flex-wrap: wrap; gap: 5px 9px; }
      .dn-library-auto label { align-items: center; font-size: 13px; }
      .dn-library-auto input { width: 16px; height: 16px; margin: 0; }
      .dn-library-collect { display: flex; align-items: center; flex-wrap: wrap; gap: 5px 9px; }
      .dn-library-mobile-code {
        flex: 1 1 12em; font-family: ui-monospace, monospace; font-size: 20px; font-weight: 650; letter-spacing: .08em;
      }
      .dn-library-mobile-access .dn-btn[aria-disabled=true] { opacity: .52; cursor: default; }
      .dn-library-mobile-revoke { border-top: 1px solid var(--dsw-alias-border-l2); padding-top: 10px; }
      .dn-library-mobile-revoke .dn-status { margin-top: 8px; }
      .dn-library-day { display: grid; gap: 5px; margin: 0; }
      .dn-library-days { display: grid; gap: 12px; }
      .dn-library-events {
        list-style: none; margin: 0; padding: 0; border: 1px solid var(--dsw-alias-border-l2);
        border-radius: 12px; background: var(--dsw-alias-bg-layer-1);
      }
      .dn-library-events li + li { border-top: 1px solid var(--dsw-alias-border-l1); }
      .dn-library-event {
        display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 9px;
        border: 0; margin: 0; padding: 9px 11px; width: 100%; color: inherit; font: inherit;
        text-align: start; background: transparent; cursor: pointer; border-radius: 10px;
      }
      .dn-library-event:hover { background: var(--dsw-alias-interactive-bg-hover); }
      .dn-library-event:focus-visible { outline-offset: -2px; }
      .dn-library-event .dn-mark { width: 30px; height: 30px; }
      .dn-library-event .dn-meta { font-variant-numeric: tabular-nums; }
      .dn-library-heading { margin: 0; font-size: 15px; overflow-wrap: anywhere; }
      .dn-library-quote {
        margin: 0; padding: 5px 10px; border-inline-start: 3px solid var(--dsw-alias-border-l2);
        color: var(--dsw-alias-label-secondary); white-space: pre-wrap; overflow-wrap: anywhere;
      }
      .dn-library-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
      .dn-library-search { display: flex; gap: 8px; align-items: center; }
      .dn-library-search .dn-input { flex: 1 1 auto; min-width: 0; }
      .dn-library-views { display: inline-flex; gap: 4px; flex: none; }
      .dn-library-views .dn-btn { min-height: 37px; }
      .dn-library-grid {
        display: grid; gap: 10px;
        grid-template-columns: repeat(auto-fill, minmax(min(160px, 100%), 1fr));
      }
      .dn-library-card {
        display: grid; gap: 5px; align-content: start; padding: 10px; width: 100%;
        border: 1px solid var(--dsw-alias-border-l2); border-radius: 12px;
        background: var(--dsw-alias-bg-layer-1); color: inherit; font: inherit;
        text-align: start; cursor: pointer;
      }
      .dn-library-card:hover { background: var(--dsw-alias-interactive-bg-hover); }
      .dn-library-card:focus-visible { outline-offset: 1px; }
      .dn-library-card-thumb {
        display: grid; place-items: center; height: 96px; overflow: hidden;
        border-radius: 9px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary);
      }
      .dn-library-card-thumb img { width: 100%; height: 100%; object-fit: cover; }
      .dn-library-card strong {
        font-size: 13px; overflow-wrap: anywhere; display: -webkit-box;
        -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
      }
      .dn-library-card small { color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
      .dn-library-card-time { font-variant-numeric: tabular-nums; }
      .dn-library-preview {
        display: block; max-width: min(100%, 420px); max-height: 300px;
        border: 1px solid var(--dsw-alias-border-l2); border-radius: 9px;
      }
      .dn-library-filetext {
        margin: 0; padding: 8px 10px; max-height: 300px; overflow: auto;
        border: 1px solid var(--dsw-alias-border-l2); border-radius: 9px;
        background: var(--dsw-alias-bg-layer-2);
        font: 12.5px/1.55 ui-monospace, monospace; white-space: pre-wrap; overflow-wrap: anywhere;
      }
      .dn-library-file-detail { display: grid; gap: 8px; }
      .dn-library-pdf {
        width: 100%; height: 420px; border: 1px solid var(--dsw-alias-border-l2);
        border-radius: 9px; background: var(--dsw-alias-bg-base);
      }
      .dn-library-audio { width: 100%; max-width: 420px; }
      .dn-library-file-row { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 9px; overflow-wrap: anywhere; }
      .dn-library-files li { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 9px; overflow-wrap: anywhere; }
      .dn-library-files li .dn-btn { max-width: 100%; text-align: start; }
      .dn-library-picker-item { display: grid; align-items: stretch; gap: 5px; cursor: default; }
      .dn-library-picker-item:hover { background: transparent; }
      .dn-library-message { align-items: start; }
      .dn-library-message small { display: block; white-space: pre-wrap; overflow-wrap: anywhere; }
      .dn-library-message input { margin-top: 4px; }
      .dn-joined-room { gap: 10px; }
      .dn-joined-entry { display: grid; gap: 2px; padding: 8px 0; border-bottom: 1px solid var(--dsw-alias-border-l1); }
      .dn-joined-entry:last-child { border-bottom: 0; }
      .dn-joined-entry strong { font-size: 12.5px; overflow-wrap: anywhere; }
      .dn-joined-entry small { font-size: 11px; color: var(--dsw-alias-label-secondary); }
      .dn-joined-text { margin: 2px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12.5px; }
      .dn-share-choices {
        max-block-size: min(48dvh, 360px); overflow: auto; overscroll-behavior: contain;
        align-content: start; padding: 3px;
      }
      .dn-share-actions {
        position: sticky; z-index: 1; inset-block-end: 0;
        justify-content: space-between; align-items: center; padding-block: 6px;
        background: var(--dsw-alias-bg-overlay);
      }
      .dn-library-snapshot { display: grid; gap: 10px; overflow-wrap: anywhere; min-width: 0; }
      .dn-library-snapshot h3 { margin: 0; }
      .dn-library-snapshot section { display: grid; gap: 6px; }
      .dn-library-link { color: var(--dsw-alias-brand-primary); overflow-wrap: anywhere; }
      @container (max-width: 650px) {
        .dn-shell { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
        .dn-rail {
          display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px; padding: 6px var(--dn-gutter);
          border-inline-end: 0; border-bottom: 1px solid var(--dsw-alias-border-l2);
        }
        .dn-device { display: none; }
        .dn-destinations { grid-template-columns: repeat(3, minmax(0, 1fr)); }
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
      library: 'M4 4h4v16H4zm4 0h4v16H8zm6 1 4-1 4 15-4 1zM4 8h8',
      collect: 'M4 4h16l-6 7v5h-4v-5zM4 19v2h16v-2',
      info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM12 11v5m0-8h.01',
      link: 'M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2m0 6a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2',
      message: 'M4 4h16v12H9l-5 4zm4 5h8m-8 3h5',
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
      check: 'm5 12 5 5 9-10',
      download: 'M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4',
      refresh: 'M20 11a8 8 0 1 0-2 6m2-12v6h-6',
      search: 'M21 21l-4.2-4.2M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
      chart: 'M4 20h16M7 20v-6m4 6V8m4 12v-9m4 9V5',
      compass: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM15.5 8.5l-2.2 5.3-5.3 2.2 2.2-5.3z',
      db: 'M12 3c3.9 0 7 1.3 7 3s-3.1 3-7 3-7-1.3-7-3 3.1-3 7-3zM5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3',
      code: 'M8 8l-4 4 4 4m8-8 4 4-4 4m-3-11-2 14',
      clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM12 7v5l3 2',
      grid: 'M4 4h7v7H4zm9 0h7v7h-7zM4 13h7v7H4zm9 0h7v7h-7z',
      power: 'M12 3v8M5.7 5.7a9 9 0 1 0 12.6 0',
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

    function ContentEntry({ item, roomId, isInbox, locale, t, labels, library, actions }) {
      const [details, setDetails] = useState(null)
      const [expanded, setExpanded] = useState(false)
      const [confirming, setConfirming] = useState(false)
      const [pending, setPending] = useState('')
      const [imported, setImported] = useState(false)
      const [packPreview, setPackPreview] = useState(null)
      const [error, setError] = useState('')
      const contentId = useId()
      const confirmId = useId()
      const isLibraryShare = item.kind === 'library-share'
      const recognized = Object.hasOwn(INBOX_KINDS, item.kind)
      const canArchive = recognized && item.kind !== 'note'
      const kind = recognized || isLibraryShare ? item.kind : 'share'
      const type = isLibraryShare ? { icon: 'library', readable: true } : INBOX_KINDS[kind] || {}
      const kindLabel = isLibraryShare ? library(kind) : t(kind)
      const title = item.title || item.name || kindLabel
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
          if (isLibraryShare ? !result.item?.shared : typeof getText(result.item) !== 'string') throw new Error('bad-response')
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
      const archiveButton = canArchive ? h(Button, {
        variant: 'small', disabled: !!pending, 'aria-haspopup': 'dialog',
        onClick: () => actions.archive({ item, bucket: isInbox ? 'inbox' : 'room', roomId: isInbox ? undefined : roomId }),
      }, library('archive')) : null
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
      const extra = h('div', { id: contentId, hidden: !expanded }, expanded && isLibraryShare
        ? h(LibrarySnapshot, { snapshot: details.shared, t: library, labels: t, locale,
          getHref: (fileId) => API + base + '/file' + query + '&' + new URLSearchParams({ fileId }),
        }) : expanded ? h(React.Fragment, null,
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
        : h(Attachment, { glyph: type.icon || 'file', title, meta: [kindLabel, type.save && fmtSize(item.size)].filter(Boolean).join(' · '), action: download },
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
              archiveButton, removeButton,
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

    const SheetDismiss = React.createContext(null)

    function useSheetDismiss(busy, dirty) {
      const controls = React.useContext(SheetDismiss)
      const report = controls?.report
      useLayoutEffect(() => {
        report?.({ busy, dirty })
        return () => report?.(null)
      }, [report, busy, dirty])
      return controls?.request
    }

    function Sheet({ title, name, onDismiss, closeLabel, dismissLabels, focusTitle, children }) {
      const ref = useRef(null)
      const titleId = useId()
      const closeRef = useRef(null)
      const keepRef = useRef(null)
      const previousFocus = useRef(null)
      const [guard, setGuard] = useState(null)
      const [discard, setDiscard] = useState(null)
      function request(next = onDismiss) {
        if (guard?.busy || discard) return
        if (dismissLabels && guard?.dirty) {
          previousFocus.current = document.activeElement
          setDiscard(() => next)
          return
        }
        next()
      }
      function keep() {
        setDiscard(null)
      }
      useLayoutEffect(() => {
        const dialog = ref.current
        dialog.showModal()
        return () => dialog.close()
      }, [])
      useLayoutEffect(() => {
        const target = ref.current.querySelector('[data-initial-focus]') || closeRef.current
        target?.focus({ preventScroll: true })
      }, [name])
      useLayoutEffect(() => {
        if (discard) keepRef.current?.focus({ preventScroll: true })
        else if (previousFocus.current) {
          previousFocus.current.focus({ preventScroll: true })
          previousFocus.current = null
        }
      }, [discard])
      return h('dialog', {
        ref, className: 'dn-dialog', 'data-sheet': name, 'aria-labelledby': titleId,
        onCancel: (event) => { event.preventDefault(); if (discard) keep(); else request() },
      },
        h('div', { className: 'dn-dialog-head' }, h('h2', {
          id: titleId, tabIndex: focusTitle ? -1 : undefined, 'data-initial-focus': focusTitle ? '' : undefined,
        }, title),
          h('button', { ref: closeRef, type: 'button', className: 'dn-btn naked icon', 'aria-label': closeLabel,
            disabled: guard?.busy || Boolean(discard), onClick: () => request(),
          }, h(Icon, { name: 'close' })),
        ),
        discard ? h('div', { className: 'dn-dialog-body' },
          h(Notice, null, dismissLabels('discardQuestion'), h('div', { className: 'dn-acts' },
            h(Button, { ref: keepRef, variant: 'primary', onClick: keep }, dismissLabels('keepEditing')),
            h(Button, { onClick: discard }, dismissLabels('discard')),
          )),
        ) : null,
        h('div', { className: 'dn-dialog-body', hidden: Boolean(discard) },
          dismissLabels ? h(SheetDismiss.Provider, { value: { report: setGuard, request } }, children) : children,
        ),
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
      if (code === 'disk-full') return inbox('diskFull')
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

    function AttachmentPicker({ target, t, library, uploadHint, onFiles, select }) {
      const picker = useRef(null)
      const options = [
        ['file', 'file', t('attachFile'), uploadHint],
        ['card', 'card', t('attachCard')],
        ['skill', 'skill', t('attachSkill')],
        ['pack', 'pack', t('attachPack')],
        ['plugin', 'plugin', t('attachPlugin')],
      ]
      if (target.roomId) options.push(['library-share', 'library', library('fromLibrary')])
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

    function OpenRoomForm({ host, t, onOpen, onError, sharedAction, disabled = false }) {
      const [name, setName] = useState('')
      const [hostName, setHostName] = useState(host)
      const [minutes, setMinutes] = useState(120)
      const [relay, setRelay] = useState(isRemoteClient)
      const localAction = useAction()
      const action = sharedAction || localAction
      const nameInput = useRef(null)
      const inline = Boolean(sharedAction)
      useLayoutEffect(() => {
        if (inline) nameInput.current?.focus({ preventScroll: true })
      }, [inline])
      return h('form', {
        className: 'dn-form', onSubmit: (event) => {
          event.preventDefault()
          if (disabled) return
          void action.run(() => onOpen({ name: name.trim(), hostName: hostName.trim(), minutes, relay }), onError)
        },
      },
        h('label', { className: 'dn-label' }, t('roomName'), h('input', {
          ref: nameInput, className: 'dn-input', name: 'roomName', value: name, maxLength: 60, 'data-initial-focus': '', disabled: action.busy,
          onChange: (event) => setName(event.target.value),
        })),
        h('div', { className: 'dn-label-row' },
          h('label', { className: 'dn-label' }, t('hostName'), h('input', {
            className: 'dn-input', name: 'hostName', value: hostName, maxLength: 40, disabled: action.busy,
            onChange: (event) => setHostName(event.target.value),
          })),
          h('label', { className: 'dn-label' }, t('duration'), h('select', {
            className: 'dn-select', name: 'minutes', value: minutes, disabled: action.busy, onChange: (event) => setMinutes(Number(event.target.value)),
          }, [30, 60, 120, 240, 480].map((value) => h('option', { key: value, value }, fmtLeft(value * 60000, t, false))))),
        ),
        h('label', { className: 'dn-check' }, h('input', {
          type: 'checkbox', checked: relay, disabled: action.busy, onChange: (event) => setRelay(event.target.checked),
        }), t('allowRelay')),
        !inline && action.error ? h(Notice, { error: true }, action.error) : null,
        h('div', { className: 'dn-form-actions' }, h(Button, {
          type: 'submit', variant: 'primary', disabled: disabled || action.busy,
        }, t(action.busy ? 'opening' : inline ? 'openRoom' : 'openAndInvite'))),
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

    function joinIdentity() {
      let id = ''
      try { id = localStorage.getItem('dsh-nearby-join-id') || '' } catch { /* 不持久化 */ }
      if (!id) {
        const bytes = crypto.getRandomValues(new Uint8Array(8))
        id = 'g-' + Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
        try { localStorage.setItem('dsh-nearby-join-id', id) } catch { /* 不持久化 */ }
      }
      return id
    }

    function parseGuestRoom(raw) {
      try {
        const url = new URL(String(raw || '').trim())
        if (!['http:', 'https:'].includes(url.protocol)) return null
        const code = url.pathname.match(/\/r\/([0-9]+)\/?$/)?.[1]
        const token = url.searchParams.get('k') || url.searchParams.get('t') || ''
        if (!code || !token) return null
        return { origin: url.origin, code, token, joinUrl: url.href, name: '' }
      } catch {
        return null
      }
    }

    async function roomGuestCall(place, identity, options = {}) {
      const search = new URLSearchParams({ k: place.token, g: identity.id, n: identity.name, ...(options.query || {}) })
      const res = await fetch(place.origin + '/api/room/' + encodeURIComponent(place.code) + '/' + options.action + '?' + search, {
        method: options.method || 'GET', cache: 'no-store',
        headers: options.body ? { 'content-type': 'text/plain' } : undefined,
        body: options.body ? JSON.stringify(options.body) : undefined,
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || data?.ok !== true) {
        throw Object.assign(new Error(data?.error || 'HTTP ' + res.status), { code: data?.error || String(res.status) })
      }
      return data
    }

    function JoinedRoomView({ place, t, onLeave }) {
      const [data, setData] = useState(null)
      const [error, setError] = useState(null)
      const [note, setNote] = useState('')
      const [fileNote, setFileNote] = useState('')
      const action = useAction()
      const identity = { id: joinIdentity(), name: t('joinedGuest') }
      const refresh = useCallback(async () => {
        try {
          const result = await roomGuestCall(place, identity, { action: 'state' })
          setData(result)
          setError(null)
        } catch (caught) {
          setError(caught)
        }
      }, [place, identity.name])
      useEffect(() => {
        void refresh()
        const timer = setInterval(refresh, 3000)
        return () => clearInterval(timer)
      }, [refresh])
      async function sendNote() {
        const text = note.trim()
        if (!text) return
        await action.run(async () => {
          await roomGuestCall(place, identity, { action: 'note', method: 'POST', body: { text, name: identity.name } })
          setNote('')
          void refresh()
        }, (caught) => caught.message)
      }
      async function sendFiles(files) {
        for (const file of files) {
          await action.run(async () => {
            setFileNote(t('joinedSending') + ' ' + (file.name || '…'))
            const search = new URLSearchParams({ name: file.name || 'file' })
            const res = await fetch(place.origin + '/api/room/' + encodeURIComponent(place.code) + '/upload?' + search, {
              method: 'POST', body: file, headers: { 'content-type': 'text/plain' }, cache: 'no-store',
            })
            const data = await res.json().catch(() => null)
            if (!res.ok || data?.ok !== true) throw new Error(data?.error || 'HTTP ' + res.status)
            setFileNote('')
            void refresh()
          }, (caught) => caught.message)
        }
      }
      const room = data?.room
      const items = data?.items || []
      const errorText = error ? {
        closed: t('roomClosed'), 'no-room': t('roomClosed'), 'bad-token': t('joinMissing'),
      }[error.code] || (error.message || '') : ''
      return h('div', { className: 'dn-form dn-joined-room' },
        h('div', { className: 'dn-acts' },
          h('strong', null, room?.name || place.name || '邻座 ' + place.code),
          h('small', null, [t('roomCode') + ' ' + (room?.code || place.code),
            Number.isFinite(room?.online) ? room.online + ' ' + t('visitorsOnline') : ''].filter(Boolean).join(' · ')),
          h('div', { className: 'dn-acts' },
            h(Button, { variant: 'small', onClick: onLeave }, t('joinedLeave')),
            h('a', { className: 'dn-btn small', href: place.joinUrl, target: '_blank', rel: 'noopener noreferrer' }, t('joinedBrowser')),
          ),
        ),
        error ? h(Notice, { error: true }, errorText) : null,
        h('ol', { className: 'dn-library-events' },
          !data && !error ? h('li', null, h('small', { role: 'status' }, t('loading'))) : null,
          items.map((item) => h('li', { key: item.id },
            h('div', { className: 'dn-joined-entry' },
              item.title || item.name ? h('strong', null, item.title || item.name) : null,
              h('small', null, [item.from, item.size ? fmtSize(item.size) : ''].filter(Boolean).join(' · ')),
              (item.text || item.preview) ? h('p', { className: 'dn-joined-text' }, item.text || item.preview) : null,
            ),
          )),
        ),
        h('textarea', { className: 'dn-textarea', rows: 2, maxLength: 2000, value: note,
          placeholder: t('joinedNotePlaceholder'), onChange: (event) => setNote(event.target.value) }),
        h('div', { className: 'dn-form-actions' },
          h('label', { className: 'dn-btn small' }, t('joinedFiles'),
            h('input', { type: 'file', multiple: true, hidden: true, onChange: (event) => {
              const files = [...event.target.files]
              event.target.value = ''
              if (files.length) void sendFiles(files)
            } })),
          h(Button, { type: 'button', variant: 'primary', disabled: !note.trim() || action.busy, onClick: sendNote }, t('joinedSend')),
        ),
        fileNote ? h('small', { role: 'status' }, fileNote) : null,
      )
    }

    function JoinRoom({ t, copy }) {
      const [input, setInput] = useState('')
      const [joined, setJoined] = useState(null)
      const nearby = usePoll('/nearby', 3000)
      const action = useAction()
      const peers = nearby.data?.peers || []
      function openPeer(peer) {
        const place = parseGuestRoom(httpUrl(peer.room?.joinUrl) || '')
        if (place) setJoined(place)
      }
      async function join() {
        const code = input.trim()
        if (!code) return
        const parsed = parseGuestRoom(code)
        if (parsed) {
          setJoined(parsed)
          return
        }
        await action.run(async () => {
          const result = await call('/match-room?code=' + encodeURIComponent(code))
          const place = result.found && parseGuestRoom(result.joinUrl)
          if (!place) throw new Error('no-match')
          setJoined(place)
        }, () => t('joinMissing'))
      }
      const nearbyList = h(React.Fragment, null,
        h('h3', null, t('nearby')),
        nearby.error ? h(Notice, { error: true }, t('nearbyError')) : !nearby.data ? h('small', { role: 'status' }, t('loading'))
          : !nearby.data.enabled ? h('small', null, t('nearbyDisabled'))
            : !peers.length ? h('small', null, t('nearbyEmpty')) : h('div', { className: 'dn-section-list' }, peers.map((peer) => {
              const url = httpUrl(peer.room?.joinUrl)
              return h('div', { className: 'dn-option aux', key: peer.id,
                onClick: () => peer.room?.joinUrl && openPeer(peer),
                style: peer.room?.joinUrl ? { cursor: 'pointer' } : undefined,
              },
                h(Mark, { name: 'room' }), h('div', { className: 'dn-copy' },
                  h('strong', null, peer.name || peer.host || t('neighbor')),
                  h('small', null, peer.room ? [peer.room.name, peer.room.code].filter(Boolean).join(' · ') : t('roomClosed')),
                ),
                url ? h('button', { type: 'button', className: 'dn-btn small',
                  onClick: (event) => { event.stopPropagation(); openPeer(peer) } }, t('enterRoom')) : null,
              )
            })),
      )
      if (joined) {
        return h(React.Fragment, null, h(JoinedRoomView, { place: joined, t, onLeave: () => setJoined(null) }), nearbyList)
      }
      return h(React.Fragment, null,
        h('form', { className: 'dn-form', onSubmit: (event) => { event.preventDefault(); void join() } },
          h('label', { className: 'dn-label' }, t('joinCode'), h('input', {
            required: true, className: 'dn-input', name: 'code', maxLength: 2048, value: input,
            autoComplete: 'off', placeholder: t('joinPlaceholder'), 'data-initial-focus': '', disabled: action.busy,
            onChange: (event) => { setInput(event.target.value); action.clearError() },
          })),
          h('div', { className: 'dn-form-actions' }, h(Button, {
            variant: 'primary', type: 'submit', disabled: action.busy || !input.trim(),
          }, t(action.busy ? 'joining' : 'join'))),
        ),
        action.error ? h(Notice, { error: true }, action.error) : null,
        nearbyList,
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
      const localUrls = (room.urls || []).filter(({ iface }) => !['relay', 'tunnel'].includes(iface))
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
        localUrls.some(({ local }) => !local) ? h('small', null, t('lanLink')) : null,
        ...localUrls.map(({ url, local, iface }) => h(LinkRow, {
          key: url, url, title: local ? t('localLink') : [t('lanLink'), iface].filter(Boolean).join(' · '), t, copy,
        })),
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

    function MagpieChatModels({ roomId, t, model, setModel, disabled }) {
      const source = useOnce('/model-chat/magpie-models?' + new URLSearchParams({ roomId }), roomId)
      if (source.error) return h(React.Fragment, null,
        h(Notice, { error: true }, t('magpieChatUnavailable')), h(Button, { onClick: source.retry }, t('refresh')))
      if (!source.data) return h('small', { role: 'status' }, t('loading'))
      return h(React.Fragment, null,
        source.data.models.length ? h('label', null, t('magpieChatModel'), h('select', {
          className: 'dn-select', required: true, value: model, disabled, onChange: (event) => setModel(event.target.value),
        }, h('option', { value: '' }, t('magpieChatModel')), ...source.data.models.map(({ id, label }) =>
          h('option', { key: id, value: id }, id === label ? id : `${label} · ${id}`)))) : h(Notice, null, t('magpieChatModelsEmpty')),
        h(Button, { variant: 'small', disabled, onClick: () => { setModel(''); source.retry() } }, t('refresh')),
      )
    }

    function ModelChat({ room, t, copy }) {
      const source = useOnce('/model-chat?' + new URLSearchParams({ roomId: room.id }), room.id)
      const action = useAction()
      const [provider, setProvider] = useState('caileme')
      const [budget, setBudget] = useState('1')
      const caileme = usePoll('/model-chat/caileme-login?' + new URLSearchParams({ roomId: room.id }), 1000, provider === 'caileme')
      const login = caileme.data?.login
      const secondsLeft = login?.expiresAt ? Math.max(0, Math.ceil((login.expiresAt - Date.now()) / 1000)) : null
      function authorize(restart = false) {
        void action.run(async () => {
          const result = await post('/model-chat/caileme-login/start', { roomId: room.id, budget: Number(budget), restart })
          caileme.setData(result)
          const url = httpUrl(result.login?.url)
          if (url) window.open(url, '_blank', 'noopener,noreferrer')
        }, explain)
      }
      const [remote, setRemote] = useState(false)
      const [model, setModel] = useState('')
      const [tokens, setTokens] = useState('20000')
      const maxMinutes = Math.max(0, Math.floor((room.expiresAt - Date.now()) / 60000))
      const [minutes, setMinutes] = useState(() => String(Math.max(1, Math.min(30, maxMinutes))))
      const [revokeFailed, setRevokeFailed] = useState(false)
      const [result, setResult] = useState(undefined)
      const [expiredUrl, setExpiredUrl] = useState('')
      const share = result === undefined ? source.data?.share : result
      const expired = share && expiredUrl === share.url
      useEffect(() => {
        if (!share) return
        const timer = setTimeout(() => setExpiredUrl(share.url), Math.max(0, share.expiresAt - share.serverNow))
        return () => clearTimeout(timer)
      }, [share])
      function explain(error) {
        return t({
          'caileme-token-needs-limits': 'cailemeChatLimits',
          'caileme-token-invalid': 'cailemeChatBadKey',
          'caileme-token-rejected': 'cailemeChatBadKey',
          'caileme-model-denied': 'cailemeChatBadModel',
          'magpie-model-denied': 'magpieChatModelGone',
          'magpie-unavailable': 'magpieChatUnavailable',
          'magpie-sharing-required': 'magpieChatSharing',
          'magpie-strict-auth-required': 'magpieChatStrict',
          'magpie-invalid-budget': 'magpieChatBudget',
          'magpie-room-too-short': 'magpieChatShort',
          'chat-no-lan': 'cailemeChatNoLan',
          'model-invite-no-https': 'modelInviteHttps',
          'chat-ended': 'cailemeChatEnded',
          'room-changed': 'cailemeChatEnded',
          'chat-quota-used': 'cailemeChatUsed',
          'chat-already-open': 'cailemeChatExists',
          'owner-required': 'cailemeChatOwner',
        }[error?.code] || 'cailemeChatError')
      }
      if (result === undefined && !source.data) {
        return source.error ? h(React.Fragment, null, h(Notice, { error: true }, explain(source.error)),
          h(Button, { onClick: source.retry }, t('refresh'))) : h('small', { role: 'status' }, t('loading'))
      }
      return h(React.Fragment, null,
        share && !expired ? h(React.Fragment, null,
          h('div', { className: 'dn-qr-row', style: { flexWrap: 'wrap' } },
            h('div', { style: { minWidth: 0, overflowWrap: 'anywhere' } }, h('strong', null, share.model),
              h('div', null, t('cailemeChatQuota') + ' ' + share.remaining.toLocaleString(), share.source === 'magpie' ? ' tokens' : ''),
              h('small', null, t('cailemeChatExpiry') + ' ' + new Date(share.expiresAt).toLocaleString()),
            ),
            h('img', { className: 'dn-qr big', src: share.qr, alt: t(share.remote ? 'modelInviteCreate' : 'cailemeChatCreate') }),
          ),
          h(LinkRow, { url: share.url, title: t('cailemeChatLink'), t, copy }),
          h(Button, { variant: 'danger', disabled: action.busy, onClick: () => void action.run(async () => {
            const response = await post('/model-chat/stop', { roomId: room.id })
            setRevokeFailed(response.revokeFailed)
            setResult(null)
          }, explain) }, t('cailemeChatStop')),
        ) : h('form', { className: 'dn-form', onSubmit: (event) => {
          event.preventDefault()
          if (!model.trim()) return
          const settings = provider === 'magpie' ? { tokens: Number(tokens), minutes: Number(minutes) } : {}
          void action.run(async () => {
            const response = await post('/model-chat/open', { roomId: room.id, source: provider, remote, model: model.trim(), ...settings })
            setRevokeFailed(false)
            setResult(response.share)
          }, explain)
        } },
          expired ? h(Notice, null, t('cailemeChatLinkEnded')) : null,
          revokeFailed ? h(Notice, { error: true }, t('magpieChatStopped')) : null,
          h('label', null, t('modelChatSource'), h('select', {
            className: 'dn-select', value: provider, disabled: action.busy,
            onChange: (event) => { setProvider(event.target.value); setModel(''); action.clearError() },
          }, h('option', { value: 'caileme' }, '采了么'), h('option', { value: 'magpie' }, 'Magpie'))),
          h('label', { className: 'dn-check' }, h('input', {
            type: 'checkbox', checked: remote, disabled: action.busy, onChange: (event) => setRemote(event.target.checked),
          }), t('modelInviteRemote')),
          provider === 'magpie' ? h(React.Fragment, null,
            h('small', null, t('magpieChatHint')),
            h(MagpieChatModels, { roomId: room.id, t, model, setModel, disabled: action.busy }),
            h('label', null, t('magpieChatTokens'), h('input', {
              className: 'dn-input', type: 'number', min: 1, max: 1000000000, required: true, value: tokens, disabled: action.busy,
              onChange: (event) => setTokens(event.target.value),
            })),
            h('label', null, t('magpieChatMinutes'), h('input', {
              className: 'dn-input', type: 'number', min: 1, max: Math.max(1, maxMinutes), required: true, value: minutes, disabled: action.busy,
              onChange: (event) => setMinutes(event.target.value),
            })),
          ) : h(React.Fragment, null,
            login?.status === 'ready' ? h(React.Fragment, null,
              h('small', { role: 'status' }, t('cailemeLoginReady')),
              h('label', null, t('cailemeChatModel'), h('select', {
                className: 'dn-select', required: true, value: model, disabled: action.busy,
                onChange: (event) => setModel(event.target.value),
              }, h('option', { value: '' }, t('magpieChatModel')), ...login.models.map((id) => h('option', { key: id, value: id }, id)))),
            ) : login?.status === 'waiting' ? h(React.Fragment, null,
              h('small', { role: 'status' }, t('cailemeLoginWaiting')),
              secondsLeft === null ? null : h('small', null, `${t('cailemeLoginCountdown')} ${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`),
              login.url ? h('a', { href: login.url, target: '_blank', rel: 'noopener noreferrer' }, t('cailemeLoginOpen')) : null,
              h(Button, { disabled: action.busy, onClick: () => authorize(true) }, t('cailemeLoginRetry')),
            ) : h(React.Fragment, null,
              ['expired', 'failed', 'cancelled', 'exchange-failed'].includes(login?.status) ? h(Notice, { error: true }, t({
                expired: 'cailemeLoginExpired', cancelled: 'cailemeLoginCancelled', 'exchange-failed': 'cailemeLoginExchangeFailed', failed: 'cailemeLoginFailed',
              }[login.status])) : null,
              h('label', null, t('cailemeLoginBudget'), h('input', {
                className: 'dn-input', type: 'number', min: 1, max: 100000, value: budget, disabled: action.busy,
                onChange: (event) => setBudget(event.target.value),
              })),
              h(Button, { disabled: action.busy || !Number.isInteger(Number(budget)) || Number(budget) < 1 || Number(budget) > 100000,
                onClick: () => authorize(),
              }, t(login?.status && login.status !== 'idle' ? 'cailemeLoginRetry' : 'cailemeLoginStart')),
            ),
          ),
          provider === 'magpie' && !maxMinutes ? h(Notice, null, t('magpieChatShort')) : null,
          h('button', { type: 'submit', className: 'dn-btn primary', disabled: action.busy || !model.trim() || provider === 'magpie' && !maxMinutes }, t(remote ? 'modelInviteCreate' : 'cailemeChatCreate')),
        ),
        (share?.source ?? provider) === 'caileme' ? h('a', { href: 'https://ai.caileme.top/keys', target: '_blank', rel: 'noopener noreferrer' }, t('cailemeLoginManage')) : null,
        action.error ? h(Notice, { error: true }, action.error) : null,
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

    function CatalogSelection({ kind, t, disabled, select, selectLabel }) {
      const [query, setQuery] = useState('')
      const source = useOnce(kind === 'skill' ? '/skills' : '/local-plugins')
      const list = source.data?.[kind === 'skill' ? 'skills' : 'entries'] || []
      const match = query.trim().toLowerCase()
      const filtered = list.filter((item) => [item.id, item.name, item.title, item.description].join(' ').toLowerCase().includes(match))
      return h(React.Fragment, null,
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
              const selector = item.catalogId || id
              return h('div', { className: 'dn-option aux', key: selector },
                h(Mark, { name: kind }),
                h('div', { className: 'dn-copy' }, h('strong', null, item.title || item.name),
                  h('small', null, [id, item.version, fmtSize(item.bytes)].filter(Boolean).join(' · ')),
                  item.description ? h('small', { className: 'dn-snippet' }, item.description) : null,
                ),
                h(Button, { variant: 'small', disabled, onClick: () => select(item.title || item.name, selector, id) }, selectLabel),
              )
            })),
      )
    }

    function ShareSelection({ kind, target, t, active, stage }) {
      return h(React.Fragment, null,
        h('small', null, t(target.roomId ? 'roomAudience' : 'inboxAudience')),
        !active ? h(Notice, { error: true }, t('roomChanged')) : null,
        h(CatalogSelection, { kind, t, disabled: !active,
          select: (title, id) => stage(title, { name: id }), selectLabel: t('stageAttachment'),
        }),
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

    function libraryPath(route, fields = {}) {
      const query = new URLSearchParams()
      for (const [key, value] of Object.entries(fields)) {
        if (value !== undefined && value !== null && value !== '') query.set(key, String(value))
      }
      return LIBRARY + route + (query.size ? '?' + query : '')
    }

    function libraryError(error, t, labels, fallback) {
      if (isAccessDenied(error?.status)) return labels('authRequired')
      if (error?.status === 404) return t('missingItem')
      if (error?.status === 413) return error.code === 'too-large' ? t('tooLarge') : labels('uploadRequestTooLarge')
      if (error?.code === 'disk-full') return labels('diskFull')
      if (error?.code === 'room-full') return labels('roomFull')
      if (error?.status === 507) return t('quota')
      if (error?.status === 410) return t('expired')
      if (['room-changed', 'no-room'].includes(error?.code)) return labels('roomChanged')
      if (error?.status === 400 && fallback === 'saveError') return t('invalid')
      return t(fallback)
    }

    function roomLabel(room) {
      return [room?.name, room?.code].filter(Boolean).join(' · ')
    }

    function shareTarget(room) {
      if (!room) return null
      const { id, name, code } = room
      return { id, name, code }
    }

    function workspaceLabel(workspace, t) {
      return workspace.id === 'local' ? t('local') : workspace.label || workspace.id
    }

    function kindGlyph(kind) {
      if (kind === 'note' || kind === 'message') return 'message'
      return ['card', 'link', 'file', 'skill', 'plugin', 'pack'].includes(kind) ? kind : 'library'
    }

    function materialKind(item, version) {
      if (item.kind !== 'file') return item.kind
      const file = (version?.files || item.files)?.[0]
      const name = file?.name || ''
      if (/\.(?:md|markdown|mdx)$/i.test(name)) return 'markdown'
      if (/\.(?:avif|bmp|gif|heic|heif|ico|jpe?g|png|svg|tiff?|webp)$/i.test(name)) return 'image'
      if (/\.(?:avi|m4v|mkv|mov|mp4|mpeg|mpg|ogv|webm|wmv)$/i.test(name)) return 'video'
      if (/\.pdf$/i.test(name)) return 'pdf'
      return 'file'
    }

    function versionOrder(item) {
      return [...(item.versions || [])].sort((a, b) => b.number - a.number)
    }

    function versionLabel(version, t) {
      return t('version') + ' ' + version.number
    }

    function LibrarySelect({ label, value, onChange, children, ...props }) {
      return h('label', { className: 'dn-label' }, label, h('select', {
        className: 'dn-select', value, onChange: (event) => onChange(event.target.value), ...props,
      }, children))
    }

    function LibraryFeedback({ request, t, labels, fallback = 'loadError' }) {
      if (request.error) return h(Notice, { error: true }, libraryError(request.error, t, labels, fallback),
        h('div', { className: 'dn-acts' },
          h(Button, { variant: 'small', onClick: request.retry || request.refresh }, labels('refresh')),
        ),
      )
      return !request.data ? h('small', { role: 'status' }, labels('loading')) : null
    }

    function useLibraryFeed(path, revision) {
      const request = usePoll(path, 10000)
      const [pages, setPages] = useState([])
      const seenRevision = useRef(revision)
      const paging = useAction()
      useEffect(() => {
        if (seenRevision.current === revision) return
        seenRevision.current = revision
        setPages([])
        void request.refresh()
      }, [revision])
      const data = request.data ? [request.data, ...pages.filter((page) => page.revision === revision).map((page) => page.data)] : []
      const items = new Map()
      const events = new Map()
      for (const page of data) {
        for (const item of page.items || []) if (!items.has(item.id)) items.set(item.id, item)
        for (const event of page.events || []) if (!events.has(event.id)) events.set(event.id, event)
      }
      const next = data.at(-1)?.nextBefore
      return {
        request, items, events: [...events.values()], next, paging,
        more: (onError) => void paging.run(async () => {
          const page = await call(path + (path.includes('?') ? '&' : '?') + new URLSearchParams({ before: next }), { cache: 'no-store' })
          setPages((older) => [...older, { revision, data: page }])
        }, onError),
      }
    }

    function LibraryMore({ feed, t, labels }) {
      return h(React.Fragment, null,
        feed.paging.error ? h(Notice, { error: true }, feed.paging.error) : null,
        feed.next ? h('div', { className: 'dn-acts' }, h(Button, {
          variant: 'small', disabled: feed.paging.busy,
          onClick: () => feed.more((error) => libraryError(error, t, labels, 'loadError')),
        }, feed.paging.busy ? labels('loading') : t('older'))) : null,
      )
    }

    function dayBoundary(value, offset = 0) {
      if (!value) return undefined
      const date = new Date(value + 'T00:00:00')
      if (!Number.isFinite(date.getTime())) return undefined
      date.setDate(date.getDate() + offset)
      return date.toISOString()
    }

    function useLibrarySearch(query) {
      const [value, setValue] = useState(query.trim())
      useEffect(() => {
        const timer = setTimeout(() => setValue(query.trim()), 180)
        return () => clearTimeout(timer)
      }, [query])
      return value
    }

    const LIBRARY_VIEW_KEY = 'dsh-nearby.library-view'

    function libraryView() {
      try {
        return globalThis.localStorage?.getItem(LIBRARY_VIEW_KEY) === 'list' ? 'list' : 'grid'
      } catch {
        return 'grid'
      }
    }

    function filePreviewUrl(item, version) {
      const file = (version?.files || item?.files || [])[0]
      if (!file?.id) return ''
      if (!/\.(?:avif|bmp|gif|heic|heif|ico|jpe?g|png|svg|tiff?|webp)$/i.test(file.name || '')) return ''
      return API + libraryPath('/file', { id: item.id, versionId: version.id, fileId: file.id })
    }

    function LibraryCard({ event, item, version, t, labels, locale, openEvent }) {
      const thumb = item && version ? filePreviewUrl(item, version) : ''
      const material = item && materialKind(item, version)
      const meta = [t(event.type, event.type), material && t(material, labels(material, material)), roomLabel(event.room)].filter(Boolean).join(' · ')
      return h('button', {
        className: 'dn-library-card', type: 'button', 'aria-haspopup': 'dialog',
        'data-library-event': event.type, onClick: () => openEvent(event),
      },
        h('span', { className: 'dn-library-card-thumb' }, thumb
          ? h('img', { src: thumb, alt: '', loading: 'lazy' })
          : h(Mark, { name: event.shareId ? 'send' : kindGlyph(item?.kind) })),
        h('strong', null, event.title || item?.title || t('title')),
        h('small', null, meta),
        h('small', { className: 'dn-library-card-time' }, new Date(event.at).toLocaleString(locale, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })),
      )
    }

    function LibraryTimelineResults({ view, path, revision, filtered, t, labels, locale, openEvent }) {
      const feed = useLibraryFeed(path, revision)
      const days = new Map()
      for (const event of feed.events) {
        const day = new Date(event.at).toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric' })
        if (!days.has(day)) days.set(day, [])
        days.get(day).push(event)
      }
      const sections = [...days].map(([day, events]) => h('section', { className: 'dn-library-day', key: day },
        h('h2', { className: 'dn-day' }, day),
        view === 'grid'
          ? h('div', { className: 'dn-library-grid' }, events.map((event) => {
              const item = feed.items.get(event.itemId)
              const version = item?.versions?.find((candidate) => candidate.id === event.versionId)
              return h(LibraryCard, { key: event.id, event, item, version, t, labels, locale, openEvent })
            }))
          : h('ol', { className: 'dn-library-events' }, events.map((event) => {
              const item = feed.items.get(event.itemId)
              const version = item?.versions?.find((candidate) => candidate.id === event.versionId)
              const label = t(event.type, event.type)
              const material = item && materialKind(item, version)
              return h('li', { key: event.id }, h('button', {
                className: 'dn-library-event', type: 'button', 'aria-haspopup': 'dialog', 'data-library-event': event.type,
                onClick: () => openEvent(event),
              },
                h(Mark, { name: event.shareId ? 'send' : kindGlyph(item?.kind) }),
                h('span', { className: 'dn-copy' }, h('strong', null, event.title || item?.title || t('title')),
                  h('small', null, [label, material && t(material, labels(material, material)), version && versionLabel(version, t), roomLabel(event.room)]
                    .filter(Boolean).join(' · ')),
                ),
                h(Stamp, { at: event.at, locale }),
              ))
            })),
      ))
      return h(React.Fragment, null,
        h(LibraryFeedback, { request: feed.request, t, labels }),
        days.size ? h('div', { className: 'dn-library-days', 'aria-label': t('timeline') }, sections) : feed.request.data && !feed.request.error
          ? h(Empty, { glyph: 'library', title: t(filtered ? 'noMatches' : 'empty'), description: filtered ? null : t('emptyHint') }) : null,
        h(LibraryMore, { feed, t, labels }),
      )
    }

    function LibraryCollect({ sessionId, t, labels, updated, native = false, available }) {
      const action = useAction()
      const [result, setResult] = useState(null)
      const hintId = useId()
      const status = useRef(null)
      const label = t(action.busy ? 'collecting' : 'collect')
      const hint = t('collectHint')
      function start() {
        void action.run(async () => {
          setResult(null)
          const data = await post(LIBRARY + '/collect', { sessionId })
          setResult(data)
          if (data.imported) updated()
        }, (error) => {
          if (error.code === 'collect-model-unavailable') return t('collectModelUnavailable')
          if (error.code === 'collect-model-failed') return t('collectModelFailed')
          if (error.code === 'collect-busy') return t('collectBusy')
          if (error.status === 404) return t('collectMissing')
          return libraryError(error, t, labels, 'collectError')
        })
      }
      const summary = result && [
        result.imported ? t('collectSaved').replace('{count}', result.imported)
          : !result.scanned ? t('collectEmpty') : !result.unavailable ? t('collectNoSelection') : null,
        result.unavailable ? t('collectPartial').replace('{count}', result.unavailable) : null,
      ].filter(Boolean).join(' ')
      const feedback = action.error || (action.busy ? label : summary)
      useEffect(() => {
        if (feedback && status.current && !status.current.matches(':popover-open')) status.current.showPopover()
      }, [feedback])
      const props = { disabled: action.busy, onClick: start, title: hint, 'aria-label': label,
        'aria-describedby': hintId, 'aria-busy': action.busy, 'data-action': 'collect-library' }
      const message = feedback ? h('small', { className: action.error ? (native ? 'dn-native-collect-error' : 'dn-warn') : undefined,
        role: action.error ? 'alert' : 'status',
      }, feedback) : null
      if (native) {
        return h(React.Fragment, null,
          h('button', { ...props, className: 'dn-native-action', type: 'button' },
            h(Icon, { name: 'collect', size: 16 }), h('span', { className: 'dn-native-action-label' }, label),
          ),
          h('button', { className: 'dn-native-action dn-native-collect-help', type: 'button',
            popoverTarget: hintId, 'aria-label': t('collectHelp'), title: t('collectHelp'),
          }, h(Icon, { name: 'info', size: 15 })),
          h('div', { id: hintId, popover: 'auto', className: 'dn-native-collect-popover' }, h('small', null, hint)),
          feedback ? h('div', { ref: status, popover: 'auto', className: 'dn-native-collect-popover' }, message) : null,
        )
      }
      return h('div', { className: 'dn-library-collect' },
        h(Button, { ...props, variant: 'small', glyph: 'collect' }, label),
        h('small', { id: hintId }, hint),
        available === false && !action.error ? h('small', null, t('collectModelUnavailable')) : null,
        !action.busy ? message : null,
      )
    }

    function LibraryMobileAccess({ t, labels, locale, copy }) {
      const action = useAction()
      const [grant, setGrant] = useState(null)
      const [feedback, setFeedback] = useState('')
      const [confirming, setConfirming] = useState(false)
      const issueButton = useRef(null)
      const codeInput = useRef(null)
      const revokeButton = useRef(null)
      const descriptionId = useId()
      const expiryId = useId()
      const confirmationId = useId()
      const revokeHintId = useId()
      useSheetDismiss(action.busy, false)

      useEffect(() => {
        if (!grant) return
        const timeout = setTimeout(() => {
          if (codeInput.current?.parentElement.contains(document.activeElement)) {
            (confirming ? revokeButton : issueButton).current?.focus()
          }
          setGrant(null)
          setFeedback('mobileAccessExpired')
        }, Math.max(0, grant.expiresAt - Date.now()))
        return () => clearTimeout(timeout)
      }, [grant, confirming])

      function onError(error, fallback) {
        return isAccessDenied(error.status) ? labels('authRequired') : t(fallback)
      }

      function issue() {
        if (action.busy || confirming) return
        void action.run(async () => {
          setFeedback('')
          setGrant(null)
          const { code, expiresAt } = await post(LIBRARY + '/mobile-access', { action: 'issue' })
          if (typeof code !== 'string' || !/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code) || !Number.isSafeInteger(expiresAt)) {
            throw new Error('bad-response')
          }
          if (expiresAt <= Date.now()) {
            setFeedback('mobileAccessExpired')
            return
          }
          setFeedback('')
          setGrant({ code, expiresAt })
        }, (error) => onError(error, 'mobileAccessIssueError'))
      }

      function closeConfirmation() {
        revokeButton.current?.focus()
        setConfirming(false)
      }

      function revoke() {
        if (action.busy || !confirming) return
        void action.run(async () => {
          setFeedback('')
          setGrant(null)
          await post(LIBRARY + '/mobile-access', { action: 'revoke' })
          setFeedback('mobileAccessRevoked')
          closeConfirmation()
        }, (error) => onError(error, 'mobileAccessRevokeError'))
      }

      const expiresAt = grant && new Date(grant.expiresAt)
      return h('div', { className: 'dn-form dn-library-mobile-access' },
        h('p', { id: descriptionId }, t('mobileAccessDescription')),
        h('p', { className: 'dn-desc' }, t('mobileAccessInstructions'), ' ', t('mobileAccessLifetime')),
        h('div', { className: 'dn-acts' }, h(Button, {
          ref: issueButton, variant: 'primary', 'aria-disabled': action.busy || confirming || undefined,
          'aria-describedby': descriptionId, 'data-action': 'library-mobile-issue', 'data-initial-focus': '', onClick: issue,
        }, t(grant ? 'mobileAccessReplace' : 'mobileAccessIssue'))),
        grant ? h(React.Fragment, null,
          h('div', { className: 'dn-acts' },
            h('input', {
              ref: codeInput, className: 'dn-input dn-library-mobile-code', value: grant.code,
              type: 'text', readOnly: true, spellCheck: false, autoComplete: 'off', dir: 'ltr',
              'aria-label': t('mobileAccessCode'), 'aria-describedby': expiryId, 'data-library-mobile-code': '',
              onFocus: (event) => event.currentTarget.select(),
            }),
            h(Button, {
              disabled: action.busy || confirming, 'data-action': 'library-mobile-copy',
              onClick: async () => {
                if (grant.expiresAt <= Date.now()) return
                if (!(await copy(grant.code))) codeInput.current?.focus()
              },
            }, t('mobileAccessCopy')),
          ),
          h('small', { id: expiryId, role: 'status' }, t('mobileAccessExpires').replace('{time}', expiresAt.toLocaleTimeString(locale, {
            hour: 'numeric', minute: '2-digit', second: '2-digit',
          }))),
        ) : null,
        h('div', { className: 'dn-library-mobile-revoke' },
          h(Button, {
            ref: revokeButton, variant: 'danger', 'aria-disabled': action.busy || undefined,
            'aria-expanded': confirming, 'aria-controls': confirmationId, 'data-action': 'library-mobile-revoke',
            onClick: () => {
              if (action.busy) return
              action.clearError()
              setConfirming(!confirming)
            },
          }, t('mobileAccessRevoke')),
          h('div', { className: 'dn-status', id: confirmationId, hidden: !confirming },
            h('p', { id: revokeHintId }, t('mobileAccessRevokeHint')),
            h('div', { className: 'dn-acts' },
              h(Button, { disabled: action.busy, onClick: closeConfirmation }, labels('cancel')),
              h(Button, {
                variant: 'danger', 'aria-disabled': action.busy || undefined,
                'aria-describedby': revokeHintId, 'data-action': 'library-mobile-revoke-confirm', onClick: revoke,
              }, t('mobileAccessRevokeConfirm')),
            ),
          ),
        ),
        action.error ? h(Notice, { error: true }, action.error) : null,
        action.busy ? h(Notice, null, t(confirming ? 'mobileAccessRevoking' : 'mobileAccessIssuing'))
          : feedback ? h(Notice, null, t(feedback)) : null,
      )
    }

    const EMPTY_LIBRARY_FILTERS = { q: '', workspace: '', collection: '', sessionId: '', from: '', to: '' }

    function LibraryTimeline({ filters, changeFilters, revision, t, labels, locale, updated, openEvent, add, openMobileAccess }) {
      const [view, setView] = useState(libraryView)
      function switchView(next) {
        setView(next)
        try { globalThis.localStorage?.setItem(LIBRARY_VIEW_KEY, next) } catch { /* 内存态即可 */ }
      }
      const metadata = usePoll(libraryPath('/state', { limit: 1 }), 10000)
      const auto = useAction()
      const toggledWorkspace = useRef(null)
      const query = useLibrarySearch(filters.q)
      const { workspace, collection, sessionId, from, to } = filters
      const path = libraryPath('/state', { q: query, workspace, collection, sessionId, since: dayBoundary(from), until: dayBoundary(to, 1) })
      const workspaces = metadata.data?.workspaces || []
      const workspaceEntry = workspaces.find((entry) => entry.id === workspace)
      const sessions = metadata.data?.sessions || []
      const collections = metadata.data?.collections || []
      const canAuto = workspaceEntry?.canAutomate && metadata.data?.workspaceAutomationAvailable
      const active = Object.values(filters).some(Boolean)
      const select = (field) => (value) => changeFilters({ ...filters, [field]: value })
      function toggleAuto(enabled) {
        void auto.run(async () => {
          toggledWorkspace.current = workspace
          await post(LIBRARY + '/auto', { workspace, enabled })
          metadata.setData((data) => data && { ...data, workspaces: data.workspaces.map((entry) =>
            entry.id === workspace ? { ...entry, automatic: enabled } : entry,
          ) })
          await metadata.refresh()
          updated()
        }, (error) => libraryError(error, t, labels, 'saveError'))
      }
      return h(React.Fragment, null,
        h('header', { className: 'dn-header' }, h('div', { className: 'dn-inner dn-context' },
          h('div', { className: 'dn-context-copy' }, h('h1', { className: 'dn-heading' }, t('title')),
            h('small', { className: 'dn-context-meta' }, h(Icon, { name: 'lock', size: 14 }), t('private')),
          ),
          h('div', { className: 'dn-acts' },
            h(Button, { 'aria-haspopup': 'dialog', 'data-action': 'library-mobile-access', onClick: openMobileAccess }, t('mobileAccess')),
            h(Button, { variant: 'primary', glyph: 'plus', 'aria-haspopup': 'dialog', 'data-action': 'library-add', onClick: add }, t('add')),
          ),
        )),
        h('div', { className: 'dn-library-scroll', 'aria-label': t('timeline') }, h('div', { className: 'dn-inner dn-library-inner' },
          h('div', { className: 'dn-library-controls' },
            h('div', { className: 'dn-library-search' },
              h('div', { className: 'dn-library-views', role: 'group', 'aria-label': t('viewMode') },
                h(Button, { variant: view === 'list' ? 'small primary' : 'small', 'aria-pressed': view === 'list', onClick: () => switchView('list') }, t('viewList')),
                h(Button, { variant: view === 'grid' ? 'small primary' : 'small', 'aria-pressed': view === 'grid', onClick: () => switchView('grid') }, t('viewGrid')),
              ),
              h('input', { className: 'dn-input', type: 'search', value: filters.q, maxLength: 256,
                placeholder: t('search'), 'aria-label': t('search'), onChange: (event) => select('q')(event.target.value) }),
            ),
            h('div', { className: 'dn-library-filters' },
              h(LibrarySelect, { label: t('workspace'), value: workspace, onChange: select('workspace') },
                h('option', { value: '' }, t('workspaces')),
                workspace && !workspaceEntry ? h('option', { value: workspace }, workspace) : null,
                workspaces.map((entry) => h('option', { key: entry.id, value: entry.id }, workspaceLabel(entry, t))),
              ),
              h(LibrarySelect, { label: t('collection'), value: collection, onChange: select('collection') },
                h('option', { value: '' }, t('collections')),
                collection && !collections.includes(collection) ? h('option', { value: collection }, collection) : null,
                collections.map((name) => h('option', { key: name, value: name }, name)),
              ),
              h(LibrarySelect, { label: t('session'), value: sessionId, onChange: select('sessionId') },
                h('option', { value: '' }, t('sessions')),
                sessionId && !sessions.some((entry) => entry.id === sessionId) ? h('option', { value: sessionId }, t('thisSession')) : null,
                sessions.map((entry) => h('option', { key: entry.id, value: entry.id }, entry.title || entry.id)),
              ),
              h('label', { className: 'dn-label' }, t('fromDate'), h('input', { className: 'dn-input', type: 'date', value: from, max: to || undefined,
                onChange: (event) => select('from')(event.target.value) })),
              h('label', { className: 'dn-label' }, t('toDate'), h('input', { className: 'dn-input', type: 'date', value: to, min: from || undefined,
                onChange: (event) => select('to')(event.target.value) })),
            ),
            h('div', { className: 'dn-library-auto' },
              canAuto ? h(React.Fragment, null,
                h('label', { className: 'dn-check' }, h('input', {
                  type: 'checkbox', role: 'switch', checked: Boolean(workspaceEntry.automatic), disabled: auto.busy,
                  onChange: (event) => toggleAuto(event.target.checked),
                }), t('automatic')), h('small', null, t('automaticHint')),
              ) : workspace && workspace !== 'local' ? h('small', null, t('automaticUnavailable')) : null,
              active ? h(Button, { variant: 'small naked', onClick: () => changeFilters(EMPTY_LIBRARY_FILTERS) }, t('reset')) : null,
            ),
            auto.error && workspace === toggledWorkspace.current ? h(Notice, { error: true }, auto.error) : null,
            sessionId ? h(LibraryCollect, { key: sessionId, sessionId, t, labels, updated, available: metadata.data?.collectionAvailable }) : null,
          ),
          h(LibraryTimelineResults, { key: path, view, path, revision, filtered: active, t, labels, locale, openEvent }),
        )),
      )
    }

    function listInput(value) {
      return [...new Set(value.split(/[,，\n]/).map((entry) => entry.trim()).filter(Boolean))]
    }

    function LibraryForm({ t, labels, workspace, item, version, capture, onSaved, onCancel }) {
      const metadata = useOnce(libraryPath('/state', { limit: 1 }))
      const [targetWorkspace, setTargetWorkspace] = useState(item?.workspace || workspace || 'local')
      const [kind, setKind] = useState(item?.kind || 'file')
      const [chosen, setChosen] = useState(null)
      const chosenControl = useRef(null)
      const [title, setTitle] = useState(version?.title || '')
      const [text, setText] = useState(version?.text || '')
      const [url, setUrl] = useState(version?.url || '')
      const [tags, setTags] = useState((version?.tags || item?.tags || capture?.item.tags || []).join(', '))
      const [collections, setCollections] = useState((version?.collections || item?.collections || []).join(', '))
      const [file, setFile] = useState(null)
      const action = useAction()
      const dirty = Boolean(file || chosen || targetWorkspace !== (item?.workspace || workspace || 'local') || kind !== (item?.kind || 'file') ||
        title !== (version?.title || '') || text !== (version?.text || '') || url !== (version?.url || '') ||
        tags !== (version?.tags || item?.tags || capture?.item.tags || []).join(', ') ||
        collections !== (version?.collections || item?.collections || []).join(', '))
      const requestDismiss = useSheetDismiss(action.busy, dirty)
      const workspaces = metadata.data?.workspaces || []
      const usableWorkspaces = workspaces.some((entry) => entry.id === 'local') ? workspaces : [{ id: 'local' }, ...workspaces]
      const catalog = !item && !capture && (kind === 'skill' || kind === 'plugin')
      const contentKind = ['note', 'link', 'card'].includes(kind)
      const fileKind = kind === 'file'
      const maxBytes = metadata.data?.maxFileBytes
      const tooLarge = file && Number.isFinite(maxBytes) && file.size > maxBytes
      const uploadHint = fileUploadHint(maxBytes, labels)
      let valid = title.trim() && (!contentKind || (kind === 'link' ? httpUrl(url.trim()) : text.trim()))
      if (capture) valid = true
      else if (catalog) valid = Boolean(chosen)
      else if (fileKind) valid = !tooLarge && (file || item && title.trim())
      useLayoutEffect(() => {
        if (chosen) chosenControl.current?.focus({ preventScroll: true })
      }, [chosen])
      const captureTitle = capture?.item.title || capture?.item.name || t(capture?.item.kind, t('title'))
      async function save() {
        const classification = { tags: listInput(tags), collections: listInput(collections) }
        if (capture) {
          const { bucket, item, roomId } = capture
          return post(LIBRARY + '/save', { ...classification, workspace: targetWorkspace, bucket, id: item.id, roomId })
        }
        if (catalog) return post(LIBRARY + '/save', { ...classification, workspace: targetWorkspace, catalog: kind, name: chosen.selector })
        const fields = { ...classification, title: title.trim() }
        if (item) fields.itemId = item.id
        else fields.workspace = targetWorkspace
        if (fileKind && file) {
          const query = new URLSearchParams({ name: file.name })
          if (fields.title) query.set('title', fields.title)
          if (fields.itemId) query.set('itemId', fields.itemId)
          else query.set('workspace', targetWorkspace)
          for (const tag of fields.tags.length ? fields.tags : ['']) query.append('tag', tag)
          for (const collection of fields.collections.length ? fields.collections : ['']) query.append('collection', collection)
          return call(LIBRARY + '/upload?' + query, {
            method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file,
          })
        }
        if (!item || contentKind) fields.kind = kind
        if (contentKind && (!item || text !== (version?.text || ''))) fields.text = text
        if (kind === 'link' && (!item || url.trim() !== version?.url)) fields.url = url.trim()
        return post(LIBRARY + '/save', fields)
      }
      return h('form', { className: 'dn-form', onSubmit: (event) => {
        event.preventDefault()
        if (!valid) return
        void action.run(async () => onSaved(await save()), (error) => libraryError(error, t, labels, 'saveError'))
      } },
        capture ? h(Attachment, { glyph: kindGlyph(capture.item.kind), title: captureTitle,
          meta: t(capture.item.kind, labels(capture.item.kind, t('title'))) }) : null,
        !item ? h(LibrarySelect, { label: t('workspace'), value: targetWorkspace, onChange: setTargetWorkspace,
          disabled: action.busy, 'data-initial-focus': capture ? '' : undefined },
          !usableWorkspaces.some((entry) => entry.id === targetWorkspace) ? h('option', { value: targetWorkspace }, targetWorkspace) : null,
          usableWorkspaces.map((entry) => h('option', { key: entry.id, value: entry.id }, workspaceLabel(entry, t))),
        ) : null,
        !item && !capture ? h(LibrarySelect, { label: t('kind'), value: kind, disabled: action.busy, name: 'kind', onChange: (value) => {
          setKind(value)
          setFile(null)
          setChosen(null)
          action.clearError()
        } },
          h('option', { value: 'file' }, t('file')),
          h('option', { value: 'skill' }, t('localSkill')),
          h('option', { value: 'plugin' }, t('localPlugin')),
          ...['note', 'link', 'card'].map((entry) => h('option', { key: entry, value: entry }, t(entry))),
        ) : null,
        catalog ? chosen
          ? h(Attachment, { glyph: kind, title: chosen.title, meta: chosen.id },
              h(Button, { ref: chosenControl, variant: 'small', disabled: action.busy, onClick: () => {
                setChosen(null)
                action.clearError()
              } }, t('changeCatalog')),
            )
          : h(CatalogSelection, { key: kind, kind, t: labels, disabled: action.busy,
              select: (title, selector, id) => setChosen({ title, selector, id }), selectLabel: t('chooseCatalog'),
            })
          : null,
        !capture && !catalog ? h('label', { className: 'dn-label' }, t('itemTitle'), h('input', {
          className: 'dn-input', maxLength: 200, value: title, required: !fileKind, disabled: action.busy, 'data-initial-focus': '',
          placeholder: fileKind && file ? t('titleDefault') : undefined, onChange: (event) => setTitle(event.target.value),
        })) : null,
        !capture && kind === 'link' ? h('label', { className: 'dn-label' }, t('url'), h('input', {
          className: 'dn-input', type: 'url', required: true, maxLength: 2048, value: url, disabled: action.busy,
          onChange: (event) => setUrl(event.target.value),
        })) : null,
        !capture && contentKind ? h('label', { className: 'dn-label' }, t('body'), h('textarea', {
          className: 'dn-textarea', rows: 6, value: text, required: kind !== 'link', disabled: action.busy,
          onChange: (event) => setText(event.target.value),
        })) : null,
        !capture && fileKind ? h('label', { className: 'dn-label' }, t(item ? 'replaceFile' : 'file'), h('input', {
          className: 'dn-input', type: 'file', required: !item, disabled: action.busy,
          onChange: (event) => setFile(event.target.files?.[0] || null),
        }), tooLarge ? h('small', { role: 'alert' }, labels('fileTooLarge') + ' ' + fmtSize(maxBytes, true))
          : uploadHint ? h('small', null, uploadHint) : null) : null,
        h('div', { className: 'dn-label-row' },
          h('label', { className: 'dn-label' }, t('tags'), h('input', {
            className: 'dn-input', value: tags, placeholder: t('tagHint'), disabled: action.busy,
            onChange: (event) => setTags(event.target.value),
          })),
          h('label', { className: 'dn-label' }, t('collection'), h('input', {
            className: 'dn-input', value: collections, placeholder: t('tagHint'), disabled: action.busy,
            onChange: (event) => setCollections(event.target.value),
          })),
        ),
        action.error ? h(Notice, { error: true }, action.error) : null,
        h('div', { className: 'dn-form-actions' },
          h(Button, { onClick: () => requestDismiss ? requestDismiss(onCancel) : onCancel(), disabled: action.busy }, labels('cancel')),
          h(Button, { type: 'submit', variant: 'primary', disabled: !valid || action.busy }, t(action.busy ? 'saving' : item ? 'saveVersion' : 'save')),
        ),
      )
    }

    function LibraryEdit({ id, t, labels, onSaved, onCancel }) {
      const request = useOnce(libraryPath('/item', { id }))
      return request.data ? h(LibraryForm, { item: request.data.item, version: request.data.version, t, labels, onSaved, onCancel })
        : h(LibraryFeedback, { request, t, labels })
    }

    function LibraryFiles({ files, t, labels, getHref, preview }) {
      if (!files?.length) return null
      return h('ul', { className: 'dn-library-files dn-library-list', 'aria-label': t('files') }, files.map((file) => {
        const href = getHref?.(file.id)
        const inline = href && preview && /\.(?:png|jpe?g|webp|gif|pdf)$/i.test(file.name || '')
        return h('li', { key: file.id },
          href ? h('a', { className: 'dn-btn small', href, download: file.name || '' }, h(Icon, { name: 'download', size: 15 }), file.name)
            : h('span', null, file.name),
          h('small', null, fmtSize(file.size)),
          inline ? h('a', { className: 'dn-library-link', href: href + '&inline=1', target: '_blank', rel: 'noopener noreferrer' }, labels('view')) : null,
        )
      }))
    }

    function TextPreview({ href, t }) {
      const [text, setText] = useState(null)
      const [failed, setFailed] = useState(false)
      useEffect(() => {
        let alive = true
        const controller = new AbortController()
        fetch(href, { signal: controller.signal, cache: 'no-store' }).then((response) => {
          if (!response.ok) throw new Error('HTTP ' + response.status)
          return response.text()
        }).then((content) => {
          if (alive) setText(content.slice(0, 8000))
        }).catch(() => {
          if (alive) setFailed(true)
        })
        return () => { alive = false; controller.abort() }
      }, [href])
      if (failed) return null
      if (text === null) return h('small', { role: 'status' }, t('loading'))
      return h('pre', { className: 'dn-library-filetext', tabIndex: 0 }, text)
    }

    const TEXT_FILE = /\.(?:md|markdown|mdown|mdx|mkd|txt|text|json|jsonc|json5|ya?ml|toml|ini|cfg|conf|env|csv|tsv|log|xml|x?html|css|scss|sass|less|js|mjs|cjs|jsx|ts|tsx|vue|svelte|py|pyi|rb|php|go|rs|java|kt|swift|c|h|cc|cpp|hpp|cs|sh|bash|zsh|fish|ps1|bat|cmd|sql|graphql|gql|diff|patch)$/i
    const IMAGE_FILE = /\.(?:avif|bmp|gif|heic|heif|ico|jpe?g|png|svg|tiff?|webp)$/i
    const VIDEO_FILE = /\.(?:avi|m4v|mkv|mov|mp4|mpe?g|ogv|webm|wmv)$/i
    const AUDIO_FILE = /\.(?:aac|flac|m4a|mp3|oga|ogg|opus|wav)$/i
    const PDF_FILE = /\.pdf$/i

    function LibraryFileDetail({ id, version, t, labels }) {
      const files = version.files || []
      return h('div', { className: 'dn-library-file-detail' }, files.map((file) => {
        const href = API + libraryPath('/file', { id, versionId: version.id, fileId: file.id })
        const inline = href + '&inline=1'
        const name = file.name || ''
        return h('div', { key: file.id, className: 'dn-library-file' },
          h('div', { className: 'dn-library-file-row' },
            h('a', { className: 'dn-btn small', href, download: name }, h(Icon, { name: 'download', size: 15 }), name),
            h('small', null, fmtSize(file.size)),
            h('a', { className: 'dn-library-link', href: inline, target: '_blank', rel: 'noopener noreferrer' }, labels('view')),
          ),
          IMAGE_FILE.test(name) ? h('img', { className: 'dn-library-preview', src: inline, alt: name, loading: 'lazy' })
            : VIDEO_FILE.test(name) ? h('video', { className: 'dn-library-preview', src: inline, controls: true, preload: 'metadata' })
              : AUDIO_FILE.test(name) ? h('audio', { className: 'dn-library-audio', src: inline, controls: true, preload: 'metadata' })
                : PDF_FILE.test(name) ? h('iframe', { className: 'dn-library-pdf', src: inline, title: name })
                  : TEXT_FILE.test(name) ? h(TextPreview, { href, t }) : null,
        )
      }))
    }

    function LibrarySnapshot({ snapshot, t, labels, locale, getHref, attachmentHint = false }) {
      const entries = snapshot.entries || []
      const messages = snapshot.messages || []
      return h('div', { className: 'dn-library-snapshot' },
        entries.map((entry, index) => {
          const url = httpUrl(entry.url)
          const number = entry.number ?? (typeof entry.version === 'number' ? entry.version : entry.version?.number)
          return h(Attachment, { key: index, glyph: kindGlyph(entry.kind), title: entry.title,
            meta: [t(materialKind(entry), labels(entry.kind, entry.kind)), number != null && versionLabel({ number }, t)].filter(Boolean).join(' · '),
          },
          url ? h('a', { className: 'dn-library-link', href: url, target: '_blank', rel: 'noopener noreferrer' }, url) : null,
          entry.text ? h('pre', { className: 'dn-inbox-content', tabIndex: 0 }, entry.text) : null,
          entry.excerpt ? h('blockquote', { className: 'dn-library-quote' }, entry.sourceTitle ? h('small', null, entry.sourceTitle, h('br')) : null, entry.excerpt) : null,
          h(LibraryFiles, { files: entry.files, t, labels, getHref }),
          )
        }),
        messages.length ? h('section', { 'aria-label': t('messages') }, messages.map((message, index) =>
          h('article', { key: index, className: 'dn-attachment' },
            h('div', { className: 'dn-entry-meta' }, h('strong', null, t(message.role, message.role)),
              message.title ? h('small', null, message.title) : null, h(Stamp, { at: message.at, locale })),
            h('pre', { className: 'dn-inbox-content', tabIndex: 0 }, message.text),
          ),
        )) : null,
        attachmentHint && entries.some((entry) => entry.files?.length) ? h('small', null, t('attachmentOnly')) : null,
      )
    }

    function LibraryHistory({ id, t, labels, locale, openVersion }) {
      const request = useOnce(libraryPath('/history', { id }))
      const share = request.data?.share
      if (!share) return h(LibraryFeedback, { request, t, labels, fallback: 'historyError' })
      return h(React.Fragment, null,
        h('div', { className: 'dn-acts' }, h('strong', null, share.snapshot.title || share.title),
          h('small', null, roomLabel(share.room)), h(Stamp, { at: share.at, locale }),
        ),
        h(LibrarySnapshot, { snapshot: share.snapshot, t, labels, locale,
          getHref: (fileId) => API + libraryPath('/history-file', { id, fileId }),
        }),
        (share.entries || []).map((entry, index) => h(Button, {
          key: index, variant: 'small', onClick: () => openVersion(entry.id, entry.versionId),
        }, share.snapshot.entries[index]?.title || t('version'))),
      )
    }

    function LibraryDetail({ id, versionId, room, t, labels, locale, edit, share, openSource, say }) {
      const [selected, setSelected] = useState(versionId)
      const request = useOnce(libraryPath('/item', { id, versionId: selected }))
      const retained = useRef(null)
      if (request.data?.item) retained.current = request.data.item
      const item = retained.current
      const version = request.data?.version
      const jump = useAction()
      if (!item) return h(LibraryFeedback, { request, t, labels })
      const versions = versionOrder(item)
      const source = version?.source
      const url = httpUrl(version?.url)
      const tags = version?.tags || item.tags || []
      const collections = version?.collections || item.collections || []
      return h(React.Fragment, null,
        h(LibrarySelect, { label: t('versions'), value: selected || version?.id || '', onChange: setSelected },
          versions.map((entry) => h('option', { key: entry.id, value: entry.id }, [versionLabel(entry, t), entry.title,
            entry.at && new Date(entry.at).toLocaleString(locale)].filter(Boolean).join(' · '))),
        ),
        h(LibraryFeedback, { request, t, labels }),
        version ? h(React.Fragment, null,
          h('h3', { className: 'dn-library-heading' }, version.title),
          url ? h('a', { className: 'dn-library-link', href: url, target: '_blank', rel: 'noopener noreferrer' }, url) : null,
          version.text ? h('pre', { className: 'dn-inbox-content', tabIndex: 0 }, version.text) : null,
          version.files?.length ? h(LibraryFileDetail, { id, version, t, labels }) : null,
          tags.length ? h('div', { className: 'dn-acts', 'aria-label': t('tags') }, tags.map((tag) => h('span', { className: 'dn-badge', key: tag }, tag))) : null,
          collections.length ? h('div', { className: 'dn-acts' }, h('small', null, t('collection')),
            collections.map((collection) => h('span', { className: 'dn-badge', key: collection }, collection))) : null,
          source?.title || source?.excerpt || source?.sessionId ? h('section', { className: 'dn-section-list', 'aria-label': t('source') },
            h('h3', null, t('source')), source.title ? h('small', null, source.title) : null,
            source.excerpt ? h('blockquote', { className: 'dn-library-quote', 'aria-label': t('sourceQuote') }, source.excerpt) : null,
            source.sessionId && openSource ? h('div', { className: 'dn-acts' }, h(Button, {
              variant: 'small', disabled: jump.busy, onClick: () => void jump.run(async () => {
                await openSource(source)
              }, () => { say(t('sourceUnavailable'), true); return t('sourceUnavailable') }),
            }, t('browseSession'))) : null,
            jump.error ? h(Notice, { error: true }, jump.error) : null,
          ) : null,
          h('div', { className: 'dn-form-actions' },
            h(Button, { onClick: () => edit(id, version.id) }, t('edit')),
            h(Button, { variant: 'primary', glyph: 'send', onClick: () => share(item, version, room) }, t('shareSession')),
          ),
        ) : null,
      )
    }

    function LibraryPickItem({ item, selection, disabled, t, onSelect }) {
      const [candidate, setCandidate] = useState('')
      const versions = versionOrder(item)
      const versionId = candidate || selection?.version.id || ''
      const version = versions.find((entry) => entry.id === versionId)
      return h('div', { className: 'dn-option dn-library-picker-item' },
        h('strong', null, item.title),
        h(LibrarySelect, { label: t('versionChoose'), value: versionId, disabled, onChange: setCandidate },
          h('option', { value: '', disabled: true }, t('versionChoose')),
          versions.map((entry) => h('option', { key: entry.id, value: entry.id }, versionLabel(entry, t) + ' · ' + entry.title)),
        ),
        h('div', { className: 'dn-acts' }, h(Button, {
          variant: 'small', disabled: disabled || !version || version.id === selection?.version.id,
          onClick: () => onSelect(item, version),
        }, version && version.id === selection?.version.id ? t('selected') : t('addToShare'))),
      )
    }

    function LibraryPickResults({ path, picked, t, labels, disabled, onSelect }) {
      const feed = useLibraryFeed(path, 0)
      return h(React.Fragment, null,
        h(LibraryFeedback, { request: feed.request, t, labels }),
        feed.request.data && !feed.items.size ? h('small', null, t('noMatches')) : null,
        [...feed.items.values()].map((item) => h(LibraryPickItem, {
          key: item.id, item, selection: picked.get(item.id), disabled, t, onSelect,
        })),
        h(LibraryMore, { feed, t, labels }),
      )
    }

    function LibraryPick({ picked, t, labels, disabled, onSelect }) {
      const [query, setQuery] = useState('')
      const path = libraryPath('/state', { q: useLibrarySearch(query) })
      return h('section', { className: 'dn-section-list', 'aria-label': t('fromLibrary') },
        h('input', { className: 'dn-input', type: 'search', value: query, maxLength: 256, 'data-initial-focus': '',
          placeholder: t('search'), 'aria-label': t('search'), onChange: (event) => setQuery(event.target.value),
        }),
        h(LibraryPickResults, { key: path, path, picked, t, labels, disabled, onSelect }),
      )
    }

    const MAX_LIBRARY_SHARE_ITEMS = 24
    const MAX_LIBRARY_SHARE_MESSAGES = 80
    const MAX_LIBRARY_SHARE_MESSAGE_BYTES = 1024 * 1024

    function LibraryMessages({ sessionId, selected, setSelected, disabled, t, labels, locale }) {
      const request = useOnce(libraryPath('/session', { id: sessionId }))
      const session = request.data?.session
      const [earlier, setEarlier] = useState([])
      const paging = useAction()
      const messages = React.useMemo(() => {
        const encoder = new TextEncoder()
        const available = new Map()
        for (const page of [session, ...earlier]) {
          for (const message of page?.messages || []) {
            if (available.has(message.seq)) continue
            const text = message.text || ''
            const excerpt = text.slice(0, 560)
            available.set(message.seq, { ...message,
              bytes: encoder.encode(text).byteLength,
              excerpt: text.length > excerpt.length ? excerpt.replace(/[\uD800-\uDBFF]$/, '') + '…' : excerpt,
            })
          }
        }
        return [...available.values()].sort((a, b) => a.seq - b.seq)
      }, [session, earlier])
      if (!session) return h(LibraryFeedback, { request, t, labels, fallback: 'sessionError' })
      const page = earlier.at(-1) || session
      const nextBefore = page.nextBefore
      const selectable = messages.filter((message) => !message.truncated && message.bytes <= MAX_LIBRARY_SHARE_MESSAGE_BYTES)
      const selectionSize = [...selected.values()].reduce((sum, bytes) => sum + bytes, 0)
      const all = new Map(selectable.map((message) => [message.seq, message.bytes]))
      const allFit = all.size <= MAX_LIBRARY_SHARE_MESSAGES &&
        [...all.values()].reduce((sum, bytes) => sum + bytes, 0) <= MAX_LIBRARY_SHARE_MESSAGE_BYTES
      const allSelected = all.size > 0 && all.size === selected.size && [...all.keys()].every((seq) => selected.has(seq))
      function earlierPage() {
        void paging.run(async () => {
          const result = await call(libraryPath('/session', { id: sessionId, before: nextBefore }), { cache: 'no-store' })
          if (!result.session || (result.session.nextBefore != null && result.session.nextBefore >= nextBefore)) throw new Error('bad-response')
          setEarlier((current) => [...current, result.session])
        }, (error) => libraryError(error, t, labels, 'sessionError'))
      }
      return h('section', { className: 'dn-section-list', 'aria-label': t('messages') },
        h('h3', null, session.title || t('session')),
        Number.isSafeInteger(nextBefore) ? h('div', { className: 'dn-acts' }, h(Button, {
          variant: 'small', disabled: disabled || paging.busy, onClick: earlierPage,
        }, paging.busy ? labels('loading') : t('olderMessages'))) : page.truncated ? h('small', null, t('historyLimited')) : null,
        paging.error ? h(Notice, { error: true }, paging.error) : null,
        !messages.length ? h('small', null, t('noMessages')) : h(React.Fragment, null,
          h('label', { className: 'dn-check' }, h('input', {
            type: 'checkbox', checked: allSelected, disabled: disabled || !all.size || !allFit,
            onChange: (event) => setSelected(event.target.checked ? all : new Map()),
          }), t('selectAll')),
          !allFit ? h('small', null, t('selectAllUnavailable')) : null,
          messages.map((message) => {
            const checked = selected.has(message.seq)
            const tooLong = message.truncated || message.bytes > MAX_LIBRARY_SHARE_MESSAGE_BYTES
            const cannotAdd = !checked && (selected.size >= MAX_LIBRARY_SHARE_MESSAGES || selectionSize + message.bytes > MAX_LIBRARY_SHARE_MESSAGE_BYTES)
            return h('label', { key: message.seq, className: 'dn-option dn-library-message' },
              h('input', {
                type: 'checkbox', checked, 'data-message-seq': message.seq, disabled: disabled || tooLong || cannotAdd,
                onChange: (event) => {
                  const next = new Map(selected)
                  if (event.target.checked) next.set(message.seq, message.bytes)
                  else next.delete(message.seq)
                  setSelected(next)
                },
              }),
              h('span', { className: 'dn-copy' }, h('span', { className: 'dn-entry-meta' },
                h('strong', null, message.progress ? t('progressReply') : t(message.role, message.role)), h(Stamp, { at: message.at, locale }),
              ), h('small', null, message.excerpt),
              tooLong ? h('small', null, t('messageTooLong')) : cannotAdd ? h('small', null, t('selectAllUnavailable')) : null),
            )
          }),
        ),
      )
    }

    function LibraryShare({ target: panelTarget, currentRoom: panelRoom, sessionId, initial, t, labels, locale, onRoom, onShared }) {
      const roomStatus = usePoll('/state', 2000, Boolean(sessionId))
      const currentRoom = sessionId ? roomStatus.data?.room : panelRoom
      const [pinnedRoom, setPinnedRoom] = useState(undefined)
      const target = sessionId ? pinnedRoom : panelTarget
      const [openingRoom, setOpeningRoom] = useState(false)
      const [picked, setPicked] = useState(() => new Map(initial ? [[initial.item.id, initial]] : []))
      const [messages, setMessages] = useState(() => new Map())
      const [preview, setPreview] = useState(null)
      const [expired, setExpired] = useState(false)
      const [libraryOpen, setLibraryOpen] = useState(!sessionId)
      const selection = useRef(null)
      const restoreSelectionFocus = useRef(false)
      const previewHeading = useRef(null)
      const action = useAction()
      const active = Boolean(target && currentRoom?.id === target.id && !roomStatus.error)
      const editingDisabled = action.busy || (!sessionId && !active)
      const overLimit = picked.size > MAX_LIBRARY_SHARE_ITEMS || messages.size > MAX_LIBRARY_SHARE_MESSAGES
      const requestDismiss = useSheetDismiss(action.busy, Boolean(picked.size || messages.size || preview))
      const goToRoom = () => requestDismiss ? requestDismiss(onRoom) : onRoom()
      useLayoutEffect(() => {
        if (sessionId && roomStatus.data) setPinnedRoom((pinned) => pinned === undefined ? shareTarget(currentRoom) : pinned)
      }, [sessionId, roomStatus.data, currentRoom])
      useLayoutEffect(() => {
        if (preview) previewHeading.current?.focus()
        else if (restoreSelectionFocus.current) {
          const previewButton = selection.current?.querySelector('button[data-action="preview-share"]:not(:disabled)')
          const focusTarget = previewButton || selection.current
          focusTarget?.focus()
          restoreSelectionFocus.current = false
        }
      }, [preview, target?.id])
      useEffect(() => {
        if (!preview) return
        const timer = setTimeout(() => setExpired(true), Math.max(0, new Date(preview.expiresAt).getTime() - Date.now()))
        return () => clearTimeout(timer)
      }, [preview])
      function choose(item, version) {
        setPicked((entries) => new Map(entries).set(item.id, { item, version }))
      }
      function unpick(id) {
        setPicked((entries) => {
          const next = new Map(entries)
          next.delete(id)
          return next
        })
      }
      function editSelection() {
        restoreSelectionFocus.current = true
        setPreview(null)
        setExpired(false)
        action.clearError()
      }
      function bindRoom(room) {
        editSelection()
        setPinnedRoom(shareTarget(room))
        setOpeningRoom(false)
      }
      async function openRoom(options) {
        try {
          const result = await post('/open', { ...options, keepExisting: true })
          if (!result.room?.id) throw new Error('bad-response')
          roomStatus.setData((state) => ({ ...state, room: result.room }))
          bindRoom(result.room)
        } finally {
          void roomStatus.refresh()
        }
      }
      function shareError(error, fallback) {
        if (sessionId && ['room-changed', 'no-room'].includes(error.code)) void roomStatus.refresh()
        return libraryError(error, t, labels, fallback)
      }
      async function createPreview() {
        const result = await post(LIBRARY + '/preview', {
          roomId: target.id,
          entries: [...picked.values()].map(({ item, version }) => ({ id: item.id, versionId: version.id })),
          messages: [...messages.keys()].sort((a, b) => a - b).map((seq) => ({ sessionId, seq })),
        })
        if (!result.preview?.id || result.preview.room?.id !== target.id) throw new Error('bad-response')
        setExpired(false)
        setPreview(result.preview)
      }
      async function send() {
        const result = await post(LIBRARY + '/share', { previewId: preview.id })
        if (!result.item?.id) throw new Error('bad-response')
        onShared(preview.room, picked.size > 0)
      }
      function roomOptions() {
        if (!sessionId) return active ? null : h(Notice, { error: Boolean(target) }, target ? labels('roomChanged') : t('roomRequired'),
          h('div', { className: 'dn-acts' }, h(Button, { variant: 'small', disabled: action.busy, onClick: goToRoom }, t('openRoom'))),
        )
        if (active) return null
        const unavailable = Boolean(roomStatus.error || !roomStatus.data)
        return h(React.Fragment, null,
          unavailable ? h(LibraryFeedback, { request: roomStatus, t: labels, labels, fallback: 'stateError' }) : h(React.Fragment, null,
            target ? h(Notice, { error: true }, labels('roomChanged')) : null,
            currentRoom ? h('div', { className: 'dn-acts' }, h(Button, {
              disabled: action.busy, 'data-action': 'bind-share-room', onClick: () => bindRoom(currentRoom),
            }, t(target ? 'useRoom' : 'useFirstRoom').replace('{room}', roomLabel(currentRoom))))
              : h(React.Fragment, null,
                  h('small', null, t('roomRequiredToShare')),
                  !openingRoom ? h('div', { className: 'dn-acts' }, h(Button, {
                    glyph: 'plus', disabled: action.busy, 'data-action': 'open-share-room', onClick: () => { action.clearError(); setOpeningRoom(true) },
                  }, labels('openRoom'))) : null,
                ),
          ),
          openingRoom ? h('div', { hidden: !unavailable && Boolean(currentRoom) }, h(OpenRoomForm, {
            host: roomStatus.data?.defaultHostName || '', t: labels, sharedAction: action, onOpen: openRoom,
            disabled: unavailable || Boolean(currentRoom),
            onError: (error) => operationError(error, labels, labels, labels('openError')),
          })) : null,
        )
      }
      if (!sessionId && !target) return roomOptions()
      return h(React.Fragment, null,
        target ? h('div', { className: 'dn-status', role: 'group', 'aria-label': t('target') },
          h('strong', null, roomLabel(target)), ' · ', t('audience'),
        ) : null,
        roomOptions(),
        h('div', { className: 'dn-section-list', hidden: Boolean(preview), ref: selection, tabIndex: -1, role: 'group', 'aria-label': t('selected') },
          sessionId ? h('div', { className: 'dn-acts' }, h(Button, {
            variant: 'small', glyph: 'library', 'aria-expanded': libraryOpen, onClick: () => setLibraryOpen(!libraryOpen),
          }, t('shareAttachments'))) : null,
          h('div', { className: 'dn-section-list dn-share-choices' },
            picked.size ? h('ul', { className: 'dn-library-list', 'aria-label': t('selected') }, [...picked.values()].map(({ item, version }) =>
              h('li', { className: 'dn-option dn-library-picker-item', key: item.id },
                h('strong', null, version.title),
                h('div', { className: 'dn-acts' },
                  h('small', null, versionLabel(version, t)),
                  h(Button, { variant: 'small naked', glyph: 'close', label: t('removeSelection') + ' · ' + version.title,
                    disabled: action.busy, onClick: () => unpick(item.id) }),
                ),
              ),
            )) : null,
            libraryOpen ? h(LibraryPick, { picked, t, labels, disabled: editingDisabled, onSelect: choose }) : null,
            sessionId ? h(LibraryMessages, { sessionId, selected: messages, setSelected: setMessages, disabled: editingDisabled, t, labels, locale }) : null,
          ),
          overLimit ? h(Notice, { error: true }, t('selectionLimit')) : null,
          h('div', { className: 'dn-form-actions dn-share-actions' },
            h('small', { role: 'status' }, [
              sessionId ? t('selectedMessages').replace('{count}', messages.size) : '',
              picked.size || !sessionId ? t('selectedArtifacts').replace('{count}', picked.size) : '',
            ].filter(Boolean).join(' · ')),
            h(Button, {
              variant: 'primary', 'data-action': 'preview-share', disabled: !active || action.busy || overLimit || !(picked.size || messages.size),
              onClick: () => void action.run(createPreview, (error) => error.code === 'selection-too-large'
                ? t('shareTooLarge') : shareError(error, 'makePreviewError')),
            }, action.busy && active ? labels('loading') : t('preview')),
          ),
        ),
        preview ? h(React.Fragment, null,
          h('h3', { tabIndex: -1, ref: previewHeading }, preview.title),
          h('div', { className: 'dn-share-choices', role: 'region', 'aria-label': t('preview'), tabIndex: 0 },
            h(LibrarySnapshot, { snapshot: preview, t, labels, locale, attachmentHint: true }),
          ),
          expired ? h(Notice, { error: true }, t('expired')) : null,
          h('div', { className: 'dn-form-actions dn-share-actions' },
            h(Button, { disabled: action.busy, onClick: editSelection }, t('back')),
            h(Button, { variant: 'primary', glyph: 'send', 'data-action': 'send-share', disabled: !active || expired || action.busy,
              onClick: () => void action.run(send, (error) => {
                if (error.code === 'preview-expired') { setExpired(true); return '' }
                return shareError(error, 'shareError')
              }),
            }, action.busy ? labels('loading') : t('confirm')),
          ),
        ) : null,
        action.error ? h(Notice, { error: true }, action.error) : null,
      )
    }

    function NearbyPanel({ inboxLocale, installLocale, panelLocale, libraryLocale, libraryBridge, openSource }) {
      const { locale, t } = useLabels(panelLocale, PANEL_LABELS)
      const { t: inbox } = useLabels(inboxLocale, INBOX_LABELS)
      const { t: installLabels } = useLabels(installLocale, INSTALL_LABELS)
      const { t: library } = useLabels(libraryLocale, LIBRARY_LABELS)
      const labels = (id, fallback = id) => t(id, inbox(id, fallback))
      const { intent, revision } = useSyncExternalStore(libraryBridge.subscribe, libraryBridge.getSnapshot)
      const [destination, setDestination] = useState('room')
      const [libraryFilters, setLibraryFilters] = useState(EMPTY_LIBRARY_FILTERS)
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
      const isLibrary = destination === 'library'
      const roomKey = room ? 'room:' + room.id : ''
      const target = isLibrary ? null : isInbox ? { key: 'inbox' } : room ? { key: roomKey, roomId: room.id } : null
      const inboxItems = inboxFeed.data?.items || []
      const installRequests = requests.data?.requests || []
      const pendingCount = installRequests.filter((request) => request.status === 'pending').length
      const hasRunning = installRequests.some((request) => request.status === 'running')
      const host = state.data?.defaultHostName || t('thisComputer')
      const inboxUploadLimit = state.data?.maxFileBytes
      const roomUploadLimit = room?.maxFileBytes === null ? null : room?.maxFileBytes
        ?? (room?.relay?.state === 'up' ? LEGACY_ROOM_RELAY_UPLOAD_BYTES : inboxUploadLimit)

      useEffect(() => () => clearTimeout(timer.current), [])
      useEffect(() => {
        if (!intent || !libraryBridge.take(intent)) return
        dismiss()
        setLibraryFilters({ ...EMPTY_LIBRARY_FILTERS, sessionId: intent.sessionId })
        chooseDestination('library')
      }, [intent])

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

      function openLibraryVersion(id, versionId) {
        setSheet({ type: 'library-item', id, versionId })
      }

      function startLibraryShare({ pinnedRoom, initial, target }) {
        setSheet({ type: 'library-share', room: shareTarget(pinnedRoom), target, initial })
      }

      function savedToLibrary({ item, version }) {
        setSheet((current) => {
          if (current !== sheet) return current
          return { type: 'library-item', id: item.id, versionId: version.id }
        })
        libraryBridge.updated()
        say(library('saved'))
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
          const maxBytes = roomId ? roomUploadLimit : inboxUploadLimit
          const tooLarge = Number.isFinite(maxBytes) ? t('fileTooLarge') + ' ' + fmtSize(maxBytes, true) : ''
          fileUploads.uploadFiles(draft.files, {
            ...selected, maxBytes, path: roomId ? '/share' : INBOX + '/upload', tooLarge,
            interrupted: inbox('uploadInterrupted'),
            errorText: (data, status) => {
              if (status === 413) {
                if (Number.isFinite(data?.maxFileBytes)) return t('fileTooLarge') + ' ' + fmtSize(data.maxFileBytes, true)
                if (data?.error === 'too-large' && tooLarge) return tooLarge
                return inbox('uploadRequestTooLarge')
              }
              return operationError({ status, code: data?.error, detail: data?.detail }, t, inbox, inbox('uploadError'))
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
        archive: (capture) => setSheet({ type: 'library-capture', capture, target: { roomId: capture.roomId } }),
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
            h(Button, { variant: 'small', 'data-action': 'caileme-chat', 'aria-haspopup': 'dialog', onClick: () => openSheet('caileme-chat', target) }, t('cailemeChat')),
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
        const cannotUseRoom = !active && ['invite', 'settings', 'caileme-chat', 'attach', 'library-capture'].includes(sheet.type)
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
          case 'caileme-chat':
            title = t('cailemeChat')
            body = active && room ? h(ModelChat, { room, t, copy }) : null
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
            body = h(AttachmentPicker, { target: selected, t, library, uploadHint: fileUploadHint(selected.roomId ? roomUploadLimit : inboxUploadLimit, t),
              select: (type) => type === 'library-share' ? startLibraryShare({ pinnedRoom: room, target: selected }) : openSheet(type, selected),
              onFiles: (files) => selectFiles(selected, files),
            })
            break
          case 'library-add':
          case 'library-capture':
            title = library(sheet.capture ? 'archive' : 'add')
            body = h(LibraryForm, { key: sheet.capture?.item.id || 'new', t: library, labels, workspace: libraryFilters.workspace,
              capture: sheet.capture, onSaved: savedToLibrary, onCancel: () => dismiss(),
            })
            break
          case 'library-mobile-access':
            title = library('mobileAccess')
            body = h(LibraryMobileAccess, { t: library, labels, locale, copy })
            break
          case 'library-edit':
            title = library('edit')
            body = h(LibraryEdit, { key: sheet.id, id: sheet.id, t: library, labels, onSaved: savedToLibrary,
              onCancel: () => openLibraryVersion(sheet.id, sheet.versionId),
            })
            break
          case 'library-item':
            title = library('title')
            body = h(LibraryDetail, {
              key: sheet.id + ':' + sheet.versionId, id: sheet.id, versionId: sheet.versionId, room, t: library, labels, locale, say,
              edit: (id, versionId) => setSheet({ type: 'library-edit', id, versionId }),
              share: (item, version, pinnedRoom) => startLibraryShare({ pinnedRoom, initial: { item, version } }),
              openSource: openSource && ((source) => openSource(source, dismiss)),
            })
            break
          case 'library-history':
            title = library('library-share')
            body = h(LibraryHistory, { key: sheet.id, id: sheet.id, t: library, labels, locale, openVersion: openLibraryVersion })
            break
          case 'library-share':
            title = library(sheet.initial ? 'shareSession' : 'fromLibrary')
            body = h(LibraryShare, {
              key: sheet.initial?.version.id || sheet.room?.id || 'none', target: sheet.room, currentRoom: room,
              initial: sheet.initial, t: library, labels, locale,
              onRoom: () => { dismiss(); chooseDestination('room'); void state.refresh() },
              onShared: () => {
                dismiss()
                libraryBridge.updated()
                say(t('sentRoom'))
                void state.refresh()
              },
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
        const guarded = ['library-add', 'library-edit', 'library-capture', 'library-share', 'library-mobile-access'].includes(sheet.type)
        return h(Sheet, { key: guarded ? sheet.type : 'sheet', title, name: sheet.type,
          onDismiss: () => dismiss(), closeLabel: t('dismiss'), dismissLabels: guarded ? library : undefined,
        },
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
              navButton('library', library('title'), library('timeline'), 'library'),
            ),
            h('button', { className: 'dn-rail-action', type: 'button', 'aria-haspopup': 'dialog', 'data-action': 'join', onClick: () => openSheet('join') },
              h(Icon, { name: 'join' }), t('join'),
            ),
            h(AppSettingsButton, { t }),
          ),
          isLibrary ? h('main', { className: 'dn-main', 'data-destination-view': destination }, h(LibraryTimeline, {
            filters: libraryFilters, changeFilters: setLibraryFilters, revision, t: library, labels, locale,
            updated: libraryBridge.updated, add: () => openSheet('library-add'),
            openMobileAccess: () => openSheet('library-mobile-access'),
            openEvent: (event) => event.shareId ? setSheet({ type: 'library-history', id: event.shareId })
              : openLibraryVersion(event.itemId, event.versionId),
          })) : h('main', { className: 'dn-main', 'data-destination-view': destination },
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
                  }) : h(ContentEntry, { item, roomId: room?.id, isInbox, locale, t: inbox, labels: t, library, actions }),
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

    function createLibraryBridge() {
      let snapshot = { intent: null, revision: 0, sourceNotice: null }
      const listeners = new Set()
      function publish(patch) {
        snapshot = { ...snapshot, ...patch }
        for (const listener of listeners) listener()
      }
      return {
        subscribe(listener) {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
        getSnapshot: () => snapshot,
        navigate: (intent) => publish({ intent, sourceNotice: null }),
        updated: () => publish({ revision: snapshot.revision + 1 }),
        reportSource: (sourceNotice) => publish({ sourceNotice }),
        take(intent) {
          if (snapshot.intent !== intent) return false
          publish({ intent: null })
          return true
        },
      }
    }

    const CONVERSATION_LIBRARY_CSS = `
      .dn-native-action {
        display: inline-flex; align-items: center; justify-content: center; gap: 4px;
        min-width: 28px; min-height: 28px; padding: 3px 5px; border: 0; border-radius: 6px;
        background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer;
        font: inherit; font-size: 12px; white-space: nowrap;
      }
      .dn-native-action:hover:not(:disabled) { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover); }
      .dn-native-action:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
      .dn-native-action:disabled { cursor: default; opacity: .7; }
      .dn-native-status { color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .dn-native-status[role="alert"] { color: var(--dsw-alias-state-error-primary); }
      .dn-native-announcement {
        position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap;
      }
      .dn-native-collect-help { min-width: 24px; padding-inline: 3px; }
      .dn-native-collect-popover {
        position: fixed; inset: 58px 12px auto auto; margin: 0; max-width: min(360px, calc(100vw - 24px));
        box-sizing: border-box; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px;
        background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary);
        font: inherit; font-size: 13px; overflow-wrap: anywhere;
      }
      .dn-native-collect-error { color: var(--dsw-alias-state-error-primary); }
      .dn-plugin-bubble {
        position: fixed; z-index: 40; width: 36px; height: 36px; border-radius: 50%;
        border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1);
        color: var(--dsw-alias-brand-primary); display: grid; place-items: center; cursor: grab;
        box-shadow: 0 1px 2px rgb(31 43 36 / .06), 0 6px 18px -10px rgb(31 43 36 / .35);
        transition: transform .16s cubic-bezier(.2, .9, .3, 1), box-shadow .16s ease;
      }
      .dn-plugin-bubble:hover { transform: scale(1.06); }
      .dn-plugin-bubble:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
      .dn-plugin-bubble.dragging { user-select: none; }
      .dn-plugin-panel {
        position: fixed; z-index: 41; width: min(364px, calc(100vw - 76px));
        max-height: min(70vh, 560px); display: grid; grid-template-rows: auto auto auto minmax(0, 1fr) auto auto;
        gap: 10px; padding: 14px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 18px;
        background: linear-gradient(180deg, var(--dsw-alias-bg-layer-1), var(--dsw-alias-bg-overlay));
        color: var(--dsw-alias-label-primary);
        box-shadow: 0 2px 6px rgb(31 43 36 / .04), 0 30px 70px -30px rgb(31 43 36 / .4);
        font: inherit; font-size: 13px; transform-origin: 0 26%;
        animation: dnBubbleIn .22s cubic-bezier(.16, 1, .3, 1) both;
      }
      @keyframes dnBubbleIn { from { opacity: 0; transform: translateY(12px) scale(.955); } to { opacity: 1; transform: none; } }
      .dn-plugin-panel-head { display: flex; align-items: center; gap: 8px; padding: 1px 2px; }
      .dn-plugin-panel-head strong { font-size: 13px; }
      .dn-plugin-hint { margin-inline-start: auto; color: var(--dsw-alias-label-secondary); font-size: 10.5px; }
      .dn-plugin-search {
        width: 100%; height: 36px; padding: 0 13px; border: 1px solid var(--dsw-alias-border-l2);
        border-radius: 999px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary);
        font: inherit; outline: none; transition: border-color .16s, box-shadow .16s;
      }
      .dn-plugin-search:focus {
        border-color: var(--dsw-alias-border-selected);
        box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent);
      }
      .dn-plugin-section { font-size: 10.5px; color: var(--dsw-alias-label-secondary); letter-spacing: .05em; padding: 2px 10px; }
      .dn-plugin-panel-list { overflow: auto; overscroll-behavior: contain; display: grid; gap: 2px; scrollbar-width: thin; }
      .dn-plugin-item {
        display: grid; grid-template-columns: 30px minmax(0, 1fr) auto auto; gap: 11px; align-items: center;
        padding: 7px 10px; border-radius: 13px;
        transition: background .16s ease, transform .16s ease, box-shadow .16s ease;
      }
      .dn-plugin-item-row { cursor: pointer; }
      .dn-plugin-item-row:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
      .dn-plugin-item-row:hover {
        background: var(--dsw-alias-interactive-bg-hover); transform: translateY(-1px);
        box-shadow: 0 8px 18px -12px rgb(31 43 36 / .3);
      }
      .dn-plugin-item-row:hover .dn-plugin-icon { transform: scale(1.05) rotate(-2deg); }
      .dn-plugin-icon {
        width: 30px; height: 30px; border-radius: 10px; display: grid; place-items: center;
        background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, var(--dsw-alias-bg-layer-1));
        color: var(--dsw-alias-brand-primary); transition: transform .16s ease;
      }
      .dn-plugin-icon .dn-icon { width: 16px; height: 16px; }
      .dn-plugin-item-copy { display: grid; gap: 0; min-width: 0; }
      .dn-plugin-item-copy strong { font-size: 13px; font-weight: 650; overflow-wrap: anywhere; line-height: 1.35; }
      .dn-plugin-item-copy small { font-size: 11px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; line-height: 1.3; }
      .dn-plugin-recent {
        font-size: 10px; color: var(--dsw-alias-brand-primary);
        background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent);
        padding: 1px 6px; border-radius: 5px; letter-spacing: .02em;
      }
      .dn-plugin-tool {
        width: 26px; height: 26px; display: grid; place-items: center; border: 0; border-radius: 7px;
        background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer;
        transition: background .14s ease, color .14s ease;
      }
      .dn-plugin-tool:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
      .dn-plugin-tool.danger { color: var(--dsw-alias-state-error-primary); }
      .dn-plugin-restart-confirm {
        border: 1px solid var(--dsw-alias-state-error-primary); border-radius: 7px; background: transparent;
        color: var(--dsw-alias-state-error-primary); font: inherit; font-size: 11px; padding: 2px 8px; cursor: pointer;
      }
      .dn-plugin-share {
        width: 26px; height: 26px; display: grid; place-items: center; border: 0; border-radius: 7px;
        background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer;
        opacity: 0; transform: translateX(4px);
        transition: opacity .14s ease, transform .14s ease, background .14s ease;
      }
      .dn-plugin-item:hover .dn-plugin-share { opacity: 1; transform: none; }
      .dn-plugin-share:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-brand-primary); }
      .dn-plugin-share:disabled { cursor: default; opacity: .4; }
      .dn-plugin-item-actions { display: flex; gap: 4px; flex: none; }
      .dn-plugin-group { border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 6px; margin-top: 2px; }
      .dn-plugin-group summary {
        display: flex; align-items: center; gap: 6px; cursor: pointer;
        color: var(--dsw-alias-label-secondary); font-size: 11px; padding: 5px 10px; border-radius: 9px;
      }
      .dn-plugin-group summary:hover { background: var(--dsw-alias-interactive-bg-hover); }
      .dn-plugin-group summary::-webkit-details-marker { display: none; }
      .dn-plugin-row { animation: dnRowIn .26s cubic-bezier(.16, 1, .3, 1) both; animation-delay: calc(var(--i) * 26ms); }
      @keyframes dnRowIn { from { opacity: 0; transform: translateY(9px); } to { opacity: 1; transform: none; } }
      @media (prefers-reduced-motion: reduce) {
        .dn-plugin-panel, .dn-plugin-row { animation: none !important; opacity: 1 !important; transform: none !important; }
      }
      @media (max-width: 760px) { .dn-native-action-label { display: none; } }
    `

    function ConversationLibraryEntry({ sessionId, libraryLocale, libraryBridge, go }) {
      const { t } = useLabels(libraryLocale, LIBRARY_LABELS)
      const { sourceNotice } = useSyncExternalStore(libraryBridge.subscribe, libraryBridge.getSnapshot)
      if (!sessionId) return null
      const label = t('thisSession')
      return h(React.Fragment, null,
        h('style', null, CONVERSATION_LIBRARY_CSS),
        h('button', { type: 'button', className: 'dn-native-action', 'aria-label': label, title: label,
          onClick: () => go({ sessionId }),
        }, h(Icon, { name: 'library', size: 16 }), h('span', { className: 'dn-native-action-label' }, label)),
        sourceNotice === sessionId ? h('span', { className: 'dn-native-status', role: 'status', title: t('sourceUnlocated') }, t('sourceUnlocated')) : null,
      )
    }

    function SharedModelEntry({ sessionId, panelLocale }) {
      const { t } = useLabels(panelLocale, PANEL_LABELS)
      const action = useAction()
      const [paste, setPaste] = useState(false)
      const [link, setLink] = useState('')
      const current = usePoll('/model-chat/selection?' + new URLSearchParams({ sessionId }), 1000)
      const selected = current.data?.selection
      const setSelected = (selection) => current.setData({ ok: true, selection })
      useEffect(() => {
        if (!selected) return
        const timer = setTimeout(() => setSelected(null), Math.max(0, selected.expiresAt - Date.now()))
        return () => clearTimeout(timer)
      }, [selected])

      function explain(error) {
        return t({
          'model-invite-invalid': 'modelInviteInvalid', 'model-invite-ended': 'modelInviteEnded',
          'model-invite-claimed': 'modelInviteClaimed', 'model-session-unsupported': 'modelInviteUnsupported',
        }[error?.code] || 'modelInviteUnavailable')
      }

      function claim(readLink) {
        return action.run(async () => {
          let url
          try { url = (await readLink()).trim() } catch { setPaste(true); return }
          if (!url.startsWith('https://')) { setPaste(true); return }
          try {
            const result = await post('/model-chat/claim', { sessionId, url })
            setSelected(result)
            setLink('')
            setPaste(false)
          } catch (error) {
            if (error.code === 'model-invite-invalid') setPaste(true)
            throw error
          }
        }, explain)
      }

      return h(React.Fragment, null,
        h('button', {
          type: 'button', className: 'dn-native-action', title: t('modelInviteUseHint'), disabled: action.busy,
          onClick: () => void claim(() => navigator.clipboard.readText()),
        }, t('modelInviteUse')),
        paste ? h('form', { className: 'dn-native-collect-popover dn-form', onSubmit: (event) => { event.preventDefault(); void claim(() => link) } },
          h('small', null, t('modelInviteUseHint')),
          h('input', {
            className: 'dn-input', type: 'url', required: true, value: link, placeholder: t('modelInvitePaste'), 'aria-label': t('modelInvitePaste'),
            title: t('modelInviteUseHint'), onChange: (event) => setLink(event.target.value), autoComplete: 'off',
          }),
          h('button', { type: 'submit', className: 'dn-native-action', disabled: action.busy }, t('modelInviteUse')),
        ) : null,
        selected ? h(React.Fragment, null,
          h('span', { className: 'dn-native-status', role: 'status' }, t('modelInviteSelected') + ' ' + selected.model),
          h('button', { type: 'button', className: 'dn-native-action', disabled: action.busy, onClick: () => void action.run(async () => {
            await post('/model-chat/restore', { sessionId })
            setSelected(null)
          }, explain) }, t('modelInviteRestore')),
        ) : null,
        action.error ? h('span', { className: 'dn-native-status', role: 'alert' }, action.error) : null,
      )
    }

    const PLUGIN_BUBBLE_KEY = 'dsh-nearby.plugin-bubble'
    const PLUGIN_BUBBLE_POS_KEY = 'dsh-nearby.bubble-pos'
    const PLUGIN_BUBBLE_DRAG_KEY = 'dsh-nearby.bubble-drag'

    function pluginBubbleHidden() {
      try { return globalThis.localStorage?.getItem(PLUGIN_BUBBLE_KEY) === 'off' } catch { return false }
    }

    function setPluginBubbleVisible(visible) {
      try { globalThis.localStorage?.setItem(PLUGIN_BUBBLE_KEY, visible ? 'on' : 'off') } catch { /* 内存态即可 */ }
      window.dispatchEvent(new CustomEvent('dsh-nearby-bubble'))
    }

    const PLUGIN_USAGE_KEY = 'dsh-nearby.plugin-usage'
    const PLUGIN_USAGE_FRESH = 24 * 60 * 60 * 1000

    function pluginUsage() {
      try {
        return JSON.parse(globalThis.localStorage?.getItem(PLUGIN_USAGE_KEY) || '{}') || {}
      } catch {
        return {}
      }
    }

    function recordPluginUse(name) {
      try {
        const usage = pluginUsage()
        usage[name] = { count: (usage[name]?.count || 0) + 1, last: Date.now() }
        globalThis.localStorage?.setItem(PLUGIN_USAGE_KEY, JSON.stringify(usage))
      } catch {
        /* 内存态即可 */
      }
    }

    function pluginGlyph(entry) {
      const text = ((entry?.title || '') + ' ' + (entry?.name || '')).toLowerCase()
      const rules = [
        [/洞察台|insight.?deck/, 'grid'],
        [/上下文|context/, 'card'],
        [/market|市场/, 'plugin'],
        [/im|助理|assistant/, 'message'],
        [/task|任务/, 'clock'],
        [/review|评审/, 'code'],
        [/search|搜索/, 'search'],
        [/ops|运维/, 'chart'],
        [/nearby|邻座/, 'invite'],
        [/compass|罗盘/, 'compass'],
        [/soul|百师|书/, 'library'],
        [/odoo|数据/, 'db'],
      ]
      return rules.find(([pattern]) => pattern.test(text))?.[1] || 'plugin'
    }

    function pluginBubbleDraggable() {
      try { return globalThis.localStorage?.getItem(PLUGIN_BUBBLE_DRAG_KEY) !== 'off' } catch { return true }
    }

    function setPluginBubbleDraggable(enabled) {
      try { globalThis.localStorage?.setItem(PLUGIN_BUBBLE_DRAG_KEY, enabled ? 'on' : 'off') } catch { /* 内存态即可 */ }
      window.dispatchEvent(new CustomEvent('dsh-nearby-bubble'))
    }

    function findSidebarPlugin(label) {
      const wanted = String(label || '').replace(/\s+/g, ' ').trim()
      if (!wanted) return null
      const scopes = [document.querySelector('aside'), document.querySelector('nav')].filter(Boolean)
      const roots = scopes.length ? scopes : [document]
      const matches = []
      for (const root of roots) {
        for (const node of root.querySelectorAll('*')) {
          const text = (node.textContent || '').replace(/\s+/g, ' ').trim()
          if (text !== wanted && !text.startsWith(wanted + ' ') && !text.endsWith(' ' + wanted)) continue
          let el = node
          while (el && el !== root) {
            const role = el.getAttribute?.('role')
            if (el.tagName === 'BUTTON' || el.tagName === 'A' || role === 'button' || role === 'menuitem') {
              const rect = el.getBoundingClientRect()
              if (rect.width > 0 && rect.height > 0) matches.push(el)
              break
            }
            el = el.parentElement
          }
        }
      }
      if (!matches.length) return null
      return matches[0]
    }

    async function openSidebarPlugin(label) {
      const direct = findSidebarPlugin(label)
      if (direct) {
        direct.click()
        return true
      }
      const more = findSidebarPlugin('插件') || findSidebarPlugin('更多')
      if (more) {
        more.click()
        await new Promise((resolve) => setTimeout(resolve, 160))
        const opened = findSidebarPlugin(label)
        if (opened) {
          opened.click()
          return true
        }
      }
      return false
    }

    function PluginBubblePanel({ t, go, openPanel, onClose, anchorLeft, anchorTop }) {
      const source = useOnce('/plugins?' + new URLSearchParams({ language: 'zh' }), 'open')
      const action = useAction()
      const [filter, setFilter] = useState('')
      const [note, setNote] = useState('')
      const [showBackground, setShowBackground] = useState(false)
      const [restartArmed, setRestartArmed] = useState(false)
      const rows = source.data?.installed || source.data?.entries || []
      const entries = rows.filter((entry) => {
        const needle = filter.trim().toLowerCase()
        if (!needle) return true
        return (entry.title || '').toLowerCase().includes(needle) || entry.name.toLowerCase().includes(needle)
      })
      const usage = pluginUsage()
      const byUsage = (left, right) => {
        const a = usage[left.name] || {}
        const b = usage[right.name] || {}
        return (b.count || 0) - (a.count || 0) || (b.last || 0) - (a.last || 0) || (left.title || left.name).localeCompare(right.title || right.name)
      }
      const usable = entries.filter((entry) => entry.ui === true).sort(byUsage)
      const background = entries.filter((entry) => entry.ui !== true).sort(byUsage)
      async function reloadPlugins() {
        await action.run(async () => {
          const requestId = crypto.randomUUID()
          const res = await fetch('/dsh-unlag/reload?requestId=' + encodeURIComponent(requestId), {
            method: 'POST', credentials: 'same-origin',
            headers: { 'content-type': 'application/json', 'x-dsh-unlag': '1' },
            body: '{}',
          })
          const data = await res.json().catch(() => null)
          if (!res.ok || !data) throw new Error(t('bubbleReloadUnavailable'))
          if (data.restart === true || data.status === 'restart') setNote(t('bubbleReloadPending'))
          else setNote(t('bubbleReloaded'))
        }, (caught) => caught.message)
      }

      async function restartApp() {
        await action.run(async () => {
          await post('/restart-app', {})
          setRestartArmed(false)
        }, (caught) => caught.message)
      }

      async function openPlugin(entry) {
        recordPluginUse(entry.name)
        const label = entry.title || entry.name
        if (await openSidebarPlugin(label)) {
          onClose()
          return
        }
        const stripped = entry.name.replace(/^@[^/]+\//, '').replace(/^dsh-/, '')
        for (const id of [entry.name, stripped, label]) {
          openPanel?.(id)
        }
        onClose()
      }

      async function share(entry) {
        await action.run(async () => {
          const result = await post('/export-plugins', { names: [entry.name] })
          if (typeof result.code !== 'string' || !result.code) throw new Error('bad-response')
          try {
            await navigator.clipboard.writeText(result.code)
            setNote(t('pluginBubbleCopied').replace('{name}', entry.title || entry.name))
          } catch {
            setNote(t('pluginBubbleCopyFailed'))
          }
        })
        source.retry?.()
      }
      async function toggle(entry, enabled) {
        await action.run(async () => {
          await post('/plugins/enabled', { name: entry.name, enabled })
          source.retry?.()
        }, () => t('pluginBubbleToggleFailed'))
      }
      function itemCopy(entry) {
        return h('div', { className: 'dn-plugin-item-copy' },
          h('strong', null, entry.title || entry.name),
          h('small', null, [entry.name + (entry.version ? ' · ' + entry.version : ''), entry.enabled === false ? t('pluginBubbleOff') : ''].filter(Boolean).join(' ')),
        )
      }
      return h('div', { className: 'dn-plugin-panel', role: 'dialog', 'aria-label': t('pluginBubbleTitle'),
        style: { left: anchorLeft + 'px', top: anchorTop + 'px' },
      },
        h('div', { className: 'dn-plugin-panel-head' },
          h('strong', null, t('pluginBubbleTitle')),
          h('span', { className: 'dn-plugin-hint' }, t('pluginBubbleSorted')),
          restartArmed ? h('button', { type: 'button', className: 'dn-plugin-restart-confirm', disabled: action.busy,
            onClick: () => void restartApp() }, t('bubbleRestartConfirm')) : null,
          h('button', { type: 'button', className: 'dn-plugin-tool', disabled: action.busy,
            'aria-label': t('bubbleReload'), title: t('bubbleReload'), onClick: () => void reloadPlugins() },
            h(Icon, { name: 'refresh', size: 15 })),
          h('button', { type: 'button', className: 'dn-plugin-tool' + (restartArmed ? ' danger' : ''), disabled: action.busy,
            'aria-label': t('bubbleRestart'), title: t('bubbleRestart') + '：' + t('bubbleRestartHint'),
            onClick: () => {
              if (restartArmed) void restartApp()
              else {
                setRestartArmed(true)
                setTimeout(() => setRestartArmed(false), 4000)
              }
            } }, h(Icon, { name: 'power', size: 15 })),
          h('button', { type: 'button', className: 'dn-btn naked icon', 'aria-label': t('dismiss'), onClick: onClose }, h(Icon, { name: 'close' })),
        ),
        note ? h(Notice, null, note) : null,
        action.error ? h(Notice, { error: true }, action.error) : null,
        h('input', { className: 'dn-plugin-search', type: 'search', value: filter, placeholder: t('search'),
          onChange: (event) => setFilter(event.target.value) }),
        h('div', { className: 'dn-plugin-panel-list' },
          source.error ? h(Notice, { error: true }, t('listError')) : null,
          source.data && !entries.length ? h('small', null, t(source.data.available === false ? 'noPluginManager' : 'noPortablePlugins')) : null,
          usable.length ? h('div', { className: 'dn-plugin-section' }, t('pluginBubbleUsable')) : null,
          usable.map((entry, index) => h('div', {
            key: entry.name, className: 'dn-plugin-item dn-plugin-item-row', role: 'button', tabIndex: 0,
            style: { '--i': String(index) },
            'aria-label': t('pluginBubbleOpen') + ' ' + (entry.title || entry.name),
            onClick: () => void openPlugin(entry),
            onKeyDown: (event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return
              event.preventDefault()
              void openPlugin(entry)
            },
          },
            h('span', { className: 'dn-plugin-icon' }, h(Icon, { name: pluginGlyph(entry), size: 16 })),
            itemCopy(entry),
            (usage[entry.name]?.last || 0) > Date.now() - PLUGIN_USAGE_FRESH ? h('span', { className: 'dn-plugin-recent' }, t('pluginBubbleRecent')) : null,
            h('span', { className: 'dn-plugin-item-actions' },
              entry.portable ? h('button', {
                type: 'button', className: 'dn-plugin-share', disabled: action.busy,
                'aria-label': t('pluginBubbleShare'), title: t('pluginBubbleShare'),
                onClick: (event) => { event.stopPropagation(); void share(entry) },
              }, h(Icon, { name: 'send', size: 15 })) : null,
            ),
          )),
          background.length ? h('details', { className: 'dn-plugin-group' },
            h('summary', null, `${t('pluginBubbleBackground')}（${background.length}）`),
            background.map((entry) => h('div', { key: entry.name, className: 'dn-plugin-item' },
              itemCopy(entry),
              h('label', { className: 'dn-check' }, h('input', {
                type: 'checkbox', role: 'switch', checked: entry.enabled !== false,
                disabled: action.busy,
                onChange: (event) => void toggle(entry, event.target.checked),
              })),
            )),
          ) : null,
        ),
        h('div', { className: 'dn-form-actions' },
          h(Button, { variant: 'small', onClick: () => { onClose(); go?.() } }, t('pluginBubbleOpenPanel')),
          h('label', { className: 'dn-check' }, h('input', {
            type: 'checkbox', role: 'switch', checked: true,
            onChange: (event) => { if (!event.target.checked) { setPluginBubbleVisible(false); onClose() } },
          }), t('pluginBubbleShow')),
        ),
      )
    }

    function PluginBubble({ panelLocale, go, openPanel }) {
      const { t } = useLabels(panelLocale, PANEL_LABELS)
      const [open, setOpen] = useState(false)
      const [hidden, setHidden] = useState(pluginBubbleHidden)
      const [draggable, setDraggable] = useState(pluginBubbleDraggable)
      const [dragging, setDragging] = useState(false)
      const moved = useRef(false)
      const [pos, setPos] = useState(() => {
        try {
          const saved = JSON.parse(globalThis.localStorage?.getItem(PLUGIN_BUBBLE_POS_KEY) || 'null')
          if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) return saved
        } catch {
          /* 用默认位置 */
        }
        return { x: 288, y: Math.max(24, Math.round(window.innerHeight * 0.42)) }
      })
      useEffect(() => {
        const refresh = () => {
          setHidden(pluginBubbleHidden())
          setDraggable(pluginBubbleDraggable())
        }
        window.addEventListener('dsh-nearby-bubble', refresh)
        return () => window.removeEventListener('dsh-nearby-bubble', refresh)
      }, [])
      if (hidden) return null
      function startDrag(event) {
        if (!draggable) return
        const startX = event.clientX
        const startY = event.clientY
        const from = pos
        moved.current = false
        setDragging(true)
        const clamp = (value, base, delta, limit) => Math.max(6, Math.min(limit - 42, base + delta))
        const move = (e) => {
          if (Math.abs(e.clientX - startX) > 4 || Math.abs(e.clientY - startY) > 4) moved.current = true
          setPos({
            x: clamp(e.clientX, from.x, e.clientX - startX, window.innerWidth),
            y: clamp(e.clientY, from.y, e.clientY - startY, window.innerHeight),
          })
        }
        const up = (e) => {
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', up)
          setDragging(false)
          try {
            globalThis.localStorage?.setItem(PLUGIN_BUBBLE_POS_KEY, JSON.stringify({
              x: clamp(e.clientX, from.x, e.clientX - startX, window.innerWidth),
              y: clamp(e.clientY, from.y, e.clientY - startY, window.innerHeight),
            }))
          } catch {
            /* 不保存位置 */
          }
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
      }
      const panelLeft = pos.x + 44 + 340 > window.innerWidth ? Math.max(8, pos.x - 356) : pos.x + 44
      const panelTop = Math.max(8, Math.min(pos.y - 24, window.innerHeight - 380))
      return h(React.Fragment, null,
        h('style', null, CONVERSATION_LIBRARY_CSS),
        h('button', { type: 'button', className: 'dn-plugin-bubble' + (dragging ? ' dragging' : ''),
          style: { left: pos.x + 'px', top: pos.y + 'px', cursor: draggable ? (dragging ? 'grabbing' : 'grab') : 'pointer' },
          'aria-label': t('pluginBubbleTitle'), title: t('pluginBubbleTitle'), 'aria-expanded': open, 'aria-haspopup': 'dialog',
          onPointerDown: startDrag,
          onClick: () => {
            if (moved.current) { moved.current = false; return }
            setOpen((current) => !current)
          },
        }, h(Icon, { name: 'plugin', size: 16 })),
        open ? h(PluginBubblePanel, { t, go, openPanel, onClose: () => setOpen(false), anchorLeft: panelLeft, anchorTop: panelTop }) : null,
      )
    }

    function AppSettingsButton({ t }) {
      const id = useId()
      const [open, setOpen] = useState(false)
      const [show, setShow] = useState(() => !pluginBubbleHidden())
      const [draggable, setDraggable] = useState(pluginBubbleDraggable)
      const dialog = useRef(null)
      useEffect(() => {
        const node = dialog.current
        if (!node) return
        if (open && !node.open) node.showModal()
        if (!open && node.open) node.close()
      }, [open])
      function change(visible) {
        setShow(visible)
        setPluginBubbleVisible(visible)
      }
      function changeDrag(enabled) {
        setDraggable(enabled)
        setPluginBubbleDraggable(enabled)
      }
      return h(React.Fragment, null,
        h('style', null, CSS),
        h('button', { className: 'dn-rail-action', type: 'button', 'data-action': 'app-settings', 'aria-haspopup': 'dialog',
          onClick: () => setOpen(true) }, h(Icon, { name: 'more' }), t('appSettings')),
        h('dialog', { ref: dialog, className: 'dn-dialog', 'aria-labelledby': id,
          onCancel: (event) => { event.preventDefault(); setOpen(false) },
        },
          h('div', { className: 'dn-dialog-head' }, h('h2', { id }, t('appSettings')),
            h('button', { type: 'button', className: 'dn-btn naked icon', 'aria-label': t('dismiss'), onClick: () => setOpen(false) },
              h(Icon, { name: 'close' }))),
          h('div', { className: 'dn-dialog-body' },
            h('label', { className: 'dn-check' }, h('input', {
              type: 'checkbox', role: 'switch', checked: show, onChange: (event) => change(event.target.checked),
            }), t('pluginBubbleShow')),
            h('label', { className: 'dn-check' }, h('input', {
              type: 'checkbox', role: 'switch', checked: draggable, onChange: (event) => changeDrag(event.target.checked),
            }), t('pluginBubbleDraggable')),
            h('small', null, t('appSettingsHint')),
          ),
        ),
      )
    }

    function ConversationShareEntry({ sessionId, libraryLocale, panelLocale, inboxLocale, updated }) {
      const { locale, t } = useLabels(libraryLocale, LIBRARY_LABELS)
      const { t: panel } = useLabels(panelLocale, PANEL_LABELS)
      const { t: inbox } = useLabels(inboxLocale, INBOX_LABELS)
      const labels = (id, fallback = id) => panel(id, inbox(id, fallback))
      const [open, setOpen] = useState(false)
      const [sentTo, setSentTo] = useState(null)
      const feedback = useRef(null)
      const label = t('shareSession')
      const sentMessage = sentTo ? t('sentToRoom').replace('{room}', roomLabel(sentTo)) : ''
      useEffect(() => {
        if (sentTo && feedback.current && !feedback.current.matches(':popover-open')) feedback.current.showPopover()
      }, [sentTo])
      return h(React.Fragment, null,
        h('style', null, CONVERSATION_LIBRARY_CSS),
        h('button', { type: 'button', className: 'dn-native-action', 'aria-label': label, title: label,
          'aria-haspopup': 'dialog', 'aria-expanded': open, 'data-action': 'share-session', onClick: () => { setSentTo(null); setOpen(true) },
        }, h(Icon, { name: 'send', size: 16 }), h('span', { className: 'dn-native-action-label' }, label)),
        open ? h(React.Fragment, null,
          h('style', null, CSS),
          h(Sheet, { title: label, name: 'session-share', closeLabel: labels('dismiss'), dismissLabels: t,
            focusTitle: true, onDismiss: () => setOpen(false),
          },
            h(LibraryShare, { sessionId, t, labels, locale, onShared: (room, includesArtifacts) => {
              if (includesArtifacts) updated()
              setSentTo(room)
              setOpen(false)
            } }),
          ),
        ) : null,
        h('span', { className: 'dn-native-announcement', role: 'status' }, sentMessage),
        sentTo ? h('div', { ref: feedback, popover: 'auto', className: 'dn-native-collect-popover', 'aria-hidden': true }, sentMessage) : null,
      )
    }

    function ConversationCollectEntry({ sessionId, libraryLocale, inboxLocale, updated }) {
      const { t } = useLabels(libraryLocale, LIBRARY_LABELS)
      const { t: labels } = useLabels(inboxLocale, INBOX_LABELS)
      return h(LibraryCollect, { key: sessionId, sessionId, t, labels, updated, native: true })
    }

    function ConversationArchiveButton({ capture, disabled, libraryLocale, inboxLocale, updated, coordinates }) {
      const { t } = useLabels(libraryLocale, LIBRARY_LABELS)
      const { t: labels } = useLabels(inboxLocale, INBOX_LABELS)
      const action = useAction()
      const [saved, setSaved] = useState(false)
      const label = t(action.busy ? 'saving' : saved ? 'saved' : 'saveDeliverable')
      return h(React.Fragment, null,
        h('button', { type: 'button', className: 'dn-native-action', title: label, 'aria-label': label,
          disabled: disabled || action.busy || saved,
          'data-nearby-presented-seq': coordinates?.seq, 'data-nearby-presented-index': coordinates?.fileIndex,
          onClick: (event) => {
            event.stopPropagation()
            void action.run(async () => {
              await capture()
              setSaved(true)
              updated()
            }, (error) => libraryError(error, t, labels, 'saveError'))
          },
        }, h(Icon, { name: saved ? 'check' : 'library', size: 16 })),
        saved ? h('span', { className: 'dn-native-status', role: 'status' }, t('saved')) : null,
        action.error ? h('span', { className: 'dn-native-status', role: 'alert' }, action.error) : null,
      )
    }

    function deliverableCoordinates(actionUrl, sessionId) {
      if (!actionUrl || !sessionId) return null
      try {
        const url = new URL(actionUrl, document.baseURI)
        if (url.origin !== window.location.origin || !url.pathname.endsWith('/api/present.open') || url.searchParams.get('sessionId') !== sessionId) return null
        const seq = url.searchParams.get('seq')
        const index = url.searchParams.get('index')
        if (!/^\d+$/.test(seq || '') || !/^\d+$/.test(index || '')) return null
        const fileIndex = Number(index)
        return Number.isSafeInteger(Number(seq)) && Number.isSafeInteger(fileIndex) ? { sessionId, seq: Number(seq), fileIndex } : null
      } catch {
        return null
      }
    }

    function createSourceNavigation(ctx, reportSource) {
      let request = 0
      ctx.effect(() => () => { request++ })
      return async (source, close) => {
        const navigation = ctx.get?.('uiWorkspace')
        if (!navigation?.openSession) throw new Error('conversation-unavailable')
        const current = ++request
        const id = source.sessionId
        const seq = Number.isSafeInteger(source.seq) ? source.seq : null
        reportSource(null)
        navigation.openSession(id)
        close()
        if (seq === null && !source.messageId) return
        const main = () => document.querySelector('[data-slot="main.conversation"]')
        const root = () => main()?.querySelector(`[data-conversation-session="${window.CSS.escape(id)}"]`)
        const stillCurrent = () => current === request
        const wait = async (resolve) => {
          for (let attempt = 0; attempt < 35 && stillCurrent(); attempt++) {
            const result = resolve()
            if (result) return result
            await new Promise((settle) => setTimeout(settle, 80))
          }
        }
        const content = await wait(() => {
          const candidate = root()
          return candidate?.getClientRects().length ? candidate : null
        })
        if (!content || !stillCurrent()) return
        const chatLabel = ctx.slots.entries?.('conversation.view')?.find((entry) => entry.options.id === 'chat')?.options.label
        const label = typeof chatLabel === 'function' ? chatLabel() : chatLabel
        if (label && !content.querySelector('[data-chat-flow]')) {
          const tabs = main()?.querySelectorAll('[data-conversation-tabs] [role="tab"]') || []
          const chat = [...tabs].find((tab) => tab.textContent.trim() === label)
          if (chat?.getAttribute('aria-selected') === 'false') chat.click()
        }
        const session = ctx.get?.('sessions')?.binding(id)?.session
        if (seq !== null) await session?.loadThrough(seq)
        const binding = ctx.get?.('uiConversation')?.binding(id)
        const expanded = new WeakSet()
        let fallback
        const exact = await wait(() => {
          if (root() !== content || !content.getClientRects().length) return null
          const flow = content.querySelector('[data-slot="conversation.view"] [data-chat-flow]')
          if (!flow) return null
          const snapshot = binding?.target('chat').getSnapshot()
          if (source.messageId) {
            for (const node of snapshot?.nodes?.values() || []) {
              const data = node.kind === 'assistant-step' ? node.data.finalNode
                : node.kind === 'user' || node.kind === 'steering' ? node.data : null
              if (data?.messageId === source.messageId && (seq === null || data.seq === seq)) {
                return flow.querySelector(`[data-chat-node-key="${window.CSS.escape(node.key)}"]`)
              }
            }
          } else if (seq !== null) {
            const indexed = Number.isSafeInteger(source.fileIndex)
            const fileMarkers = [...flow.querySelectorAll(`[data-nearby-presented-seq="${seq}"]`)]
            const file = indexed ? fileMarkers.find((entry) => Number(entry.dataset.nearbyPresentedIndex) === source.fileIndex) : null
            if (file) return file.closest('[data-presented-file]')
            for (const [number, turn] of snapshot?.timeline?.turns || []) {
              const files = turn.data.get('deliverables')?.presented.filter((entry) => entry.seq === seq) || []
              if (!files.length) continue
              if (!indexed && files.length === 1 && fileMarkers.length === 1) return fileMarkers[0].closest('[data-presented-file]')
              fallback = flow.querySelector(`[data-chat-turn="${window.CSS.escape(String(number))}"]`)
              const toggle = fallback?.querySelector('[data-presented-files-row] + button[aria-expanded="false"]')
              if (toggle && !expanded.has(toggle)) {
                expanded.add(toggle)
                toggle.click()
              }
              break
            }
          }
          return null
        })
        if (!stillCurrent() || root() !== content || !content.getClientRects().length) return
        const row = exact || fallback
        if (!exact) reportSource(id)
        if (!row) return
        const hidden = []
        for (let ancestor = row; ancestor && ancestor !== content; ancestor = ancestor.parentElement) {
          if (ancestor.getAttribute('hidden') === 'until-found') hidden.unshift(ancestor)
        }
        if (hidden.length || !row.getClientRects().length) {
          content.querySelector('[data-conversation-scroll]')?.dispatchEvent(new Event('beforematch'))
          for (const ancestor of hidden) ancestor.dispatchEvent(new Event('beforematch'))
        }
        requestAnimationFrame(() => {
          if (!stillCurrent() || !row.isConnected || root() !== content) return
          if (row.getClientRects().length) row.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
          else reportSource(id)
        })
      }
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
            ...Object.entries(LIBRARY_LABELS).map(([id, labels]) => locale.register(LIBRARY_LOCALE, id, labels)),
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
        const libraryLocale = localeProps(LIBRARY_LOCALE)
        const libraryBridge = createLibraryBridge()
        const openSource = createSourceNavigation(ctx, libraryBridge.reportSource)
        const Panel = () => h(NearbyPanel, { panelLocale, inboxLocale, installLocale, libraryLocale, libraryBridge, openSource })
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            { name: 'sidebar.panellist', id: PANEL_ID, order: 40, label: () => PANEL_LABELS[panelLocale.getLocale().startsWith('zh') ? 'zh' : 'en'].title },
            PanelIcon,
          ),
        )
        ctx.slots.inject('main', () =>
          ctx.slots.register({ name: 'main', key: PANEL_ID }, Panel),
        )
        function go(intent) {
          const layout = ctx.get?.('layout')
          if (!layout) return
          libraryBridge.navigate(intent)
          layout.selectPanel(PANEL_ID)
        }
        const headerActions = 'conversation.session.header.actions'
        ctx.slots.inject(headerActions, function* () {
          yield ctx.slots.register({ name: headerActions, id: 'dsh-nearby-library', order: -8 },
            ({ sessionId }) => h(ConversationLibraryEntry, { sessionId, go, libraryLocale, libraryBridge }))
          yield ctx.slots.register({ name: headerActions, id: 'dsh-nearby-collect', order: -6 },
            ({ sessionId }) => sessionId ? h(ConversationCollectEntry, { sessionId, libraryLocale, inboxLocale,
              updated: libraryBridge.updated,
            }) : null)
        })
        const headerUtilities = 'conversation.session.header.utilities'
        ctx.slots.inject(headerUtilities, function* () {
          yield ctx.slots.register({ name: headerUtilities, id: 'dsh-nearby-use-model', order: 7 },
            ({ sessionId }) => sessionId ? h(SharedModelEntry, { key: sessionId, sessionId, panelLocale }) : null)
          yield ctx.slots.register({ name: headerUtilities, id: 'dsh-nearby-share', order: 8 },
            ({ sessionId }) => sessionId ? h(ConversationShareEntry, { key: sessionId, sessionId, libraryLocale, panelLocale, inboxLocale,
              updated: libraryBridge.updated,
            }) : null)
          yield ctx.slots.register({ name: headerUtilities, id: 'dsh-nearby-bubble', order: 9 },
            ({ sessionId }) => sessionId ? h(PluginBubble, { key: 'dsh-nearby-bubble', panelLocale, go,
              openPanel: (name) => { const layout = ctx.get?.('layout'); layout?.selectPanel?.(name) } }) : null)
        })
        const fileActions = 'deliverables.file.actions'
        ctx.slots.inject(fileActions, () => ctx.slots.register({ name: fileActions, id: 'dsh-nearby-save-file', order: 60 },
          ({ actionUrl, sessionId, available, pending }) => {
            const coordinates = deliverableCoordinates(actionUrl, sessionId)
            if (!coordinates) return null
            if (!available) return h('span', { hidden: true, 'data-nearby-presented-seq': coordinates.seq,
              'data-nearby-presented-index': coordinates.fileIndex,
            })
            return h(ConversationArchiveButton, {
              key: coordinates.sessionId + ':' + coordinates.seq + ':' + coordinates.fileIndex,
              coordinates, disabled: pending, libraryLocale, inboxLocale, updated: libraryBridge.updated,
              capture: () => post(libraryPath('/deliverable'), coordinates),
            })
          }))
      },
    }
  },
})
