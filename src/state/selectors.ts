import type { Chat, ChatListRef } from "../telegram/types"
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

/** One-line preview of a message for the chat list. */
export function previewText(chat: Chat): string {
  const c = chat.lastMessage?.content
  if (!c) return ""
  const s = c.kind === "text" ? plainText(c.text) : c.caption?.text ? `${c.label}, ${plainText(c.caption)}` : c.label
  return s.replace(/\s+/g, " ")
}