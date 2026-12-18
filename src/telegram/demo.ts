import type { Chat, ChatListRef, ChatId, Message, MessageId, TelegramEvent, TelegramService, User } from "./types"

const ME = 1
const now = () => Math.floor(Date.now() / 1000)

const users: User[] = [
  { id: ME, firstName: "You", lastName: "" },
  { id: 2, firstName: "Alice", lastName: "Morse", username: "alice" },
  { id: 3, firstName: "Bob", lastName: "", username: "bob" },
]

function text(id: MessageId, chatId: ChatId, from: number, s: string, minutesAgo: number): Message {
  return {
    id,
    chatId,
    sender: { kind: "user", id: from },
    date: now() - minutesAgo * 60,
    outgoing: from === ME,
    content: { kind: "text", text: { text: s, entities: [] } },
  }
}

const main: ChatListRef = { kind: "main" }
const archive: ChatListRef = { kind: "archive" }
const personal: ChatListRef = { kind: "folder", id: 1 }

function chat(id: ChatId, title: string, kind: Chat["kind"], order: number, lists: ChatListRef[], unreadCount = 0): Chat {
  return {
    id,
    kind,
    title,
    unreadCount,
    lastReadInboxId: 0,
    isForum: false,
    positions: lists.map((list) => ({ list, order: String(order), isPinned: false })),
  }
}

/**
 * Offline backend with canned data, for `--demo` and tests.
 * Emits the same event stream a real backend would.
 */
export class DemoService implements TelegramService {
  private emit: (event: TelegramEvent) => void = () => {}
  private nextId = 1000
  private history = new Map<ChatId, Message[]>([
    [10, [text(1, 10, ME, "Note to self: name it teletty.", 90)]],
    [
      11,
      [
        text(2, 11, 2, "Is it true you're reading Telegram in a terminal now?", 12),
        text(3, 11, 2, "Very 1870s of you.", 11),
      ],
    ],
    [12, [text(4, 12, 3, "TDLib baseline is in.", 5)]],
    [13, [text(5, 13, 3, "Old news from the archive.", 60 * 24 * 30)]],
  ])

  private chats: Chat[] = [
    chat(10, "Saved Messages", "private", 300, [main]),
    chat(11, "Alice", "private", 200, [main, personal], 2),
    chat(12, "teletty dev", "supergroup", 100, [main]),
    chat(13, "Old Channel", "channel", 50, [archive]),
  ]

  async start(emit: (event: TelegramEvent) => void) {
    this.emit = emit
    emit({ type: "auth", state: { kind: "ready" } })
    emit({ type: "connection", state: "ready" })
    for (const user of users) emit({ type: "user", user })
    emit({ type: "me", userId: ME })
    emit({ type: "folders", folders: [{ id: 1, title: "Personal" }] })
  }

  // The demo account is always logged in.
  async requestQrLogin() {}
  async submitPhone() {}
  async submitCode() {}
  async submitPassword() {}
  async register() {}

  async loadChats() {
    for (const c of this.chats) {
      this.emit({ type: "chat", chat: { ...c, lastMessage: this.history.get(c.id)?.at(-1) } })
    }
  }

  async getHistory(chatId: ChatId, fromMessageId: MessageId, limit: number) {
    const all = this.history.get(chatId) ?? []
    const older = fromMessageId === 0 ? all : all.filter((m) => m.id < fromMessageId)
    return older.slice(-limit)
  }

  async sendText(chatId: ChatId, s: string) {
    const message = text(this.nextId++, chatId, ME, s, 0)
    this.history.set(chatId, [...(this.history.get(chatId) ?? []), message])
    this.emit({ type: "newMessage", message })
  }

  async downloadFile() {}
  async openChat() {}
  async closeChat() {}
  async close() {}
}