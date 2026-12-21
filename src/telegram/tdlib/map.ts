/**
 * Pure translation from TDLib objects and updates to teletty's domain events.
 * No I/O here, so it is unit-tested without the native library.
 */
import type * as Td from "tdlib-types"
import type {
  AuthState,
  Chat,
  ChatKind,
  ChatListRef,
  ChatPosition,
  CodeDelivery,
  FileInfo,
  Media,
  Picture,
  RemoteFile,
  Sticker, StickerItem, StickerSet, StickerSetInfo, Reaction, Poll, BotButton,
  FormattedText,
  Message,
  MessageActions,
  MessageContent,
  MessageOrigin,
  Photo,
  ProfilePhoto,
  TelegramEvent,
  TextEntity,
  User,
} from "../types"

export function mapChatList(list: Td.ChatList): ChatListRef {
  switch (list._) {
    case "chatListMain":
      return { kind: "main" }
    case "chatListArchive":
      return { kind: "archive" }
    case "chatListFolder":
      return { kind: "folder", id: list.chat_folder_id }
  }
}

export function toTdChatList(list: ChatListRef): Td.ChatList$Input {
  switch (list.kind) {
    case "main":
      return { _: "chatListMain" }
    case "archive":
      return { _: "chatListArchive" }
    case "folder":
      return { _: "chatListFolder", chat_folder_id: list.id }
  }
}

export function mapPosition(p: Td.chatPosition): ChatPosition {
  return { list: mapChatList(p.list), order: p.order, isPinned: p.is_pinned }
}

function mapChatKind(type: Td.ChatType): ChatKind {
  switch (type._) {
    case "chatTypePrivate":
      return "private"
    case "chatTypeBasicGroup":
      return "group"
    case "chatTypeSupergroup":
      return type.is_channel ? "channel" : "supergroup"
    case "chatTypeSecret":
      return "secret"
  }
}

function mapEntityType(t: Td.TextEntityType): TextEntity["type"] {
  switch (t._) {
    case "textEntityTypeBold":
      return { kind: "bold" }
    case "textEntityTypeItalic":
      return { kind: "italic" }
    case "textEntityTypeUnderline":
      return { kind: "underline" }
    case "textEntityTypeStrikethrough":
      return { kind: "strikethrough" }
    case "textEntityTypeSpoiler":
      return { kind: "spoiler" }
    case "textEntityTypeCode":
      return { kind: "code" }
    case "textEntityTypePre":
      return { kind: "pre" }
    case "textEntityTypePreCode":
      return { kind: "pre", language: t.language || undefined }
    case "textEntityTypeBlockQuote":
    case "textEntityTypeExpandableBlockQuote":
      return { kind: "blockquote" }
    case "textEntityTypeUrl":
      return { kind: "url" }
    case "textEntityTypeTextUrl":
      return { kind: "textUrl", url: t.url }
    case "textEntityTypeMention":
      return { kind: "mention" }
    case "textEntityTypeMentionName":
      return { kind: "mentionName", userId: t.user_id }
    case "textEntityTypeHashtag":
      return { kind: "hashtag" }
    case "textEntityTypeEmailAddress":
      return { kind: "email" }
    case "textEntityTypePhoneNumber":
      return { kind: "phone" }
    default:
      return { kind: "other", name: t._.replace("textEntityType", "") }
  }
}

export function mapFormattedText(ft: Td.formattedText): FormattedText {
  return {
    text: ft.text,
    entities: ft.entities.map((e) => ({ offset: e.offset, length: e.length, type: mapEntityType(e.type) })),
  }
}

/** Short human labels for content teletty doesn't render yet. */
const labels: Partial<Record<Td.MessageContent["_"], string>> = {
  messagePhoto: "Photo",
  messageVideo: "Video",
  messageAnimation: "GIF",
  messageAudio: "Audio",
  messageDocument: "File",
  messageSticker: "Sticker",
  messageVoiceNote: "Voice message",
  messageVideoNote: "Video message",
  messageLocation: "Location",
  messageLiveLocation: "Live location",
  messageVenue: "Venue",
  messageContact: "Contact",
  messagePoll: "Poll",
  messageDice: "Dice",
  messageGame: "Game",
  messageCall: "Call",
  messageStory: "Story",
  messagePinMessage: "Pinned a message",
  messageChatAddMembers: "Joined the group",
  messageChatJoinByLink: "Joined via invite link",
  messageChatDeleteMember: "Left the group",
  messageChatChangeTitle: "Changed the title",
  messageChatChangePhoto: "Changed the photo",
}

const remote = (f: Td.file): RemoteFile => ({ id: f.id, size: f.size || f.expected_size })

/** Thumbnail formats OpenTUI's image decoder reads. Video (MPEG-4, WebM) and Lottie (TGS) thumbnails are skipped. */
const drawableThumbs = new Set(["thumbnailFormatJpeg", "thumbnailFormatPng", "thumbnailFormatWebp", "thumbnailFormatGif"])

function thumbPicture(t: Td.thumbnail | undefined): Picture | undefined {
  if (!t || !drawableThumbs.has(t.format._)) return undefined
  return { file: remote(t.file), width: t.width, height: t.height }
}

/** Largest side, in pixels, of the photo size shown inline. Enough for a terminal-wide image. */
export const INLINE_PHOTO_PX = 800

/** Inline: the smallest size at least INLINE_PHOTO_PX wide or tall, else the largest. Full: the largest. */
export function pickPhotoSizes(sizes: Td.photoSize[]): { inline?: Td.photoSize; full?: Td.photoSize } {
  const sorted = [...sizes].sort((a, b) => a.width * a.height - b.width * b.height)
  const full = sorted.at(-1)
  return { inline: sorted.find((s) => Math.max(s.width, s.height) >= INLINE_PHOTO_PX) ?? full, full }
}

function visual(kind: Media["kind"], file: Td.file, v: { width: number; height: number; minithumbnail?: Td.minithumbnail; thumbnail?: Td.thumbnail }): Media {
  const media: Media = { kind, file: remote(file), width: v.width, height: v.height }
  const preview = thumbPicture(v.thumbnail)
  if (preview) media.preview = preview
  if (v.minithumbnail) media.minithumbnail = v.minithumbnail.data
  return media
}

const named = (media: Media, fileName: string, mimeType: string): Media => {
  if (fileName) media.fileName = fileName
  if (mimeType) media.mimeType = mimeType
  return media
}

/** Photos, videos, GIFs, files, songs and voice messages; undefined for anything else. */
export function mapMedia(c: Td.MessageContent): Media | undefined {
  switch (c._) {
    case "messagePhoto": {
      const { inline, full } = pickPhotoSizes(c.photo.sizes)
      if (!full) return undefined
      const media: Media = { kind: "photo", file: remote(full.photo), width: full.width, height: full.height }
      if (inline) media.preview = { file: remote(inline.photo), width: inline.width, height: inline.height }
      if (c.photo.minithumbnail) media.minithumbnail = c.photo.minithumbnail.data
      if (c.has_spoiler) media.spoiler = true
      return media
    }
    case "messageVideo": {
      const media = named(visual("video", c.video.video, c.video), c.video.file_name, c.video.mime_type)
      media.duration = c.video.duration
      if (c.has_spoiler) media.spoiler = true
      return media
    }
    case "messageAnimation": {
      const media = named(visual("animation", c.animation.animation, c.animation), c.animation.file_name, c.animation.mime_type)
      media.duration = c.animation.duration
      if (c.has_spoiler) media.spoiler = true
      return media
    }
    case "messageVideoNote": {
      const n = c.video_note
      const media = visual("videoNote", n.video, { width: n.length, height: n.length, minithumbnail: n.minithumbnail, thumbnail: n.thumbnail })
      media.duration = n.duration
      return media
    }
    case "messageDocument": {
      const media = named({ kind: "document", file: remote(c.document.document) }, c.document.file_name, c.document.mime_type)
      const preview = thumbPicture(c.document.thumbnail)
      if (preview) media.preview = preview
      return media
    }
    case "messageAudio": {
      const a = c.audio
      const media = named({ kind: "audio", file: remote(a.audio), duration: a.duration }, a.file_name, a.mime_type)
      if (a.title) media.title = a.title
      if (a.performer) media.performer = a.performer
      return media
    }
    case "messageVoiceNote":
      return named({ kind: "voice", file: remote(c.voice_note.voice), duration: c.voice_note.duration }, "", c.voice_note.mime_type)
    default:
      return undefined
  }
}

const stickerFormats = { stickerFormatWebp: "webp", stickerFormatTgs: "tgs", stickerFormatWebm: "webm" } as const

export function mapSticker(s: Td.sticker): Sticker {
  const sticker: Sticker = { format: stickerFormats[s.format._], file: remote(s.sticker), width: s.width, height: s.height }
  const thumbnail = thumbPicture(s.thumbnail)
  if (thumbnail) sticker.thumbnail = thumbnail
  if (s.set_id && s.set_id !== "0") sticker.setId = s.set_id
  return sticker
}

export const mapStickerItem = (s: Td.sticker): StickerItem => ({ ...mapSticker(s), emoji: s.emoji })

/** A set's tab. The first cover sticker is its icon (TDLib's own set thumbnail is often TGS or WebM). */
export function mapStickerSetInfo(s: Td.stickerSetInfo | Td.stickerSet): StickerSetInfo {
  const stickers = s._ === "stickerSet" ? s.stickers : s.covers
  const info: StickerSetInfo = { id: s.id, title: s.title, name: s.name, installed: s.is_installed && !s.is_archived, count: s._ === "stickerSet" ? s.stickers.length : s.size }
  if (stickers[0]) info.cover = mapStickerItem(stickers[0])
  return info
}

export const mapStickerSet = (s: Td.stickerSet): StickerSet => ({ ...mapStickerSetInfo(s), stickers: s.stickers.map(mapStickerItem) })

export function mapReactions(info?: Td.messageInteractionInfo): Reaction[] {
  return (info?.reactions?.reactions ?? []).flatMap(r => r.type._ === "reactionTypeEmoji"
    ? [{ emoji: r.type.emoji, count: r.total_count, chosen: r.is_chosen }] : [])
}

/** Optimistically apply a confirmed emoji reaction toggle when TDLib hides group reactions behind a stale generation. */
export function patchReactions(current: readonly Reaction[], emoji: string, remove: boolean): Reaction[] {
  const existing = current.find((r) => r.emoji === emoji)
  if (remove) {
    if (!existing || !existing.chosen) return [...current]
    return current.flatMap((r) =>
      r.emoji !== emoji ? [r] : r.count > 1 ? [{ ...r, count: r.count - 1, chosen: false }] : [],
    )
  }
  if (existing) {
    if (existing.chosen) return [...current]
    return current.map((r) => (r.emoji === emoji ? { ...r, count: r.count + 1, chosen: true } : r))
  }
  return [...current, { emoji, count: 1, chosen: true }]
}

/** Ephemeral commands need a different send path; never suggest them as ordinary messages. */
export function mapBotCommands(commands: Td.botCommand[], username?: string) {
  return commands.filter(c => !c.is_ephemeral).map(c => ({
    command: "/" + c.command + (username ? "@" + username : ""),
    description: c.description.replace(/\s+/g, " "),
  }))
}

export function mapButtons(markup?: Td.ReplyMarkup): BotButton[][] | undefined {
  if (markup?._ !== "replyMarkupInlineKeyboard") return
  return markup.rows.map(row => row.map(({ text, type }): BotButton => {
    if (type._ === "inlineKeyboardButtonTypeUrl") return { text, kind: "url", url: type.url }
    if (type._ === "inlineKeyboardButtonTypeCallback") return { text, kind: "callback", data: type.data }
    return { text, kind: "unsupported" }
  }))
}

export function mapPoll(p: Td.poll): Poll {
  const quiz = p.type._ === "pollTypeQuiz" ? p.type : undefined
  return {
    question: mapFormattedText(p.question),
    options: p.options.map((o, i) => ({
      text: o.text.text, count: o.voter_count, chosen: o.is_chosen,
      correct: quiz?.correct_option_ids.includes(i),
    })),
    order: p.option_order, resultsVisible: p.can_see_results,
    total: p.total_voter_count, anonymous: p.is_anonymous, closed: p.is_closed,
    multiple: p.allows_multiple_answers, revote: p.allows_revoting,
    restricted: !!p.vote_restriction_reason, quiz: !!quiz, explanation: quiz?.explanation.text,
  }
}
export function mapContent(c: Td.MessageContent): MessageContent {
  if (c._ === "messageText") return { kind: "text", text: mapFormattedText(c.text) }
  if (c._ === "messagePoll" && c.poll) return { kind: "poll", poll: mapPoll(c.poll) }
  if (c._ === "messageSticker") return { kind: "sticker", emoji: c.sticker.emoji, sticker: mapSticker(c.sticker) }
  const media = mapMedia(c)
  if (media) {
    const caption = "caption" in c && c.caption ? mapFormattedText(c.caption as Td.formattedText) : undefined
    return caption?.text ? { kind: "media", media, caption } : { kind: "media", media }
  }
  const label = labels[c._] ?? c._.replace(/^message/, "").replace(/([a-z])([A-Z])/g, "$1 $2")
  const caption = "caption" in c && c.caption ? mapFormattedText(c.caption as Td.formattedText) : undefined
  return caption?.text ? { kind: "unsupported", label, caption } : { kind: "unsupported", label }
}

export function mapOrigin(o: Td.MessageOrigin): MessageOrigin {
  switch (o._) {
    case "messageOriginUser":
      return { kind: "user", userId: o.sender_user_id }
    case "messageOriginChat":
      return { kind: "chat", chatId: o.sender_chat_id }
    case "messageOriginChannel":
      return { kind: "chat", chatId: o.chat_id }
    case "messageOriginHiddenUser":
      return { kind: "hidden", name: o.sender_name }
  }
}

export function mapActions(p: Td.messageProperties): MessageActions {
  return {
    canSave: p.can_be_saved,
    canReply: p.can_be_replied,
    canEdit: p.can_be_edited,
    canDeleteForSelf: p.can_be_deleted_only_for_self,
    canDeleteForAll: p.can_be_deleted_for_all_users,
    canForward: p.can_be_forwarded,
    canGetLink: p.can_get_link,
  }
}

export function mapDraft(d: Td.draftMessage | undefined): Chat["draft"] {
  if (!d || d.content._ !== "draftMessageContentText") return undefined
  const draft: NonNullable<Chat["draft"]> = { text: mapFormattedText(d.content.text) }
  if (d.reply_to?._ === "inputMessageReplyToMessage") draft.replyTo = d.reply_to.message_id
  return draft
}

export function mapMessage(m: Td.message): Message {
  const message: Message = {
    id: m.id,
    chatId: m.chat_id,
    sender: m.sender_id._ === "messageSenderUser" ? { kind: "user", id: m.sender_id.user_id } : { kind: "chat", id: m.sender_id.chat_id },
    date: m.date,
    outgoing: m.is_outgoing,
    content: mapContent(m.content),
  }
  if (m.sending_state?._ === "messageSendingStatePending") message.pending = true
  if (m.sending_state?._ === "messageSendingStateFailed") message.failed = m.sending_state.error.message
  if (m.reply_to?._ === "messageReplyToMessage") message.replyTo = { chatId: m.reply_to.chat_id || m.chat_id, messageId: m.reply_to.message_id }
  if (m.forward_info) message.forwardedFrom = mapOrigin(m.forward_info.origin)
  if (m.topic_id?._ === "messageTopicForum") message.topicId = m.topic_id.forum_topic_id
  if (m.interaction_info?.reactions) message.reactions = mapReactions(m.interaction_info)
  if (m.reply_markup) message.buttons = mapButtons(m.reply_markup)
  if (m.edit_date) message.editDate = m.edit_date
  if (m.media_album_id && m.media_album_id !== "0") message.albumId = m.media_album_id
  return message
}

export function mapFile(f: Td.file): FileInfo {
  const done = f.local.is_downloading_completed && f.local.path !== ""
  const info: FileInfo = done ? { id: f.id, path: f.local.path, done } : { id: f.id, done }
  const size = f.size || f.expected_size
  if (size) info.size = size
  if (f.local.downloaded_size) info.downloaded = f.local.downloaded_size
  if (f.local.is_downloading_active) info.downloading = true
  return info
}

export function mapPhoto(p: Td.chatPhotoInfo | Td.profilePhoto | undefined): Photo | undefined {
  if (!p) return undefined
  return p.minithumbnail ? { fileId: p.small.id, minithumbnail: p.minithumbnail.data } : { fileId: p.small.id }
}

/** Map a TDLib `chatPhoto` (with full `sizes` array and `added_date`) into a viewable `ProfilePhoto`. */
export function mapProfilePhoto(p: Td.chatPhoto): ProfilePhoto | undefined {
  if (!p.sizes.length) return undefined
  const bySize = [...p.sizes].sort((a, b) => Math.max(a.width, a.height) - Math.max(b.width, b.height))
  const largest = bySize.at(-1)!
  const smallest = bySize[0]!
  const preview: Picture | undefined =
    bySize.length > 1
      ? { file: remote(smallest.photo), width: smallest.width, height: smallest.height }
      : undefined
  const media: Media = {
    kind: "photo",
    file: remote(largest.photo),
    preview,
    width: largest.width,
    height: largest.height,
    minithumbnail: p.minithumbnail?.data,
  }
  return { id: p.id, addedDate: p.added_date, media }
}

/** Fallback single `ProfilePhoto` from a `chatPhotoInfo` / `profilePhoto` when full `chatPhoto` history isn't available. */
export function mapFallbackProfilePhoto(p: Td.chatPhotoInfo | Td.profilePhoto): ProfilePhoto {
  return {
    id: `fallback-${p.big.id}`,
    addedDate: 0,
    media: {
      kind: "photo",
      file: remote(p.big),
      preview: { file: remote(p.small), width: 160, height: 160 },
      width: 640,
      height: 640,
      minithumbnail: p.minithumbnail?.data,
    },
  }
}

/** A file event for a photo that is already on disk, so avatars show without downloading. */
function photoFile(p: Td.chatPhotoInfo | Td.profilePhoto | undefined): TelegramEvent[] {
  return p?.small.local.is_downloading_completed ? [{ type: "file", file: mapFile(p.small) }] : []
}

function memberCanSend(status: Td.ChatMemberStatus | undefined, broadcastOnly: boolean): boolean | "default" {
  if (!status) return broadcastOnly ? false : "default"
  switch (status._) {
    case "chatMemberStatusCreator":
      return true
    case "chatMemberStatusAdministrator":
      return broadcastOnly ? status.rights.can_post_messages : true
    case "chatMemberStatusRestricted":
      return status.is_member && status.permissions.can_send_basic_messages
    case "chatMemberStatusMember":
      return broadcastOnly ? false : "default"
    case "chatMemberStatusLeft":
    case "chatMemberStatusBanned":
      return false
  }
}

export function mapChat(c: Td.chat): Chat {
  return {
    id: c.id,
    kind: mapChatKind(c.type),
    title: c.title,
    unreadCount: c.unread_count,
    lastReadInboxId: c.last_read_inbox_message_id,
    lastReadOutboxId: c.last_read_outbox_message_id,
    lastMessage: c.last_message ? mapMessage(c.last_message) : undefined,
    positions: c.positions.map(mapPosition),
    isForum: !!c.view_as_topics,
    userId: c.type._ === "chatTypePrivate" ? c.type.user_id : undefined,
    groupId: c.type._ === "chatTypeSupergroup" ? c.type.supergroup_id : undefined,
    basicGroupId: c.type._ === "chatTypeBasicGroup" ? c.type.basic_group_id : undefined,
    canSendMessages: c.permissions ? c.permissions.can_send_basic_messages : undefined,
    photo: mapPhoto(c.photo),
    draft: mapDraft(c.draft_message),
    markedUnread: c.is_marked_as_unread || undefined,
    muted: (c.notification_settings?.mute_for ?? 0) > 0 || undefined,
  }
}

export function mapUser(u: Td.user): User {
  return { id: u.id, firstName: u.first_name, lastName: u.last_name, username: u.usernames?.active_usernames[0], photo: mapPhoto(u.profile_photo) }
}

export function mapCodeDelivery(t: Td.AuthenticationCodeType): CodeDelivery {
  switch (t._) {
    case "authenticationCodeTypeTelegramMessage":
      return "app"
    case "authenticationCodeTypeCall":
    case "authenticationCodeTypeFlashCall":
    case "authenticationCodeTypeMissedCall":
      return "call"
    case "authenticationCodeTypeFragment":
      return "fragment"
    default:
      return "sms"
  }
}

export function mapAuth(s: Td.AuthorizationState): AuthState {
  switch (s._) {
    case "authorizationStateWaitTdlibParameters":
      return { kind: "loading" }
    case "authorizationStateWaitPhoneNumber":
      return { kind: "waitPhone" }
    case "authorizationStateWaitOtherDeviceConfirmation":
      return { kind: "waitQr", link: s.link }
    case "authorizationStateWaitCode":
      return { kind: "waitCode", phone: s.code_info.phone_number, via: mapCodeDelivery(s.code_info.type) }
    case "authorizationStateWaitPassword":
      return { kind: "waitPassword", hint: s.password_hint }
    case "authorizationStateWaitRegistration":
      return { kind: "waitRegistration" }
    case "authorizationStateReady":
      return { kind: "ready" }
    case "authorizationStateLoggingOut":
      return { kind: "loggingOut" }
    case "authorizationStateClosing":
    case "authorizationStateClosed":
      return { kind: "closed" }
    case "authorizationStateWaitEmailAddress":
    case "authorizationStateWaitEmailCode":
      return { kind: "waitOther", label: "email login" }
    case "authorizationStateWaitPremiumPurchase":
      return { kind: "waitOther", label: "Telegram Premium purchase" }
  }
}

const connection: Record<Td.ConnectionState["_"], (TelegramEvent & { type: "connection" })["state"]> = {
  connectionStateWaitingForNetwork: "waitingForNetwork",
  connectionStateConnectingToProxy: "connectingToProxy",
  connectionStateConnecting: "connecting",
  connectionStateUpdating: "updating",
  connectionStateReady: "ready",
}

/** Translate one TDLib update. Updates teletty doesn't use yet produce no events. */
export function translateUpdate(u: Td.Update): TelegramEvent[] {
  switch (u._) {
    case "updateAuthorizationState":
      return [{ type: "auth", state: mapAuth(u.authorization_state) }]
    case "updateConnectionState":
      return [{ type: "connection", state: connection[u.state._] }]
    case "updateUser":
      return [{ type: "user", user: mapUser(u.user) }, ...photoFile(u.user.profile_photo)]
    case "updateNewChat":
      return [{ type: "chat", chat: mapChat(u.chat) }, ...photoFile(u.chat.photo)]
    case "updateChatPhoto":
      return [{ type: "chatPatch", chatId: u.chat_id, patch: { photo: mapPhoto(u.photo) } }, ...photoFile(u.photo)]
    case "updateFile":
      return [{ type: "file", file: mapFile(u.file) }]
    case "updateChatTitle":
      return [{ type: "chatPatch", chatId: u.chat_id, patch: { title: u.title } }]
    case "updateChatReadInbox":
      return [{ type: "chatPatch", chatId: u.chat_id, patch: { unreadCount: u.unread_count, lastReadInboxId: u.last_read_inbox_message_id } }]
    case "updateChatReadOutbox":
      return [{ type: "chatPatch", chatId: u.chat_id, patch: { lastReadOutboxId: u.last_read_outbox_message_id } }]
    case "updateForumTopic":
      return [
        {
          type: "topicPatch",
          chatId: u.chat_id,
          topicId: u.forum_topic_id,
          patch: {
            lastReadInboxId: u.last_read_inbox_message_id,
            lastReadOutboxId: u.last_read_outbox_message_id,
            draft: mapDraft(u.draft_message),
          },
        },
      ]
    case "updateChatIsMarkedAsUnread":
      return [{ type: "chatPatch", chatId: u.chat_id, patch: { markedUnread: u.is_marked_as_unread } }]
    case "updateChatNotificationSettings":
      return [{ type: "chatPatch", chatId: u.chat_id, patch: { muted: u.notification_settings.mute_for > 0 } }]
    case "updateChatPermissions":
      return [{ type: "chatPatch", chatId: u.chat_id, patch: { canSendMessages: u.permissions.can_send_basic_messages } }]
    case "updateChatLastMessage":
      return [
        { type: "chatPatch", chatId: u.chat_id, patch: { lastMessage: u.last_message ? mapMessage(u.last_message) : undefined } },
        ...u.positions.map((p) => ({ type: "chatPosition" as const, chatId: u.chat_id, position: mapPosition(p) })),
      ]
    case "updateChatPosition":
      return [{ type: "chatPosition", chatId: u.chat_id, position: mapPosition(u.position) }]
    case "updateChatDraftMessage":
      return [
        { type: "chatPatch", chatId: u.chat_id, patch: { draft: mapDraft(u.draft_message) } },
        ...u.positions.map((p) => ({ type: "chatPosition" as const, chatId: u.chat_id, position: mapPosition(p) })),
      ]
    case "updateMessageSendFailed":
      return [{ type: "messageFailed", oldId: u.old_message_id, message: { ...mapMessage(u.message), failed: u.error.message } }]
    case "updateSupergroup": {
      const events: TelegramEvent[] = [{ type: "forum", groupId: u.supergroup.id, enabled: u.supergroup.is_forum }]
      if (u.supergroup.status) {
        events.push({
          type: "memberCanSend",
          scope: "supergroup",
          id: u.supergroup.id,
          canSend: memberCanSend(u.supergroup.status, u.supergroup.is_channel || u.supergroup.is_broadcast_group),
        })
      }
      return events
    }
    case "updateBasicGroup":
      return u.basic_group.status
        ? [{ type: "memberCanSend", scope: "basicGroup", id: u.basic_group.id, canSend: memberCanSend(u.basic_group.status, false) }]
        : []
    case "updateMessageInteractionInfo":
      return [{ type: "reactions", chatId: u.chat_id, messageId: u.message_id, reactions: mapReactions(u.interaction_info) }]
    case "updateMessageEdited":
      return [{ type: "messageEdited", chatId: u.chat_id, messageId: u.message_id, editDate: u.edit_date, buttons: mapButtons(u.reply_markup) }]
    case "updateChatFolders":
      return [{ type: "folders", folders: u.chat_folders.map((f) => ({ id: f.id, title: f.name.text.text })) }]
    case "updateUnreadChatCount":
      return [{ type: "unreadChats", list: mapChatList(u.chat_list), count: u.unread_count }]
    case "updateNewMessage":
      return [{ type: "newMessage", message: mapMessage(u.message) }]
    case "updateMessageSendSucceeded":
      return [{ type: "messageSent", oldId: u.old_message_id, message: mapMessage(u.message) }]
    case "updateMessageContent":
      return [{ type: "messageContent", chatId: u.chat_id, messageId: u.message_id, content: mapContent(u.new_content) }]
    case "updateDeleteMessages":
      return u.is_permanent ? [{ type: "messagesDeleted", chatId: u.chat_id, messageIds: u.message_ids }] : []
    default:
      return []
  }
}