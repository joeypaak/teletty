import type { Chat, ChatSource, Message } from "./types"

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000)

/** Offline source with canned data. Used when no credentials are configured, and in tests. */
export class DemoSource implements ChatSource {
  readonly label = "demo"
  private nextId = 1000
  private handlers = new Set<(message: Message) => void>()

  private chats: Chat[] = [
    { id: 1, title: "Saved Messages", unreadCount: 0 },
    { id: 2, title: "Alice", unreadCount: 2 },
    { id: 3, title: "teletty dev", unreadCount: 0 },
  ]

  private messages = new Map<number, Message[]>([
    [1, [{ id: 1, chatId: 1, senderName: "You", text: "Note to self: name it teletty.", date: minutesAgo(90), outgoing: true }]],
    [
      2,
      [
        { id: 2, chatId: 2, senderName: "Alice", text: "Is it true you're reading Telegram in a terminal now?", date: minutesAgo(12), outgoing: false },
        { id: 3, chatId: 2, senderName: "Alice", text: "Very 1870s of you.", date: minutesAgo(11), outgoing: false },
      ],
    ],
    [3, [{ id: 4, chatId: 3, senderName: "Bob", text: "OpenTUI + mtcute baseline is in.", date: minutesAgo(5), outgoing: false }]],
  ])

  async connect() {}

  async listChats() {
    return this.chats.map((c) => ({ ...c, lastMessage: this.messages.get(c.id)?.at(-1)?.text }))
  }

  async getHistory(chatId: number) {
    return [...(this.messages.get(chatId) ?? [])]
  }

  async sendText(chatId: number, text: string) {
    const message: Message = { id: this.nextId++, chatId, senderName: "You", text, date: new Date(), outgoing: true }
    this.messages.set(chatId, [...(this.messages.get(chatId) ?? []), message])
    return message
  }

  onMessage(handler: (message: Message) => void) {
    this.handlers.add(handler)
    return () => void this.handlers.delete(handler)
  }

  async close() {
    this.handlers.clear()
  }
}