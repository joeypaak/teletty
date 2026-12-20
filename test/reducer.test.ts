import { expect, test } from "bun:test"
import { initialTelegramState, reduce } from "../src/state/reducer"
import { chatsInList, firstUnreadMessageId, isSelfChat, outgoingReceipt } from "../src/state/selectors"
import type { Chat, Message } from "../src/telegram/types"

const chat = (id: number, order: string, pinned = false): Chat => ({
  id,
  kind: "private",
  title: `chat ${id}`,
  unreadCount: 0,
  lastReadInboxId: 0,
  lastReadOutboxId: 0,
  isForum: false,
  positions: [{ list: { kind: "main" }, order, isPinned: pinned }],
})

const msg = (id: number, chatId = 1): Message => ({
  id,
  chatId,
  sender: { kind: "user", id: 5 },
  date: 0,
  outgoing: false,
  content: { kind: "text", text: { text: `m${id}`, entities: [] } },
})

test("chats sort by pinned, then order as int64 (not string)", () => {
  const s = initialTelegramState()
  reduce(s, { type: "chat", chat: chat(1, "9") })
  reduce(s, { type: "chat", chat: chat(2, "10") })
  reduce(s, { type: "chat", chat: chat(3, "1", true) })
  expect(chatsInList(s, { kind: "main" }).map((c) => c.id)).toEqual([3, 2, 1])
})

test("position with order 0 removes the chat from that list only", () => {
  const s = initialTelegramState()
  reduce(s, { type: "chat", chat: chat(1, "5") })
  reduce(s, { type: "chatPosition", chatId: 1, position: { list: { kind: "archive" }, order: "7", isPinned: false } })
  reduce(s, { type: "chatPosition", chatId: 1, position: { list: { kind: "main" }, order: "0", isPinned: false } })
  expect(chatsInList(s, { kind: "main" })).toHaveLength(0)
  expect(chatsInList(s, { kind: "archive" }).map((c) => c.id)).toEqual([1])
})

test("history merges sorted and de-duplicated; new messages update last message", () => {
  const s = initialTelegramState()
  reduce(s, { type: "chat", chat: chat(1, "5") })
  reduce(s, { type: "history", chatId: 1, messages: [msg(3), msg(4)] })
  reduce(s, { type: "history", chatId: 1, messages: [msg(1), msg(3)] })
  reduce(s, { type: "newMessage", message: msg(5) })
  expect(s.messages[1]!.map((m) => m.id)).toEqual([1, 3, 4, 5])
  expect(s.chats[1]!.lastMessage?.id).toBe(5)
})

test("messageSent replaces the temporary message", () => {
  const s = initialTelegramState()
  reduce(s, { type: "chat", chat: chat(1, "5") })
  reduce(s, { type: "history", chatId: 1, messages: [msg(1)] })
  reduce(s, { type: "newMessage", message: { ...msg(1_000_000), pending: true } })
  reduce(s, { type: "messageSent", oldId: 1_000_000, message: msg(2) })
  expect(s.messages[1]!.map((m) => m.id)).toEqual([1, 2])
  expect(s.chats[1]!.lastMessage?.id).toBe(2)
})

test("deleting and editing messages", () => {
  const s = initialTelegramState()
  reduce(s, { type: "history", chatId: 1, messages: [msg(1), msg(2)] })
  reduce(s, { type: "messageContent", chatId: 1, messageId: 2, content: { kind: "unsupported", label: "Photo" } })
  reduce(s, { type: "messagesDeleted", chatId: 1, messageIds: [1] })
  expect(s.messages[1]!.map((m) => [m.id, m.content.kind])).toEqual([[2, "unsupported"]])
})

test("messages for chats without loaded history aren't stored", () => {
  const s = initialTelegramState()
  reduce(s, { type: "newMessage", message: msg(1, 99) })
  expect(s.messages[99]).toBeUndefined()
})
test("history pages, finished lists and unread-chat counts", () => {
  const s = initialTelegramState()
  reduce(s, { type: "history", chatId: 1, messages: [msg(5), msg(6)] })
  expect(s.historyStart[1]).toBeUndefined()
  reduce(s, { type: "history", chatId: 1, messages: [msg(3)], reachedStart: true })
  expect(s.messages[1]!.map((m) => m.id)).toEqual([3, 5, 6])
  expect(s.historyStart[1]).toBe(true)
  reduce(s, { type: "chatListEnd", list: { kind: "folder", id: 4 } })
  expect(s.listsComplete["folder:4"]).toBe(true)
  reduce(s, { type: "unreadChats", list: { kind: "archive" }, count: 3 })
  expect(s.unreadChats.archive).toBe(3)
})

test("forum metadata can precede its chat and reactions can be cleared", () => {
  const s = initialTelegramState()
  reduce(s, { type: "forum", groupId: 8, enabled: true })
  reduce(s, { type: "chat", chat: { ...chat(1, "9"), groupId: 8 } })
  expect(s.chats[1]?.isForum).toBe(true)
  reduce(s, { type: "forum", groupId: 8, enabled: false })
  expect(s.chats[1]?.isForum).toBe(false)
  reduce(s, { type: "topics", chatId: 1, topics: [{ id: 2, name: "Design", unread: 1, closed: false }] })
  expect(s.topics[1]?.[0]?.name).toBe("Design")
  reduce(s, { type: "history", chatId: 1, messages: [msg(2)], topicId: 2, reachedStart: true })
  expect(s.historyStart[1]).toBeUndefined()
  reduce(s, { type: "reactions", chatId: 1, messageId: 2, reactions: [{ emoji: "🔥", count: 1, chosen: true }] })
  expect(s.messages[1]?.[0]?.reactions?.[0]?.chosen).toBe(true)
  reduce(s, { type: "reactions", chatId: 1, messageId: 2, reactions: [] })
  expect(s.messages[1]?.[0]?.reactions).toEqual([])
})

test("outgoing read receipts track chatPatch, topicPatch, albums, channels and Saved Messages", () => {
  const s = initialTelegramState()
  reduce(s, { type: "me", userId: 1 })
  reduce(s, { type: "chat", chat: { ...chat(10, "5"), userId: 1 } })
  reduce(s, { type: "chat", chat: { ...chat(11, "4"), userId: 2 } })
  reduce(s, { type: "chat", chat: { ...chat(13, "3"), kind: "channel" } })
  reduce(s, { type: "chat", chat: { ...chat(16, "2"), kind: "supergroup", isForum: true } })
  reduce(s, {
    type: "topics",
    chatId: 16,
    topics: [
      { id: 1, name: "General", unread: 0, lastReadOutboxId: 0, closed: false },
      { id: 2, name: "Design", unread: 0, lastReadOutboxId: 0, closed: false },
    ],
  })

  expect(isSelfChat(s, s.chats[10]!)).toBe(true)
  expect(isSelfChat(s, s.chats[11]!)).toBe(false)

  const out = (id: number, chatId: number, extra: Partial<Message> = {}): Message => ({ ...msg(id, chatId), outgoing: true, ...extra })

  // Incoming messages never get receipts.
  expect(outgoingReceipt(s, s.chats[11]!, msg(5, 11))).toBeUndefined()

  // Saved Messages and channels omit sent/read checkmarks, but still report pending/failed.
  expect(outgoingReceipt(s, s.chats[10]!, out(5, 10))).toBeUndefined()
  expect(outgoingReceipt(s, s.chats[10]!, out(6, 10, { failed: "err" }))).toBe("failed")
  expect(outgoingReceipt(s, s.chats[13]!, out(7, 13))).toBeUndefined()

  // Private chat: pending -> sent -> read as lastReadOutboxId advances.
  expect(outgoingReceipt(s, s.chats[11]!, out(10, 11, { pending: true }))).toBe("pending")
  expect(outgoingReceipt(s, s.chats[11]!, out(10, 11))).toBe("sent")
  reduce(s, { type: "chatPatch", chatId: 11, patch: { lastReadOutboxId: 10 } })
  expect(outgoingReceipt(s, s.chats[11]!, out(10, 11))).toBe("read")
  expect(outgoingReceipt(s, s.chats[11]!, out(11, 11))).toBe("sent")

  // Album is read once its last item is within lastReadOutboxId.
  const album = [out(10, 11, { albumId: "a1" }), out(11, 11, { albumId: "a1" })]
  expect(outgoingReceipt(s, s.chats[11]!, album[0]!, album)).toBe("sent")
  reduce(s, { type: "chatPatch", chatId: 11, patch: { lastReadOutboxId: 11 } })
  expect(outgoingReceipt(s, s.chats[11]!, album[0]!, album)).toBe("read")

  // Forum topics track read outbox per topic independently.
  const t1 = out(20, 16, { topicId: 1 })
  const t2 = out(15, 16, { topicId: 2 })
  expect(outgoingReceipt(s, s.chats[16]!, t1)).toBe("sent")
  expect(outgoingReceipt(s, s.chats[16]!, t2)).toBe("sent")
  reduce(s, { type: "topicPatch", chatId: 16, topicId: 1, patch: { lastReadOutboxId: 20 } })
  expect(outgoingReceipt(s, s.chats[16]!, t1)).toBe("read")
  expect(outgoingReceipt(s, s.chats[16]!, t2)).toBe("sent")
})

test("firstUnreadMessageId skips outgoing messages and snaps albums to their first item", () => {
  const m = (id: number, extra: Partial<Message> = {}): Message => ({ ...msg(id, 1), ...extra })
  const list = [
    m(10),
    m(11, { outgoing: true }),
    m(12, { albumId: "a1" }),
    m(13, { albumId: "a1" }),
    m(14),
  ]
  expect(firstUnreadMessageId(list, undefined)).toBeUndefined()
  expect(firstUnreadMessageId(list, 0)).toBe(10)
  expect(firstUnreadMessageId(list, 10)).toBe(12) // skips outgoing 11
  expect(firstUnreadMessageId(list, 12)).toBe(12) // snaps album item 13 to album lead 12
  expect(firstUnreadMessageId(list, 14)).toBeUndefined()
  // When older history isn't loaded (`atStart: false`) and the slice starts after `unreadAfterId`,
  // don't falsely mark the slice's first message as the oldest unread message.
  expect(firstUnreadMessageId(list, 5, false)).toBeUndefined()
  expect(firstUnreadMessageId(list, 5, true)).toBe(10)
  expect(firstUnreadMessageId(list, 0, false)).toBe(10)
})

test("detached unread history replaces stale cache and ignores live newMessage gaps until re-attached", () => {
  const s = initialTelegramState()
  reduce(s, { type: "chat", chat: chat(1, "5") })
  reduce(s, { type: "history", chatId: 1, messages: [msg(1), msg(2)], reachedStart: true })
  reduce(s, { type: "history", chatId: 1, messages: [msg(50), msg(51)], detached: true, replace: true })
  expect(s.messages[1]!.map((m) => m.id)).toEqual([50, 51])
  expect(s.historyStart[1]).toBeUndefined()
  expect(s.historyDetached[1]).toBe(true)

  // Live incoming message updates sidebar lastMessage without creating a gap in the detached window.
  reduce(s, { type: "newMessage", message: msg(90) })
  expect(s.messages[1]!.map((m) => m.id)).toEqual([50, 51])
  expect(s.chats[1]!.lastMessage?.id).toBe(90)

  // Re-attaching at the bottom resumes live newMessage appends.
  reduce(s, { type: "history", chatId: 1, messages: [msg(90)], detached: false })
  expect(s.historyDetached[1]).toBeUndefined()
  reduce(s, { type: "newMessage", message: msg(91) })
  expect(s.messages[1]!.map((m) => m.id)).toEqual([50, 51, 90, 91])
})