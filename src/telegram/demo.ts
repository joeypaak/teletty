import type { AuthState, Chat, ChatId, ChatListRef, FormattedText, Message, MessageId, TelegramEvent, TelegramService, TextEntity, User } from "./types"

const ME = 1
const now = () => Math.floor(Date.now() / 1000)

const users: User[] = [
  { id: ME, firstName: "You", lastName: "" },
  { id: 2, firstName: "Alice", lastName: "Morse", username: "alice" },
  { id: 3, firstName: "Bob", lastName: "", username: "bob" },
]

function message(id: MessageId, chatId: ChatId, from: number, text: FormattedText, minutesAgo: number): Message {
  return {
    id,
    chatId,
    sender: { kind: "user", id: from },
    date: now() - Math.round(minutesAgo * 60),
    outgoing: from === ME,
    content: { kind: "text", text },
  }
}

const plain = (s: string): FormattedText => ({ text: s, entities: [] })
const text = (id: MessageId, chatId: ChatId, from: number, s: string, minutesAgo: number) => message(id, chatId, from, plain(s), minutesAgo)

/** Build formatted text from pieces, so offsets are computed rather than hand-counted. */
function rich(...parts: (string | [string, TextEntity["type"]])[]): FormattedText {
  let s = ""
  const entities: TextEntity[] = []
  for (const p of parts) {
    if (typeof p === "string") s += p
    else {
      entities.push({ offset: s.length, length: p[0].length, type: p[1] })
      s += p[0]
    }
  }
  return { text: s, entities }
}

const main: ChatListRef = { kind: "main" }
const archive: ChatListRef = { kind: "archive" }
const personal: ChatListRef = { kind: "folder", id: 1 }

function chat(id: ChatId, title: string, kind: Chat["kind"], order: number, lists: ChatListRef[], lastReadInboxId = 1_000_000): Chat {
  return {
    id,
    kind,
    title,
    unreadCount: 0,
    lastReadInboxId,
    isForum: false,
    positions: lists.map((list) => ({ list, order: String(order), isPinned: false })),
  }
}

const buildLog = [
  "Pushed the keymap table.",
  "CI is green on macOS.",
  "Linux runner needs libc++, fixing.",
  "Fixed.",
  "Toasts stack nicely now.",
  "Can we get the divider draggable?",
  "On it.",
  "Draggable divider is in.",
]

export interface DemoOptions {
  /** Start logged out, to walk through the login screens. */
  loggedOut?: boolean
  /** Two-step verification password; asked for after the code or QR scan. */
  password?: string
}

/** The code the demo "sends" to your phone. */
export const DEMO_CODE = "12345"

/**
 * Offline backend with canned data, for `--demo` and tests.
 * Emits the same event stream a real backend would.
 */
export class DemoService implements TelegramService {
  private emit: (event: TelegramEvent) => void = () => {}
  private auth: AuthState
  private nextId = 1000
  private history: Map<ChatId, Message[]>
  private chats: Chat[]

  constructor(private opts: DemoOptions = {}) {
    this.auth = opts.loggedOut ? { kind: "waitPhone" } : { kind: "ready" }
    // A long group history, so scrolling up loads older pages.
    const dev: Message[] = Array.from({ length: 120 }, (_, i) => text(100 + i, 12, i % 3 === 0 ? ME : 3, `#${i + 1} ${buildLog[i % buildLog.length]}`, 600 - i * 4.5))
    dev.push(
      message(
        220,
        12,
        3,
        rich(
          "Formatted text works: ",
          ["bold", { kind: "bold" }],
          ", ",
          ["italic", { kind: "italic" }],
          ", ",
          ["underline", { kind: "underline" }],
          ", ",
          ["struck", { kind: "strikethrough" }],
          ", ",
          ["inline code", { kind: "code" }],
          ", a ",
          ["secret spoiler", { kind: "spoiler" }],
          " and ",
          ["a link", { kind: "textUrl", url: "https://github.com/anomalyco/opentui" }],
          ".\n",
          ["bun check\nbun test", { kind: "pre", language: "sh" }],
          "\n",
          ["Quotes get a bar.", { kind: "blockquote" }],
        ),
        6,
      ),
      text(221, 12, 3, "TDLib baseline is in.", 5),
    )
    this.history = new Map<ChatId, Message[]>([
      [10, [text(1, 10, ME, "Note to self: name it teletty.", 90)]],
      [
        11,
        [
          text(2, 11, 2, "Is it true you're reading Telegram in a terminal now?", 12),
          text(3, 11, 2, "Very 1870s of you.", 11),
        ],
      ],
      [12, dev],
      [13, [text(5, 13, 3, "Old news from the archive.", 60 * 24 * 30)]],
      [14, [text(6, 14, 2, "Next book: Snow Crash.", 60 * 24 * 3)]],
    ])
    this.chats = [
      chat(10, "Saved Messages", "private", 300, [main]),
      chat(11, "Alice", "private", 200, [main, personal], 0),
      chat(12, "teletty dev", "supergroup", 100, [main]),
      chat(13, "Old Channel", "channel", 50, [archive]),
      chat(14, "Book club", "group", 40, [archive], 0),
    ]
    for (const c of this.chats) c.unreadCount = this.unreadIn(c)
  }

  private unreadIn(c: Chat) {
    return (this.history.get(c.id) ?? []).filter((m) => !m.outgoing && m.id > c.lastReadInboxId).length
  }

  private emitUnreadChats() {
    for (const list of [main, archive, personal]) {
      const count = this.chats.filter((c) => c.unreadCount > 0 && c.positions.some((p) => p.list.kind === list.kind && (list.kind !== "folder" || (p.list.kind === "folder" && p.list.id === list.id)))).length
      this.emit({ type: "unreadChats", list, count })
    }
  }

  private setAuth(state: AuthState) {
    this.auth = state
    this.emit({ type: "auth", state })
  }

  async start(emit: (event: TelegramEvent) => void) {
    this.emit = emit
    emit({ type: "connection", state: "ready" })
    if (this.auth.kind === "ready") this.loggedIn()
    else this.setAuth(this.auth)
  }

  private loggedIn() {
    for (const user of users) this.emit({ type: "user", user })
    this.emit({ type: "me", userId: ME })
    this.emit({ type: "folders", folders: [{ id: 1, title: "Personal" }] })
    this.setAuth({ kind: "ready" })
  }

  private afterCode() {
    if (this.opts.password) this.setAuth({ kind: "waitPassword", hint: "the usual" })
    else this.loggedIn()
  }

  async requestQrLogin() {
    this.setAuth({ kind: "waitQr", link: "tg://login?token=ZGVtby10b2tlbi1mb3ItdGVsZXR0eQ" })
  }

  async cancelQrLogin() {
    this.setAuth({ kind: "waitPhone" })
  }

  /** Demo only: pretend a phone scanned the QR code. */
  scanQr() {
    if (this.auth.kind === "waitQr") this.afterCode()
  }

  async submitPhone(phone: string) {
    if (phone.replace(/\D/g, "").length < 6) throw new Error("PHONE_NUMBER_INVALID")
    this.setAuth({ kind: "waitCode", phone, via: "app" })
  }

  async submitCode(code: string) {
    if (code !== DEMO_CODE) throw new Error("PHONE_CODE_INVALID")
    this.afterCode()
  }

  async submitPassword(password: string) {
    if (password !== this.opts.password) throw new Error("PASSWORD_HASH_INVALID")
    this.loggedIn()
  }

  async register() {
    this.loggedIn()
  }

  async loadChats() {
    for (const c of this.chats) {
      this.emit({ type: "chat", chat: { ...c, lastMessage: this.history.get(c.id)?.at(-1) } })
    }
    this.emitUnreadChats()
    return false // everything is loaded at once
  }

  async getHistory(chatId: ChatId, fromMessageId: MessageId, limit: number) {
    const all = this.history.get(chatId) ?? []
    const older = fromMessageId === 0 ? all : all.filter((m) => m.id < fromMessageId)
    return older.slice(-limit)
  }

  async viewMessages(chatId: ChatId, messageIds: MessageId[]) {
    const c = this.chats.find((x) => x.id === chatId)
    if (!c || messageIds.length === 0) return
    c.lastReadInboxId = Math.max(c.lastReadInboxId, ...messageIds)
    c.unreadCount = this.unreadIn(c)
    this.emit({ type: "chatPatch", chatId, patch: { unreadCount: c.unreadCount, lastReadInboxId: c.lastReadInboxId } })
    this.emitUnreadChats()
  }

  async sendText(chatId: ChatId, s: string) {
    const m = text(this.nextId++, chatId, ME, s, 0)
    this.history.set(chatId, [...(this.history.get(chatId) ?? []), m])
    this.emit({ type: "newMessage", message: m })
  }

  async downloadFile() {}
  async openChat() {}
  async closeChat() {}
  async close() {}
}
