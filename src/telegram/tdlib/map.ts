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
  FormattedText,
  Message,
  MessageActions,
  MessageContent,
  MessageOrigin,
  Photo,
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

export function mapContent(c: Td.MessageContent): MessageContent {
  if (c._ === "messageText") return { kind: "text", text: mapFormattedText(c.text) }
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
  if (m.edit_date) message.editDate = m.edit_date
  return message
}

export function mapFile(f: Td.file): FileInfo {
  const done = f.local.is_downloading_completed && f.local.path !== ""
  return done ? { id: f.id, path: f.local.path, done } : { id: f.id, done }
}

export function mapPhoto(p: Td.chatPhotoInfo | Td.profilePhoto | undefined): Photo | undefined {
  if (!p) return undefined
  return p.minithumbnail ? { fileId: p.small.id, minithumbnail: p.minithumbnail.data } : { fileId: p.small.id }
}

/** A file event for a photo that is already on disk, so avatars show without downloading. */
function photoFile(p: Td.chatPhotoInfo | Td.profilePhoto | undefined): TelegramEvent[] {
  return p?.small.local.is_downloading_completed ? [{ type: "file", file: mapFile(p.small) }] : []
}

export function mapChat(c: Td.chat): Chat {
  return {
    id: c.id,
    kind: mapChatKind(c.type),
    title: c.title,
    unreadCount: c.unread_count,
    lastReadInboxId: c.last_read_inbox_message_id,
    lastMessage: c.last_message ? mapMessage(c.last_message) : undefined,
    positions: c.positions.map(mapPosition),
    isForum: false, // needs supergroup info; arrives with topics in M4
    photo: mapPhoto(c.photo),
    draft: mapDraft(c.draft_message),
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
    case "updateMessageEdited":
      return [{ type: "messageEdited", chatId: u.chat_id, messageId: u.message_id, editDate: u.edit_date }]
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