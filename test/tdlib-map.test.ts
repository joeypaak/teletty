import { expect, test } from "bun:test"
import type * as Td from "tdlib-types"
import { mapBotCommands, mapChat, mapContent, mapStickerSet, mapStickerSetInfo, mapFallbackProfilePhoto, mapFile, mapMessage, mapProfilePhoto, patchReactions, pickPhotoSizes, translateUpdate } from "../src/telegram/tdlib/map"

test("auth states", () => {
  expect(translateUpdate({ _: "updateAuthorizationState", authorization_state: { _: "authorizationStateWaitOtherDeviceConfirmation", link: "tg://login?token=x" } })).toEqual([
    { type: "auth", state: { kind: "waitQr", link: "tg://login?token=x" } },
  ])
  expect(translateUpdate({ _: "updateAuthorizationState", authorization_state: { _: "authorizationStateReady" } })).toEqual([{ type: "auth", state: { kind: "ready" } }])
})

test("chat positions and folders", () => {
  expect(
    translateUpdate({ _: "updateChatPosition", chat_id: 7, position: { _: "chatPosition", list: { _: "chatListFolder", chat_folder_id: 3 }, order: "123", is_pinned: true } }),
  ).toEqual([{ type: "chatPosition", chatId: 7, position: { list: { kind: "folder", id: 3 }, order: "123", isPinned: true } }])
})

test("text entities keep UTF-16 offsets and map types", () => {
  const content = mapContent({
    _: "messageText",
    text: {
      _: "formattedText",
      text: "hi **there** 👋",
      entities: [
        { _: "textEntity", offset: 0, length: 2, type: { _: "textEntityTypeBold" } },
        { _: "textEntity", offset: 3, length: 9, type: { _: "textEntityTypeTextUrl", url: "https://x.y" } },
        { _: "textEntity", offset: 13, length: 2, type: { _: "textEntityTypeCustomEmoji", custom_emoji_id: "1" } },
      ],
    },
  } as Td.messageText)
  expect(content).toEqual({
    kind: "text",
    text: {
      text: "hi **there** 👋",
      entities: [
        { offset: 0, length: 2, type: { kind: "bold" } },
        { offset: 3, length: 9, type: { kind: "textUrl", url: "https://x.y" } },
        { offset: 13, length: 2, type: { kind: "other", name: "CustomEmoji" } },
      ],
    },
  })
})

test("unsupported content gets a label and keeps the caption", () => {
  const content = mapContent({ _: "messagePoll", caption: { _: "formattedText", text: "sunset", entities: [] } } as unknown as Td.MessageContent)
  expect(content).toEqual({ kind: "unsupported", label: "Poll", caption: { text: "sunset", entities: [] } })
  expect(mapContent({ _: "messageGiftedStars" } as unknown as Td.MessageContent)).toEqual({ kind: "unsupported", label: "Gifted Stars" })
})

test("non-permanent deletions are ignored; unknown updates produce nothing", () => {
  expect(translateUpdate({ _: "updateDeleteMessages", chat_id: 1, message_ids: [1], is_permanent: false, from_cache: true })).toEqual([])
  expect(translateUpdate({ _: "updateOption", name: "version", value: { _: "optionValueString", value: "1" } })).toEqual([])
})
test("chat photos and file updates", () => {
  const file = (id: number, done: boolean) => ({
    _: "file",
    id,
    local: { _: "localFile", path: done ? "/tmp/a.jpg" : "", is_downloading_completed: done },
  })
  const photo = { _: "chatPhotoInfo", small: file(7, true), big: file(8, false), minithumbnail: { _: "minithumbnail", width: 4, height: 4, data: "abc" } }
  expect(translateUpdate({ _: "updateChatPhoto", chat_id: 1, photo } as unknown as Td.Update)).toEqual([
    { type: "chatPatch", chatId: 1, patch: { photo: { fileId: 7, minithumbnail: "abc" } } },
    { type: "file", file: { id: 7, path: "/tmp/a.jpg", done: true } },
  ])
  expect(translateUpdate({ _: "updateFile", file: file(9, false) } as unknown as Td.Update)).toEqual([{ type: "file", file: { id: 9, done: false } }])
})

test("unread chat counts and where the login code went", () => {
  expect(translateUpdate({ _: "updateUnreadChatCount", chat_list: { _: "chatListFolder", chat_folder_id: 2 }, total_count: 9, unread_count: 3, unread_unmuted_count: 1, marked_as_unread_count: 0, marked_as_unread_unmuted_count: 0 } as unknown as Td.Update)).toEqual([
    { type: "unreadChats", list: { kind: "folder", id: 2 }, count: 3 },
  ])
  const waitCode = (type: string) =>
    translateUpdate({ _: "updateAuthorizationState", authorization_state: { _: "authorizationStateWaitCode", code_info: { _: "authenticationCodeInfo", phone_number: "+15550001", type: { _: type, length: 5 }, timeout: 60 } } } as unknown as Td.Update)
  expect(waitCode("authenticationCodeTypeTelegramMessage")).toEqual([{ type: "auth", state: { kind: "waitCode", phone: "+15550001", via: "app" } }])
  expect((waitCode("authenticationCodeTypeSms")[0] as { state: { via: string } }).state.via).toBe("sms")
  expect((waitCode("authenticationCodeTypeFlashCall")[0] as { state: { via: string } }).state.via).toBe("call")
})

test("replies, forwards, edits, failures and drafts", () => {
  const base = { _: "message", id: 9, chat_id: 1, sender_id: { _: "messageSenderUser", user_id: 2 }, date: 100, is_outgoing: false, content: { _: "messageText", text: { _: "formattedText", text: "hi", entities: [] } } }
  const m = mapMessage({
    ...base,
    edit_date: 120,
    reply_to: { _: "messageReplyToMessage", chat_id: 0, message_id: 5 },
    forward_info: { _: "messageForwardInfo", origin: { _: "messageOriginChannel", chat_id: -100, message_id: 1, author_signature: "" }, date: 50 },
  } as unknown as Td.message)
  expect(m).toMatchObject({ editDate: 120, replyTo: { chatId: 1, messageId: 5 }, forwardedFrom: { kind: "chat", chatId: -100 } })
  expect(translateUpdate({ _: "updateMessageSendFailed", old_message_id: 3, message: base, error: { _: "error", code: 400, message: "CHAT_WRITE_FORBIDDEN" } } as unknown as Td.Update)).toEqual([
    { type: "messageFailed", oldId: 3, message: { ...mapMessage(base as unknown as Td.message), failed: "CHAT_WRITE_FORBIDDEN" } },
  ])
  expect(translateUpdate({ _: "updateMessageEdited", chat_id: 1, message_id: 9, edit_date: 130 } as unknown as Td.Update)).toEqual([{ type: "messageEdited", chatId: 1, messageId: 9, editDate: 130 }])
  const draft = { _: "draftMessage", date: 1, reply_to: { _: "inputMessageReplyToMessage", message_id: 4 }, content: { _: "draftMessageContentText", text: { _: "formattedText", text: "wip", entities: [] } } }
  expect(translateUpdate({ _: "updateChatDraftMessage", chat_id: 1, draft_message: draft, positions: [] } as unknown as Td.Update)).toEqual([
    { type: "chatPatch", chatId: 1, patch: { draft: { text: { text: "wip", entities: [] }, replyTo: 4 } } },
  ])
})

test("media: photo sizes, videos, files, songs, voice, stickers and albums", () => {
  const file = (id: number, size = 100, done = false) => ({ _: "file", id, size, expected_size: size, local: { path: done ? `/f/${id}` : "", is_downloading_completed: done, is_downloading_active: false, downloaded_size: done ? size : 0 }, remote: {} })
  const size = (type: string, id: number, w: number, h: number) => ({ _: "photoSize", type, photo: file(id), width: w, height: h, progressive_sizes: [] })
  const sizes = [size("s", 1, 90, 60), size("m", 2, 320, 200), size("x", 3, 800, 500), size("y", 4, 1280, 800)] as unknown as Td.photoSize[]
  expect(pickPhotoSizes(sizes).inline?.photo.id).toBe(3)
  expect(pickPhotoSizes(sizes).full?.photo.id).toBe(4)
  expect(pickPhotoSizes(sizes.slice(0, 2)).inline?.photo.id).toBe(2) // nothing big enough: the largest

  const caption = { _: "formattedText", text: "hi", entities: [] }
  const photo = mapContent({ _: "messagePhoto", photo: { _: "photo", minithumbnail: { data: "AAA" }, sizes }, caption, has_spoiler: true } as unknown as Td.MessageContent)
  expect(photo).toEqual({
    kind: "media",
    media: { kind: "photo", file: { id: 4, size: 100 }, preview: { file: { id: 3, size: 100 }, width: 800, height: 500 }, width: 1280, height: 800, minithumbnail: "AAA", spoiler: true },
    caption: { text: "hi", entities: [] },
  })

  const thumb = (format: string) => ({ _: "thumbnail", format: { _: format }, width: 320, height: 180, file: file(9) })
  const video = mapContent({ _: "messageVideo", video: { _: "video", duration: 12, width: 1280, height: 720, file_name: "a.mp4", mime_type: "video/mp4", thumbnail: thumb("thumbnailFormatJpeg"), video: file(8, 5000) }, caption: { ...caption, text: "" }, has_spoiler: false } as unknown as Td.MessageContent)
  expect(video).toEqual({ kind: "media", media: { kind: "video", file: { id: 8, size: 5000 }, width: 1280, height: 720, preview: { file: { id: 9, size: 100 }, width: 320, height: 180 }, fileName: "a.mp4", mimeType: "video/mp4", duration: 12 } })
  // An MPEG-4 thumbnail can't be drawn, so there's no preview.
  const webm = mapContent({ _: "messageAnimation", animation: { _: "animation", duration: 2, width: 1, height: 1, file_name: "", mime_type: "", thumbnail: thumb("thumbnailFormatMpeg4"), animation: file(8) }, caption, has_spoiler: false } as unknown as Td.MessageContent)
  expect(webm.kind === "media" && webm.media.preview).toBeUndefined()

  expect(mapContent({ _: "messageDocument", document: { _: "document", file_name: "plan.pdf", mime_type: "application/pdf", document: file(5, 2048) }, caption } as unknown as Td.MessageContent)).toMatchObject({
    media: { kind: "document", file: { id: 5, size: 2048 }, fileName: "plan.pdf" },
  })
  expect(mapContent({ _: "messageAudio", audio: { _: "audio", duration: 200, title: "Song", performer: "Band", file_name: "s.mp3", mime_type: "audio/mpeg", external_album_covers: [], audio: file(6) }, caption } as unknown as Td.MessageContent)).toMatchObject({
    media: { kind: "audio", title: "Song", performer: "Band", duration: 200 },
  })
  expect(mapContent({ _: "messageVoiceNote", voice_note: { _: "voiceNote", duration: 3, waveform: "", mime_type: "audio/ogg", voice: file(7) }, caption, is_listened: false } as unknown as Td.MessageContent)).toMatchObject({
    media: { kind: "voice", duration: 3 },
  })
  const webpThumb = { _: "thumbnail", format: { _: "thumbnailFormatWebp" }, width: 128, height: 128, file: file(2) }
  expect(mapContent({ _: "messageSticker", sticker: { _: "sticker", emoji: "🎉", width: 512, height: 512, format: { _: "stickerFormatWebp" }, sticker: file(1) }, is_premium: false } as unknown as Td.MessageContent)).toEqual({
    kind: "sticker",
    emoji: "🎉",
    sticker: { format: "webp", file: { id: 1, size: 100 }, width: 512, height: 512 },
  })
  // Animated stickers keep their still WebP thumbnail to draw.
  expect(mapContent({ _: "messageSticker", sticker: { _: "sticker", emoji: "🎉", width: 512, height: 512, format: { _: "stickerFormatTgs" }, thumbnail: webpThumb, sticker: file(1) }, is_premium: false } as unknown as Td.MessageContent)).toMatchObject({
    sticker: { format: "tgs", thumbnail: { file: { id: 2 }, width: 128, height: 128 } },
  })

  const base = { _: "message", id: 9, chat_id: 1, sender_id: { _: "messageSenderUser", user_id: 2 }, date: 100, is_outgoing: false, content: { _: "messageText", text: caption } }
  expect(mapMessage({ ...base, media_album_id: "777" } as unknown as Td.message).albumId).toBe("777")
  expect(mapMessage({ ...base, media_album_id: "0" } as unknown as Td.message).albumId).toBeUndefined()
})

test("file progress", () => {
  const f = { _: "file", id: 3, size: 0, expected_size: 1000, local: { path: "", is_downloading_completed: false, is_downloading_active: true, downloaded_size: 250 }, remote: {} } as unknown as Td.file
  expect(mapFile(f)).toEqual({ id: 3, done: false, size: 1000, downloaded: 250, downloading: true })
})
test("forum updates, reaction counts and edited bot keyboards", () => {
  const update = (u: unknown) => translateUpdate(u as Td.Update)
  expect(update({ _: "updateSupergroup", supergroup: { id: 8, is_forum: true } })).toEqual([
    { type: "forum", groupId: 8, enabled: true },
  ])
  expect(update({
    _: "updateMessageInteractionInfo", chat_id: 7, message_id: 1,
    interaction_info: { reactions: { reactions: [
      { type: { _: "reactionTypeEmoji", emoji: "🔥" }, total_count: 2, is_chosen: true },
      { type: { _: "reactionTypePaid" }, total_count: 10 },
    ] } },
  })).toEqual([{ type: "reactions", chatId: 7, messageId: 1, reactions: [{ emoji: "🔥", count: 2, chosen: true }] }])
  expect(update({
    _: "updateMessageEdited", chat_id: 7, message_id: 1, edit_date: 10,
    reply_markup: { _: "replyMarkupInlineKeyboard", rows: [[
      { text: "Run", type: { _: "inlineKeyboardButtonTypeCallback", data: "AA==" } },
      { text: "Pay", type: { _: "inlineKeyboardButtonTypeBuy" } },
    ]] },
  })).toEqual([{ type: "messageEdited", chatId: 7, messageId: 1, editDate: 10, buttons: [[
    { text: "Run", kind: "callback", data: "AA==" }, { text: "Pay", kind: "unsupported" },
  ]] }])
})

test("a shuffled quiz keeps its original option indices and explanation", () => {
  const formatted = (text: string) => ({ _: "formattedText", text, entities: [] })
  const content = mapContent({ _: "messagePoll", poll: {
    question: formatted("Two plus two?"), option_order: [1, 0], total_voter_count: 1,
    options: ["Three", "Four"].map((s,i) => ({ text: formatted(s), voter_count: i, is_chosen: !!i })),
    type: { _: "pollTypeQuiz", correct_option_ids: [1], explanation: formatted("2 + 2 = 4") },
  } } as unknown as Td.MessageContent)
  expect(content).toMatchObject({ kind: "poll", poll: {
    quiz: true, order: [1, 0], explanation: "2 + 2 = 4",
    options: [{ text: "Three", correct: false }, { text: "Four", chosen: true, correct: true }],
  } })
})
test("group bot commands include the username and skip ephemeral actions", () => {
  const commands: Td.botCommand[] = [
    { _: "botCommand", command: "start", description: "Get started", is_ephemeral: false },
    { _: "botCommand", command: "private", description: "Private", is_ephemeral: true },
  ]
  expect(mapBotCommands(commands, "examplebot")).toEqual([{ command: "/start@examplebot", description: "Get started" }])
  expect(mapBotCommands(commands)).toEqual([{ command: "/start", description: "Get started" }])
})

test("marked-unread and notification updates patch the chat", () => {
  expect(translateUpdate({ _: "updateChatIsMarkedAsUnread", chat_id: 11, is_marked_as_unread: true })).toEqual([
    { type: "chatPatch", chatId: 11, patch: { markedUnread: true } },
  ])
  expect(
    translateUpdate({
      _: "updateChatNotificationSettings",
      chat_id: 11,
      notification_settings: { mute_for: 2147483647 } as Td.chatNotificationSettings,
    }),
  ).toEqual([{ type: "chatPatch", chatId: 11, patch: { muted: true } }])
})

test("chat permissions and member status map send-message permission", () => {
  expect(
    translateUpdate({
      _: "updateChatPermissions",
      chat_id: 12,
      permissions: { can_send_basic_messages: false } as Td.chatPermissions,
    }),
  ).toEqual([{ type: "chatPatch", chatId: 12, patch: { canSendMessages: false } }])

  expect(
    translateUpdate({
      _: "updateSupergroup",
      supergroup: {
        id: 77,
        is_forum: false,
        is_channel: true,
        is_broadcast_group: false,
        status: { _: "chatMemberStatusMember" },
      } as Td.supergroup,
    }),
  ).toContainEqual({ type: "memberCanSend", scope: "supergroup", id: 77, canSend: false })

  expect(
    translateUpdate({
      _: "updateSupergroup",
      supergroup: {
        id: 78,
        is_forum: false,
        is_channel: true,
        is_broadcast_group: false,
        status: { _: "chatMemberStatusAdministrator", can_be_edited: false, rights: { can_post_messages: true } },
      } as Td.supergroup,
    }),
  ).toContainEqual({ type: "memberCanSend", scope: "supergroup", id: 78, canSend: true })

  expect(
    translateUpdate({
      _: "updateBasicGroup",
      basic_group: { id: 55, status: { _: "chatMemberStatusLeft" } } as Td.basicGroup,
    }),
  ).toEqual([{ type: "memberCanSend", scope: "basicGroup", id: 55, canSend: false }])
})

test("mapProfilePhoto picks largest size and keeps smallest as preview", () => {
  const file = (id: number, size: number): Td.file => ({
    _: "file",
    id,
    size,
    expected_size: size,
    local: { _: "localFile", path: "", can_be_downloaded: true, can_be_deleted: false, is_downloading_active: false, is_downloading_completed: false, download_offset: 0, downloaded_prefix_size: 0, downloaded_size: 0 },
    remote: { _: "remoteFile", id: `r${id}`, unique_id: `u${id}`, is_uploading_active: false, is_uploading_completed: true, uploaded_size: size },
  })
  const mapped = mapProfilePhoto({
    _: "chatPhoto",
    id: "999",
    added_date: 1700000000,
    minithumbnail: { _: "minithumbnail", width: 16, height: 16, data: "AAAA" },
    sizes: [
      { _: "photoSize", type: "a", photo: file(10, 5000), width: 160, height: 160, progressive_sizes: [] },
      { _: "photoSize", type: "c", photo: file(11, 45000), width: 640, height: 640, progressive_sizes: [] },
    ],
  })
  expect(mapped).toEqual({
    id: "999",
    addedDate: 1700000000,
    media: {
      kind: "photo",
      file: { id: 11, size: 45000 },
      preview: { file: { id: 10, size: 5000 }, width: 160, height: 160 },
      width: 640,
      height: 640,
      minithumbnail: "AAAA",
    },
  })

  const fallback = mapFallbackProfilePhoto({
    _: "chatPhotoInfo",
    small: file(20, 4000),
    big: file(21, 30000),
    minithumbnail: { _: "minithumbnail", width: 16, height: 16, data: "BBBB" },
    has_animation: false,
    is_personal: false,
  })
  expect(fallback.media.file).toEqual({ id: 21, size: 30000 })
  expect(fallback.media.preview?.file).toEqual({ id: 20, size: 4000 })
})

test("read outbox updates and chat mapping track outgoing read state", () => {
  const mapped = mapChat({
    _: "chat",
    id: 42,
    type: { _: "chatTypePrivate", user_id: 42 },
    title: "Alice",
    unread_count: 0,
    last_read_inbox_message_id: 10,
    last_read_outbox_message_id: 25,
    positions: [],
  } as unknown as Td.chat)
  expect(mapped.lastReadOutboxId).toBe(25)
  expect(mapped.userId).toBe(42)

  expect(
    translateUpdate({
      _: "updateChatReadOutbox",
      chat_id: 42,
      last_read_outbox_message_id: 30,
    }),
  ).toEqual([{ type: "chatPatch", chatId: 42, patch: { lastReadOutboxId: 30 } }])

  expect(
    translateUpdate({
      _: "updateForumTopic",
      chat_id: 16,
      forum_topic_id: 2,
      is_pinned: false,
      last_read_inbox_message_id: 400,
      last_read_outbox_message_id: 410,
      unread_mention_count: 0,
      unread_reaction_count: 0,
      unread_poll_vote_count: 0,
      notification_settings: {} as Td.chatNotificationSettings,
    }),
  ).toEqual([
    {
      type: "topicPatch",
      chatId: 16,
      topicId: 2,
      patch: { lastReadInboxId: 400, lastReadOutboxId: 410, draft: undefined },
    },
  ])
})

test("patchReactions toggles emoji counts cleanly as a fallback", () => {
  expect(patchReactions([], "👍", false)).toEqual([{ emoji: "👍", count: 1, chosen: true }])
  expect(patchReactions([{ emoji: "👍", count: 2, chosen: false }], "👍", false)).toEqual([{ emoji: "👍", count: 3, chosen: true }])
  expect(patchReactions([{ emoji: "👍", count: 3, chosen: true }], "👍", false)).toEqual([{ emoji: "👍", count: 3, chosen: true }])
  expect(patchReactions([{ emoji: "👍", count: 3, chosen: true }], "👍", true)).toEqual([{ emoji: "👍", count: 2, chosen: false }])
  expect(patchReactions([{ emoji: "👍", count: 1, chosen: true }, { emoji: "🔥", count: 2, chosen: false }], "👍", true)).toEqual([{ emoji: "🔥", count: 2, chosen: false }])
})

test("sticker sets: info with its first cover as icon, full sets with emoji and set ids", () => {
  const file = (id: number) => ({ _: "file", id, size: 100, expected_size: 100, local: { path: "", is_downloading_completed: false, is_downloading_active: false, downloaded_size: 0 }, remote: {} })
  const sticker = (id: number, emoji: string, setId = "55") => ({ _: "sticker", id: String(id), set_id: setId, emoji, width: 512, height: 512, format: { _: "stickerFormatWebp" }, full_type: { _: "stickerFullTypeRegular" }, sticker: file(id) })
  const base = { id: "55", title: "Cats", name: "cats", is_owned: false, is_official: false, sticker_type: { _: "stickerTypeRegular" }, needs_repainting: false, is_allowed_as_chat_emoji_status: false, is_viewed: true }
  const info = mapStickerSetInfo({ ...base, _: "stickerSetInfo", is_installed: true, is_archived: false, size: 40, covers: [sticker(1, "😺")] } as unknown as Td.stickerSetInfo)
  expect(info).toEqual({ id: "55", title: "Cats", name: "cats", installed: true, count: 40, cover: { format: "webp", file: { id: 1, size: 100 }, width: 512, height: 512, emoji: "😺", setId: "55" } })
  // Archived sets count as not installed.
  expect(mapStickerSetInfo({ ...base, _: "stickerSetInfo", is_installed: true, is_archived: true, size: 0, covers: [] } as unknown as Td.stickerSetInfo)).toEqual({ id: "55", title: "Cats", name: "cats", installed: false, count: 0 })
  const set = mapStickerSet({ ...base, _: "stickerSet", is_installed: false, is_archived: false, stickers: [sticker(1, "😺"), sticker(2, "😹", "0")], emojis: [] } as unknown as Td.stickerSet)
  expect(set.count).toBe(2)
  expect(set.installed).toBe(false)
  expect(set.stickers.map((s) => [s.emoji, s.setId])).toEqual([["😺", "55"], ["😹", undefined]])
})
