import type { Chat, ChatListRef, FormattedText, Media, Message, MessageContent, MessageOrigin } from "../telegram/types"
import { plainText } from "../telegram/text"
import { sameList, type TelegramState } from "./reducer"

/** Chats in `list`, in Telegram's order (pinned first, then by order, descending). */
export function chatsInList(state: TelegramState, list: ChatListRef): Chat[] {
  const keyed: { chat: Chat; pinned: boolean; order: bigint }[] = []
  for (const chat of Object.values(state.chats)) {
    const pos = chat.positions.find((p) => sameList(p.list, list))
    if (pos) keyed.push({ chat, pinned: pos.isPinned, order: BigInt(pos.order) })
  }
  keyed.sort((a, b) => (a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : a.order === b.order ? 0 : a.order > b.order ? -1 : 1))
  return keyed.map((k) => k.chat)
}

export function displayName(state: TelegramState, sender: { kind: "user" | "chat"; id: number }): string {
  if (sender.kind === "chat") return state.chats[sender.id]?.title ?? "Unknown chat"
  if (sender.id === state.meId) return "You"
  const u = state.users[sender.id]
  return u ? [u.firstName, u.lastName].filter(Boolean).join(" ") || (u.username ?? "Deleted account") : "Unknown user"
}

/** The text of a message, or a media message's caption. */
export function contentText(c: MessageContent): FormattedText | undefined {
  if (c.kind === "poll") return c.poll.question
  return c.kind === "text" ? c.text : c.kind === "sticker" ? undefined : c.caption
}

const mediaNames: Record<Media["kind"], string> = {
  photo: "Photo",
  video: "Video",
  animation: "GIF",
  videoNote: "Video message",
  document: "File",
  audio: "Audio",
  voice: "Voice message",
}

/** A short name for what a media message holds: "Photo", the file's name, "Artist – Song". */
export function mediaLabel(m: Media): string {
  if (m.kind === "document") return m.fileName || "File"
  if (m.kind === "audio") return [m.performer, m.title].filter(Boolean).join(" – ") || m.fileName || "Audio"
  return mediaNames[m.kind]
}

/** "Photo", "🎉 Sticker", "Poll"… for anything that isn't plain text. */
export function contentLabel(c: MessageContent): string | undefined {
  if (c.kind === "poll") return "Poll"
  if (c.kind === "media") return mediaLabel(c.media)
  if (c.kind === "sticker") return `${c.emoji} Sticker`.trim()
  if (c.kind === "unsupported") return c.label
  return undefined
}

/** One-line preview of a message for the chat list. */
export function previewText(chat: Chat): string {
  const c = chat.lastMessage?.content
  if (!c) return ""
  const text = contentText(c)
  const label = contentLabel(c)
  const s = label ? (text?.text ? `${label}, ${plainText(text)}` : label) : text ? plainText(text) : ""
  return s.replace(/\s+/g, " ")
}
/**
 * Messages sent as one album are drawn together, at the first of them. Returns the album's
 * messages at its first one, `[]` for the others (drawn already), `undefined` outside albums.
 */
export function albumAt(messages: readonly Message[], i: number): Message[] | undefined {
  const m = messages[i]
  if (!m?.albumId) return undefined
  if (messages[i - 1]?.albumId === m.albumId) return []
  const out = [m]
  for (let k = i + 1; messages[k]?.albumId === m.albumId; k++) out.push(messages[k]!)
  return out.length > 1 ? out : undefined
}

/** Consecutive messages from one sender within this many seconds read as one block. */
export const GROUP_WINDOW = 10 * 60

/** Does `next` continue `prev`'s block (same sender, close in time, same day, not forwarded)? */
export function continues(prev: Message | undefined, next: Message): boolean {
  if (!prev) return false
  return (
    prev.sender.kind === next.sender.kind &&
    prev.sender.id === next.sender.id &&
    prev.outgoing === next.outgoing &&
    !next.forwardedFrom &&
    !prev.forwardedFrom &&
    next.date - prev.date <= GROUP_WINDOW &&
    new Date(prev.date * 1000).toDateString() === new Date(next.date * 1000).toDateString()
  )
}

export function originName(state: TelegramState, origin: MessageOrigin): string {
  return origin.kind === "hidden" ? origin.name : displayName(state, origin.kind === "user" ? { kind: "user", id: origin.userId } : { kind: "chat", id: origin.chatId })
}

/** One-line text of a message, for reply previews. */
export function messagePreview(m: Message): string {
  return previewText({ lastMessage: m } as Chat)
}

/**
 * Id of the oldest unread incoming message after `unreadAfterId`, or undefined if none.
 * For albums, returns the album's first message so the divider renders on the visible box.
 */
export function firstUnreadMessageId(
  messages: readonly Message[],
  unreadAfterId: number | undefined,
  atStart = true,
): number | undefined {
  if (unreadAfterId === undefined || messages.length === 0) return undefined
  // Don't label the first message of a newer slice as the oldest unread when older messages
  // at or before `unreadAfterId` haven't been loaded yet.
  if (unreadAfterId > 0 && !atStart && messages[0]!.id > unreadAfterId) return undefined
  const i = messages.findIndex((m) => !m.outgoing && !m.pending && m.id > unreadAfterId)
  if (i < 0) return undefined
  const m = messages[i]!
  if (!m.albumId) return m.id
  for (let k = i; k >= 0; k--) {
    if (messages[k]!.albumId !== m.albumId) return messages[k + 1]!.id
  }
  return messages[0]!.id
}

/** Whether `chat` is the user's own Saved Messages chat. */
export function isSelfChat(state: TelegramState, chat: Chat): boolean {
  if (state.meId === undefined || chat.kind !== "private") return false
  return (chat.userId ?? chat.id) === state.meId
}

export type OutgoingReceipt = "pending" | "failed" | "sent" | "read"

/**
 * Delivery and read state for an outgoing message, or undefined when receipts don't apply
 * (incoming messages, channels, or Saved Messages).
 */
export function outgoingReceipt(state: TelegramState, chat: Chat, message: Message, album?: readonly Message[]): OutgoingReceipt | undefined {
  if (!message.outgoing) return undefined
  const items = album?.length ? album : [message]
  if (items.some((m) => m.failed)) return "failed"
  if (items.some((m) => m.pending)) return "pending"
  if (chat.kind === "channel" || isSelfChat(state, chat)) return undefined
  const topic =
    chat.isForum && message.topicId !== undefined
      ? state.topics[chat.id]?.find((t) => t.id === message.topicId)
      : undefined
  const lastReadOutboxId = topic?.lastReadOutboxId ?? chat.lastReadOutboxId
  const lastId = items.at(-1)!.id
  return lastReadOutboxId > 0 && lastId <= lastReadOutboxId ? "read" : "sent"
}

/** Whether the current user has permission to send messages in `chat`. */
export function canSendInChat(state: TelegramState, chat: Chat | undefined): boolean {
  if (!chat || chat.kind === "secret") return false
  const override =
    chat.groupId !== undefined
      ? state.memberCanSend[`supergroup:${chat.groupId}`]
      : chat.basicGroupId !== undefined
        ? state.memberCanSend[`basicGroup:${chat.basicGroupId}`]
        : undefined
  if (typeof override === "boolean") return override
  if (chat.kind === "channel") return false
  return chat.canSendMessages ?? true
}
