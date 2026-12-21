import { basename, join } from "node:path"
import { findDemoAssetsDir } from "../config/assets"
import { messagePreview } from "../state/selectors"
import { detectUrls, parseMarkdown, toMarkdown } from "./text"
import type { Sticker, StickerItem, StickerPanel, StickerSet, Topic, AuthState, Chat, ChatId, ChatListRef, ChatProfile, FileInfo, FormattedText, Media, Message, MessageActions, MessageId, OutgoingMedia, ProfileMember, ProfilePhoto, SharedMediaTab, TelegramEvent, TelegramService, TextEntity, User, UserId } from "./types"

/** Original media made for the demo with ffmpeg's generators (fractals, cellular automata). */
const assetDir = findDemoAssetsDir({ moduleUrl: import.meta.url })

/** Demo files by TDLib-style id. The video "downloads" slowly, to show progress. */
const demoFiles: Record<number, { name: string; slow?: boolean }> = {
  901: { name: "mandelbrot.jpg" },
  902: { name: "mandelbrot.jpg" },
  903: { name: "life.jpg" },
  904: { name: "rule110.jpg" },
  905: { name: "gradient.jpg" },
  906: { name: "life-thumb.jpg" },
  907: { name: "life.mp4" },
  908: { name: "zoom-thumb.jpg" },
  909: { name: "zoom.mp4", slow: true },
  910: { name: "teletty-roadmap.md" },
  911: { name: "voice.ogg" },
  912: { name: "heart.webp" },
  913: { name: "sticker-fractal.webp" },
  914: { name: "sticker-spectrum.webp" },
  915: { name: "sticker-flower.webp" },
  916: { name: "sticker-ripple.webp" },
  917: { name: "sticker-ring.webp" },
  918: { name: "sticker-rule30.webp" },
  919: { name: "sticker-rule110.webp" },
  920: { name: "sticker-life.webp" },
}
const fileSize = (id: number) => Bun.file(join(assetDir, demoFiles[id]!.name)).size
const remote = (id: number) => ({ id, size: fileSize(id) })
const pic = (id: number, width: number, height: number) => ({ file: remote(id), width, height })

/** Demo sticker sets, drawn with ffmpeg's generators. "Automata" starts out not installed. */
const demoSets: { id: string; title: string; name: string; stickers: [file: number, emoji: string, keyword: string][] }[] = [
  {
    id: "1001", title: "Shapes", name: "TelettyShapes",
    stickers: [[912, "❤️", "heart"], [913, "🌀", "fractal"], [914, "🌈", "rainbow"], [915, "🌸", "flower"], [916, "🎯", "target"], [917, "💍", "ring"]],
  },
  {
    id: "1002", title: "Automata", name: "TelettyAutomata",
    stickers: [[918, "🤖", "robot"], [919, "🧩", "puzzle"], [920, "🌱", "life"]],
  },
]
function demoSticker(file: number): StickerItem {
  const set = demoSets.find((s) => s.stickers.some(([f]) => f === file))!
  const size = file === 912 ? 128 : 256
  return { format: "webp", file: remote(file), width: size, height: size, emoji: set.stickers.find(([f]) => f === file)![1], setId: set.id }
}
const stickerContent = (file: number): Message["content"] => {
  const { emoji, ...sticker } = demoSticker(file)
  return { kind: "sticker", emoji, sticker }
}

function media(id: MessageId, chatId: ChatId, from: number, m: Media, minutesAgo: number, caption?: string, albumId?: string): Message {
  const msg = message(id, chatId, from, plain(""), minutesAgo)
  msg.content = caption ? { kind: "media", media: m, caption: plain(caption) } : { kind: "media", media: m }
  if (albumId) msg.albumId = albumId
  return msg
}

/** The "Photo club" group: one of each kind of media. */
function photoClub(): Message[] {
  const photo = (file: number, w: number, h: number): Media => ({ kind: "photo", file: remote(file), preview: pic(file, w, h), width: w, height: h })
  return [
    { ...text(299, 15, 3, "", 55), content: stickerContent(919) },
    media(300, 15, 3, { ...photo(902, 800, 500), preview: pic(901, 800, 500) }, 50, "Seahorse valley, rendered with ffmpeg."),
    media(301, 15, 2, photo(903, 640, 640), 40, "Three wallpaper ideas for the bubble view.", "a1"),
    media(302, 15, 2, photo(904, 640, 480), 40, undefined, "a1"),
    media(303, 15, 2, photo(905, 640, 800), 40, undefined, "a1"),
    media(304, 15, ME, { kind: "animation", file: remote(907), preview: pic(906, 320, 200), width: 320, height: 200, duration: 3, fileName: "life.mp4", mimeType: "video/mp4" }, 30),
    media(305, 15, 3, { kind: "video", file: remote(909), preview: pic(908, 480, 270), width: 480, height: 270, duration: 4, fileName: "zoom.mp4", mimeType: "video/mp4" }, 20, "Zooming in."),
    media(306, 15, 2, { kind: "document", file: remote(910), fileName: "teletty-roadmap.md", mimeType: "text/markdown" }, 15),
    media(307, 15, 3, { kind: "voice", file: remote(911), duration: 3, mimeType: "audio/ogg" }, 12),
    { ...text(308, 15, 2, "", 10), content: stickerContent(912) },
    media(309, 15, 3, { ...photo(905, 640, 800), spoiler: true }, 8, "Guess the colors."),
  ]
}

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

function chat(
  id: ChatId,
  title: string,
  kind: Chat["kind"],
  order: number,
  lists: ChatListRef[],
  lastReadInboxId = 1_000_000,
  lastReadOutboxId = 0,
  userId?: UserId,
): Chat {
  return {
    id,
    kind,
    title,
    unreadCount: 0,
    lastReadInboxId,
    lastReadOutboxId,
    ...(userId !== undefined ? { userId } : {}),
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
    // Senders come in runs (you, Bob, Bob, Alice, Alice…) so consecutive messages group together.
    const dev: Message[] = Array.from({ length: 120 }, (_, i) => text(100 + i, 12, [ME, 3, 3, 2, 2][i % 5]!, `#${i + 1} ${buildLog[i % buildLog.length]}`, 600 - i * 4.5))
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
      { ...text(221, 12, 3, "TDLib baseline is in.", 5), replyTo: { chatId: 12, messageId: 104 } },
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
      [14, [{ ...text(6, 14, 2, "Next book: Snow Crash.", 60 * 24 * 3), forwardedFrom: { kind: "chat", chatId: 13 } }]],
      [15, photoClub()],
      [16, [
        { ...text(400, 16, 2, "Welcome to the workshop!", 80), topicId: 1, reactions: [{ emoji: "👍", chosen: false, count: 2 }] },
        { ...text(401, 16, 3, "", 70), topicId: 1, content: { kind: "poll", poll: {
          question: plain("Which day works best?"), total: 3, anonymous: true, multiple: false, revote: true, closed: false, quiz: false,
          options: ["Saturday", "Sunday"].map((text,i) => ({ text, count: i+1, chosen: false })),
        } } },
        { ...text(402, 16, 3, "Build assistant", 60), topicId: 1, buttons: [[
          { text: "Check build", kind: "callback", data: "YnVpbGQ=" },
          { text: "Docs", kind: "url", url: "https://opentui.com/" },
        ]] },
        { ...text(403, 16, 2, "Wallpaper sketches", 45), topicId: 2 },
      ]],
    ])
    this.chats = [
      chat(10, "Saved Messages", "private", 300, [main], 1_000_000, 0, ME),
      chat(11, "Alice", "private", 200, [main, personal], 0, 0, 2),
      chat(12, "teletty dev", "supergroup", 100, [main], 1_000_000, 215),
      chat(15, "Photo club", "supergroup", 90, [main], 1_000_000, 304),
      { ...chat(16, "Workshop", "supergroup", 80, [main]), isForum: true },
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

  async logOut() {
    this.setAuth({ kind: "waitPhone" })
  }

  async loadChats() {
    for (const c of this.chats) {
      this.emit({ type: "chat", chat: { ...c, lastMessage: this.history.get(c.id)?.at(-1) } })
    }
    this.emitUnreadChats()
    return false // everything is loaded at once
  }

  private forum: Topic[] = [
    { id: 1, name: "General", unread: 0, lastReadOutboxId: 0, closed: false },
    { id: 2, name: "Design", unread: 0, lastReadOutboxId: 0, closed: false },
  ]

  async topics() { return structuredClone(this.forum) }

  async botCommands(chatId: number) {
    return chatId === 16 ? [
      { command: "/build@workshopbot", description: "Check the build" },
      { command: "/docs@workshopbot", description: "Project documentation" },
    ] : []
  }

  async reactions() { return ["👍", "❤️", "🔥", "🎉", "👀", "👏", "😁", "🤔", "💯", "🤩", "🤝", "⚡"] }

  async react(m: Message, emoji: string, remove: boolean) {
    const source = await this.getMessage(m.chatId, m.id)
    const old = source.reactions ?? []
    const count = (old.find(r => r.emoji === emoji)?.count ?? 0) + (remove ? -1 : 1)
    const reactions = old.filter(r => r.emoji !== emoji)
    if (count > 0) reactions.push({ emoji, count, chosen: !remove })
    this.emit({ type: "reactions", chatId: m.chatId, messageId: m.id, reactions })
    this.history.set(m.chatId, this.history.get(m.chatId)!.map(x => x.id === m.id ? { ...x, reactions } : x))
  }

  async vote(m: Message, ids: number[]) {
    const source = await this.getMessage(m.chatId, m.id)
    if (source.content.kind !== "poll") return
    const p = source.content.poll
    const options = p.options.map((o, i) => ({
      ...o, chosen: ids.includes(i), count: o.count + Number(ids.includes(i)) - Number(o.chosen),
    }))
    const total = p.total + Number(ids.length > 0) - Number(p.options.some(o => o.chosen))
    const content = { kind: "poll" as const, poll: { ...p, options, total } }
    this.history.set(m.chatId, this.history.get(m.chatId)!.map(x => x.id === m.id ? { ...x, content } : x))
    this.emit({ type: "messageContent", chatId: m.chatId, messageId: m.id, content })
  }

  async callback(_m: Message, _data: string) { return { text: "Build passed" } }

  async searchMessages(query: string, chatId?: number, offset = "") {
    const hits = [...this.history.values()].flat()
      .filter(m => (chatId === undefined || m.chatId === chatId) && messagePreview(m).toLowerCase().includes(query.toLowerCase()))
      .sort((a,b) => b.date - a.date)
    const start = Number(offset)
    return { messages: hits.slice(start, start + 30), next: hits.length > start + 30 ? String(start + 30) : undefined }
  }
  async getHistory(chatId: ChatId, fromMessageId: MessageId, limit: number, topicId?: number) {
    const all = (this.history.get(chatId) ?? []).filter(m => !topicId || m.topicId === topicId)
    const older = fromMessageId === 0 ? all : all.filter((m) => m.id < fromMessageId)
    return older.slice(-limit)
  }

  async getHistoryNewer(chatId: ChatId, afterMessageId: MessageId, limit: number, topicId?: number) {
    const all = (this.history.get(chatId) ?? []).filter((m) => !topicId || m.topicId === topicId)
    const newer = all.filter((m) => m.id > afterMessageId)
    return { messages: newer.slice(0, limit), reachedEnd: newer.length <= limit }
  }

  /** Demo/tests: mark incoming messages after `lastReadInboxId` as unread in a chat or forum topic. */
  setUnread(chatId: ChatId, lastReadInboxId: MessageId, topicId?: number) {
    const c = this.chats.find((x) => x.id === chatId)
    if (!c) return
    if (topicId !== undefined) {
      const topic = this.forum.find((t) => t.id === topicId)
      if (!topic) return
      topic.lastReadInboxId = lastReadInboxId
      topic.unread = (this.history.get(chatId) ?? []).filter((m) => m.topicId === topicId && !m.outgoing && m.id > lastReadInboxId).length
      this.emit({ type: "topicPatch", chatId, topicId, patch: { lastReadInboxId: topic.lastReadInboxId, unread: topic.unread } })
      return
    }
    c.lastReadInboxId = lastReadInboxId
    c.unreadCount = this.unreadIn(c)
    this.emit({ type: "chatPatch", chatId, patch: { lastReadInboxId: c.lastReadInboxId, unreadCount: c.unreadCount } })
    this.emitUnreadChats()
  }

  async viewMessages(chatId: ChatId, messageIds: MessageId[], topicId?: number) {
    const c = this.chats.find((x) => x.id === chatId)
    if (!c || messageIds.length === 0) return
    if (topicId !== undefined) {
      const topic = this.forum.find((t) => t.id === topicId)
      if (topic) {
        topic.lastReadInboxId = Math.max(topic.lastReadInboxId ?? 0, ...messageIds)
        topic.unread = (this.history.get(chatId) ?? []).filter((m) => m.topicId === topicId && !m.outgoing && m.id > topic.lastReadInboxId!).length
        this.emit({ type: "topicPatch", chatId, topicId, patch: { lastReadInboxId: topic.lastReadInboxId, unread: topic.unread } })
      }
      return
    }
    c.lastReadInboxId = Math.max(c.lastReadInboxId, ...messageIds)
    c.unreadCount = this.unreadIn(c)
    this.emit({ type: "chatPatch", chatId, patch: { unreadCount: c.unreadCount, lastReadInboxId: c.lastReadInboxId } })
    this.emitUnreadChats()
  }

  /** Demo/tests: pretend the other party read outgoing messages up to `messageId` (default: latest). */
  markOutboxRead(chatId: ChatId, messageId?: MessageId, topicId?: number) {
    const c = this.chats.find((x) => x.id === chatId)
    if (!c) return
    const msgs = (this.history.get(chatId) ?? []).filter((m) => !topicId || m.topicId === topicId)
    const target = messageId ?? msgs.at(-1)?.id ?? 0
    if (topicId !== undefined) {
      const topic = this.forum.find((t) => t.id === topicId)
      if (!topic) return
      topic.lastReadOutboxId = Math.max(topic.lastReadOutboxId ?? 0, target)
      this.emit({ type: "topicPatch", chatId, topicId, patch: { lastReadOutboxId: topic.lastReadOutboxId } })
      return
    }
    c.lastReadOutboxId = Math.max(c.lastReadOutboxId, target)
    this.emit({ type: "chatPatch", chatId, patch: { lastReadOutboxId: c.lastReadOutboxId } })
  }

  private add(m: Message) {
    this.history.set(m.chatId, [...(this.history.get(m.chatId) ?? []), m])
    this.emit({ type: "newMessage", message: m })
  }

  private find(chatId: ChatId, id: MessageId) {
    return this.history.get(chatId)?.find((m) => m.id === id)
  }

  private nextFileId = 1000
  private nextAlbumId = 2
  private localFiles = new Map<number, string>()

  /** Text starting with "/fail" fails to send, to show how failures look. */
  async sendText(chatId: ChatId, s: string, replyTo?: MessageId, topicId?: number) {
    const m = message(this.nextId++, chatId, ME, detectUrls(parseMarkdown(s)), 0)
    m.topicId = topicId
    if (replyTo) m.replyTo = { chatId, messageId: replyTo }
    if (s.startsWith("/fail")) {
      this.emit({ type: "messageFailed", oldId: m.id, message: { ...m, failed: "Demo: this message was made to fail" } })
      return
    }
    this.add(m)
    await this.setDraft(chatId, "", undefined, topicId)
  }

  private installedSets = new Set(["1001"])
  private favoriteStickers: number[] = []
  private recentStickers: number[] = [912]

  private demoSet(id: string): StickerSet {
    const s = demoSets.find((x) => x.id === id)
    if (!s) throw new Error("STICKERSET_INVALID")
    const stickers = s.stickers.map(([f]) => demoSticker(f))
    return { id: s.id, title: s.title, name: s.name, installed: this.installedSets.has(s.id), count: stickers.length, cover: stickers[0], stickers }
  }

  async stickerPanel(): Promise<StickerPanel> {
    return {
      favorites: this.favoriteStickers.map(demoSticker),
      recent: this.recentStickers.map(demoSticker),
      sets: demoSets.filter((s) => this.installedSets.has(s.id)).map((s) => {
        const { stickers: _, ...info } = this.demoSet(s.id)
        return info
      }),
    }
  }

  async stickerSet(setId: string) {
    return this.demoSet(setId)
  }

  /** Emoji or a keyword prefix; installed sets first, like TDLib's getStickers. */
  async searchStickers(query: string) {
    const q = query.trim().toLowerCase()
    if (!q) return []
    const sets = [...demoSets].sort((a, b) => Number(this.installedSets.has(b.id)) - Number(this.installedSets.has(a.id)))
    return sets.flatMap((s) => s.stickers.filter(([, emoji, word]) => emoji.includes(q) || word.startsWith(q)).map(([f]) => demoSticker(f)))
  }

  async sendSticker(chatId: ChatId, sticker: StickerItem, replyTo?: MessageId, topicId?: number) {
    const m = message(this.nextId++, chatId, ME, plain(""), 0)
    const { emoji, ...rest } = sticker
    m.content = { kind: "sticker", emoji, sticker: rest }
    m.topicId = topicId
    if (replyTo) m.replyTo = { chatId, messageId: replyTo }
    this.add(m)
    this.recentStickers = [sticker.file.id, ...this.recentStickers.filter((f) => f !== sticker.file.id)].slice(0, 20)
  }

  async installStickerSet(setId: string, installed: boolean) {
    this.demoSet(setId)
    if (installed) this.installedSets.add(setId)
    else this.installedSets.delete(setId)
  }

  async setFavoriteSticker(sticker: Sticker, favorite: boolean) {
    const rest = this.favoriteStickers.filter((f) => f !== sticker.file.id)
    this.favoriteStickers = favorite ? [sticker.file.id, ...rest] : rest
  }

  async removeRecentSticker(sticker: Sticker) {
    this.recentStickers = this.recentStickers.filter((f) => f !== sticker.file.id)
  }

  async sendMedia(chatId: ChatId, items: OutgoingMedia[], caption?: string, replyTo?: MessageId, topicId?: number) {
    if (items.length === 0) return
    const visualAlbum = items.length > 1 && items.length <= 10 && items.every((i) => i.kind === "photo" || i.kind === "video")
    const docAlbum = items.length > 1 && items.length <= 10 && items.every((i) => i.kind === "document")
    const albumId = visualAlbum || docAlbum ? `a${this.nextAlbumId++}` : undefined
    const parsedCaption = caption?.trim() ? detectUrls(parseMarkdown(caption.trim())) : undefined

    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx]!
      const fileId = this.nextFileId++
      const size = Bun.file(item.path).size
      this.localFiles.set(fileId, item.path)
      const fileInfo: FileInfo = { id: fileId, path: item.path, done: true, size, downloaded: size }
      this.emit({ type: "file", file: fileInfo })
      const ref = { id: fileId, size }
      const fileName = basename(item.path)
      const w = item.width ?? 640
      const h = item.height ?? 480
      let mediaItem: Media
      if (item.kind === "photo") {
        mediaItem = { kind: "photo", file: ref, preview: { file: ref, width: w, height: h }, width: w, height: h, spoiler: item.spoiler }
      } else if (item.kind === "video") {
        mediaItem = { kind: "video", file: ref, width: w, height: h, duration: 0, fileName, spoiler: item.spoiler }
      } else if (item.kind === "animation") {
        mediaItem = { kind: "animation", file: ref, width: w, height: h, duration: 0, fileName, spoiler: item.spoiler }
      } else {
        mediaItem = { kind: "document", file: ref, fileName }
      }
      const m = message(this.nextId++, chatId, ME, plain(""), 0)
      m.content = idx === 0 && parsedCaption ? { kind: "media", media: mediaItem, caption: parsedCaption } : { kind: "media", media: mediaItem }
      m.topicId = topicId
      if (idx === 0 && replyTo) m.replyTo = { chatId, messageId: replyTo }
      if (albumId) m.albumId = albumId
      this.add(m)
    }
    await this.setDraft(chatId, "", undefined, topicId)
  }

  async editText(chatId: ChatId, messageId: MessageId, s: string) {
    const m = this.find(chatId, messageId)
    if (!m || !m.outgoing) throw new Error("MESSAGE_EDIT_FORBIDDEN")
    m.content = { kind: "text", text: detectUrls(parseMarkdown(s)) }
    m.editDate = now()
    this.emit({ type: "messageContent", chatId, messageId, content: m.content })
    this.emit({ type: "messageEdited", chatId, messageId, editDate: m.editDate })
  }

  async deleteMessages(chatId: ChatId, messageIds: MessageId[]) {
    this.history.set(chatId, (this.history.get(chatId) ?? []).filter((m) => !messageIds.includes(m.id)))
    this.emit({ type: "messagesDeleted", chatId, messageIds })
  }

  async forwardMessages(toChatId: ChatId, fromChatId: ChatId, messageIds: MessageId[]) {
    const from = this.chats.find((c) => c.id === fromChatId)
    for (const id of messageIds) {
      const original = this.find(fromChatId, id)
      if (!original) continue
      const origin = original.forwardedFrom ?? (from?.kind === "channel" ? { kind: "chat" as const, chatId: fromChatId } : original.sender.kind === "user" ? { kind: "user" as const, userId: original.sender.id } : { kind: "chat" as const, chatId: original.sender.id })
      this.add({ ...message(this.nextId++, toChatId, ME, { text: "", entities: [] }, 0), content: original.content, forwardedFrom: origin })
    }
  }

  async setDraft(chatId: ChatId, s: string, replyTo?: MessageId, topicId?: number) {
    const draft = s || replyTo ? { text: parseMarkdown(s), ...(replyTo ? { replyTo } : {}) } : undefined
    if (topicId) {
      this.forum = this.forum.map(t => t.id === topicId ? { ...t, draft } : t)
      this.emit({ type: "topics", chatId, topics: await this.topics() })
    } else this.emit({ type: "chatPatch", chatId, patch: { draft } })
  }

  async getMessage(chatId: ChatId, messageId: MessageId) {
    const m = this.find(chatId, messageId)
    if (!m) throw new Error("Message not found")
    return m
  }

  async messageActions(chatId: ChatId, messageId: MessageId): Promise<MessageActions> {
    const m = await this.getMessage(chatId, messageId)
    const kind = this.chats.find((c) => c.id === chatId)?.kind
    return {
      canSave: true,
      canReply: true,
      canEdit: m.outgoing && m.content.kind === "text",
      canDeleteForSelf: kind === "private" || kind === "group",
      canDeleteForAll: m.outgoing || kind === "supergroup",
      canForward: true,
      canGetLink: kind === "supergroup" || kind === "channel",
    }
  }

  async messageLink(chatId: ChatId, messageId: MessageId) {
    return `https://t.me/c/${String(chatId).replace(/^-100/, "")}/${messageId}`
  }

  toMarkdown(ft: FormattedText) {
    return toMarkdown(ft)
  }

  /** Local titles, plus one public channel found "on the server". */
  async searchChats(query: string) {
    const q = query.trim().replace(/^@/, "").toLowerCase()
    if (!q) return []
    const ids = this.chats.filter((c) => c.title.toLowerCase().includes(q)).map((c) => c.id)
    if ("opentui".startsWith(q) && q.length >= 3) {
      const channel = chat(20, "OpenTUI", "channel", 0, [])
      if (!this.chats.some((c) => c.id === 20)) {
        this.chats.push(channel)
        this.history.set(20, [text(30, 20, 3, "OpenTUI 0.9 is out.", 60 * 24)])
      }
      this.emit({ type: "chat", chat: { ...channel, lastMessage: this.history.get(20)?.at(-1) } })
      ids.push(20)
    }
    return ids
  }

  /** Slow downloads in progress: the next step's timer, and how to end the caller's wait. */
  private downloads = new Map<number, { timer: ReturnType<typeof setTimeout>; finish: (f: FileInfo | undefined) => void }>()

  /** Files are on disk already; the video takes about half a second, in steps. */
  async downloadFile(fileId: number, opts: { wait?: boolean } = {}): Promise<FileInfo | undefined> {
    const local = this.localFiles.get(fileId)
    if (local) {
      const size = Bun.file(local).size
      const done: FileInfo = { id: fileId, path: local, done: true, size, downloaded: size }
      this.emit({ type: "file", file: done })
      return done
    }
    const f = demoFiles[fileId]
    if (!f) return undefined
    const path = join(assetDir, f.name)
    const size = fileSize(fileId)
    const done: FileInfo = { id: fileId, path, done: true, size, downloaded: size }
    if (!f.slow) {
      this.emit({ type: "file", file: done })
      return done
    }
    if (this.downloads.has(fileId)) return undefined
    return new Promise((resolve) => {
      const finish = opts.wait ? resolve : () => {}
      const step = (n: number) => {
        if (n === 4) {
          this.downloads.delete(fileId)
          this.emit({ type: "file", file: done })
          return finish(done)
        }
        this.emit({ type: "file", file: { id: fileId, done: false, size, downloaded: Math.round((size * n) / 4), downloading: true } })
        this.downloads.set(fileId, { timer: setTimeout(() => step(n + 1), 120), finish })
      }
      step(0)
      if (!opts.wait) resolve(undefined)
    })
  }

  async cancelDownload(fileId: number) {
    const running = this.downloads.get(fileId)
    if (!running) return
    clearTimeout(running.timer)
    running.finish(undefined)
    this.downloads.delete(fileId)
    this.emit({ type: "file", file: { id: fileId, done: false, size: fileSize(fileId) } })
  }

  async trimCache() {}

  async pinChat(chatId: ChatId, list: ChatListRef, pinned: boolean) {
    const c = this.chats.find((x) => x.id === chatId)
    if (!c) return
    const same = (a: ChatListRef, b: ChatListRef) => a.kind === b.kind && (a.kind !== "folder" || b.kind !== "folder" || a.id === b.id)
    const existing = c.positions.find((p) => same(p.list, list))
    const position = existing ? { ...existing, isPinned: pinned } : { list, order: String(Date.now()), isPinned: pinned }
    c.positions = [...c.positions.filter((p) => !same(p.list, list)), position]
    this.emit({ type: "chatPosition", chatId, position })
  }

  async archiveChat(chatId: ChatId, archived: boolean) {
    const c = this.chats.find((x) => x.id === chatId)
    if (!c) return
    const from: ChatListRef = archived ? { kind: "main" } : { kind: "archive" }
    const to: ChatListRef = archived ? { kind: "archive" } : { kind: "main" }
    const prev = c.positions.find((p) => p.list.kind === from.kind)
    const order = prev?.order || String(Date.now())
    c.positions = [...c.positions.filter((p) => p.list.kind !== "main" && p.list.kind !== "archive"), { list: to, order, isPinned: false }]
    this.emit({ type: "chatPosition", chatId, position: { list: from, order: "0", isPinned: false } })
    this.emit({ type: "chatPosition", chatId, position: { list: to, order, isPinned: false } })
    this.emitUnreadChats()
  }

  async markChatRead(chatId: ChatId, read: boolean, lastMessageId?: MessageId) {
    const c = this.chats.find((x) => x.id === chatId)
    if (!c) return
    if (read) {
      const last = lastMessageId ?? this.history.get(chatId)?.at(-1)?.id ?? c.lastReadInboxId
      c.lastReadInboxId = Math.max(c.lastReadInboxId, last)
      c.unreadCount = 0
      c.markedUnread = false
      this.emit({ type: "chatPatch", chatId, patch: { unreadCount: 0, lastReadInboxId: c.lastReadInboxId, markedUnread: false } })
    } else {
      c.markedUnread = true
      this.emit({ type: "chatPatch", chatId, patch: { markedUnread: true } })
    }
    this.emitUnreadChats()
  }

  async muteChat(chatId: ChatId, muted: boolean) {
    const c = this.chats.find((x) => x.id === chatId)
    if (!c) return
    c.muted = muted
    this.emit({ type: "chatPatch", chatId, patch: { muted } })
  }

  async leaveChat(chatId: ChatId) {
    const c = this.chats.find((x) => x.id === chatId)
    if (!c) return
    const lists = c.positions.map((p) => p.list)
    c.positions = []
    for (const list of lists) this.emit({ type: "chatPosition", chatId, position: { list, order: "0", isPinned: false } })
    this.emitUnreadChats()
  }

  async getUserProfile(userId: number, chatId?: ChatId): Promise<ChatProfile> {
    const u = users.find((x) => x.id === userId)
    const name = u ? [u.firstName, u.lastName].filter(Boolean).join(" ") : `User ${userId}`
    const bios: Record<number, string> = {
      1: "Building teletty — Telegram in the terminal.",
      2: "Telegraph enthusiast & terminal UI tester.",
      3: "Generative art and ffmpeg fractals.",
    }
    const statuses: Record<number, string> = {
      1: "online",
      2: "online",
      3: "last seen within a week",
    }
    const demoPhoto = (id: string, fileId: number, w: number, h: number, daysAgo: number): ProfilePhoto => ({
      id,
      addedDate: now() - daysAgo * 86_400,
      media: { kind: "photo", file: remote(fileId), preview: pic(fileId, w, h), width: w, height: h },
    })
    const userPhotos: Record<number, ProfilePhoto[]> = {
      2: [
        demoPhoto("alice-1", 903, 640, 640, 2),
        demoPhoto("alice-2", 905, 640, 800, 30),
        demoPhoto("alice-3", 902, 800, 500, 90),
      ],
      3: [demoPhoto("bob-1", 904, 640, 480, 14)],
    }
    return {
      chatId,
      userId,
      title: name,
      kind: "private",
      subtitle: statuses[userId] ?? "last seen recently",
      username: u?.username,
      phone: userId === 2 ? "+1 555 010 1870" : undefined,
      bio: bios[userId],
      photo: u?.photo,
      photos: userPhotos[userId],
    }
  }

  async getChatProfile(chatId: ChatId): Promise<ChatProfile> {
    const c = this.chats.find((x) => x.id === chatId)
    if (!c) return { chatId, title: `Chat ${chatId}`, kind: "private", subtitle: "" }
    if (c.kind === "private") {
      const uid = chatId === 10 ? ME : 2
      const p = await this.getUserProfile(uid, chatId)
      return { ...p, title: c.title, photo: c.photo ?? p.photo }
    }
    const demoPhoto = (id: string, fileId: number, w: number, h: number, daysAgo: number): ProfilePhoto => ({
      id,
      addedDate: now() - daysAgo * 86_400,
      media: { kind: "photo", file: remote(fileId), preview: pic(fileId, w, h), width: w, height: h },
    })
    if (c.kind === "channel") {
      return {
        chatId,
        title: c.title,
        kind: "channel",
        subtitle: chatId === 20 ? "1,240 subscribers" : "158 subscribers",
        verified: chatId === 20,
        photo: c.photo,
        bio: chatId === 20 ? "Releases and news for OpenTUI." : "Updates and release notes for the community.",
        username: chatId === 20 ? "opentui" : "oldchannel",
        memberCount: chatId === 20 ? 1240 : 158,
        canLeave: true,
      }
    }
    const members: ProfileMember[] = [
      { userId: 1, name: "You", status: "online", role: "owner" },
      { userId: 2, name: "Alice Morse", status: "online", role: "admin" },
      { userId: 3, name: "Bob", status: "last seen within a week" },
    ]
    const groupPhotos: Record<number, ProfilePhoto[]> = {
      15: [
        demoPhoto("club-1", 902, 800, 500, 5),
        demoPhoto("club-2", 904, 640, 480, 60),
      ],
    }
    return {
      chatId,
      title: c.title,
      kind: c.kind,
      subtitle: `${members.length} members`,
      photo: c.photo,
      photos: groupPhotos[chatId],
      bio: chatId === 15 ? "Sharing terminal-rendered photos, videos and fractals." : "teletty design & engineering discussions.",
      memberCount: members.length,
      members,
      canLeave: true,
    }
  }

  async getSharedMedia(chatId: ChatId, tab: SharedMediaTab): Promise<Message[]> {
    const list = this.history.get(chatId) ?? []
    return list
      .filter((m) => {
        if (tab === "media") return m.content.kind === "media" && (m.content.media.kind === "photo" || m.content.media.kind === "video" || m.content.media.kind === "animation")
        if (tab === "files") return m.content.kind === "media" && (m.content.media.kind === "document" || m.content.media.kind === "audio")
        const ft = m.content.kind === "text" ? m.content.text : m.content.kind === "media" ? m.content.caption : undefined
        return !!ft?.entities.some((e) => e.type.kind === "url" || e.type.kind === "textUrl")
      })
      .reverse()
  }

  async openChat() {}
  async closeChat() {}
  async close() {
    for (const { timer, finish } of this.downloads.values()) {
      clearTimeout(timer)
      finish(undefined)
    }
    this.downloads.clear()
  }
}
