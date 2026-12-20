import { batch } from "solid-js"
import { createStore, produce, reconcile } from "solid-js/store"
import type { Logger } from "../log"
import type { ChatId, ChatListRef, ChatProfile, Message, FileInfo, FormattedText, MessageActions, MessageId, OutgoingMedia, SharedMediaTab, TelegramEvent, TelegramService } from "../telegram/types"
import { findMessage, initialTelegramState, listKey, messageKey, reduce } from "./reducer"
import { chatsInList } from "./selectors"

export interface ViewState {
  list: ChatListRef
  selectedChatId?: ChatId
  topicId?: number
}

const HISTORY_PAGE = 50
const CHAT_PAGE = 100

const describe = (e: unknown) => (e instanceof Error ? e.message : String(e))

/**
 * The app's single store. Telegram state changes only through `reduce(event)`;
 * actions call the TelegramService and feed results back in as events.
 */
export interface StoreOptions {
  /** Media cache limit; trimmed once after login. 0 = no limit (docs/PLAN.md, Q16). */
  cacheLimitMb?: number
}

export function createAppStore(telegram: TelegramService, log: Logger, opts: StoreOptions = {}) {
  const [tg, setTg] = createStore(initialTelegramState())
  const [view, setView] = createStore<ViewState>({ list: { kind: "main" } })
  const requested = new Set<number>()
  // Requests in flight, so scrolling doesn't fire the same page twice.
  const loadingLists = new Set<string>()
  const loadingHistory = new Map<string, Promise<void>>()
  const historyKey = (id: number) => view.topicId ? messageKey(id, view.topicId) : String(id)
  // Messages already reported to TDLib's viewMessages while a chat/topic stays open.
  const viewed = new Map<string, Set<MessageId>>()
  const openPromises = new Map<ChatId, Promise<void>>()
  const fetching = new Set<string>()

  const clearViewed = (chatId: ChatId) => {
    const prefix = `${chatId}:`
    viewed.delete(String(chatId))
    for (const key of viewed.keys()) if (key.startsWith(prefix)) viewed.delete(key)
  }

  const resetSession = () => {
    requested.clear()
    loadingLists.clear()
    loadingHistory.clear()
    viewed.clear()
    openPromises.clear()
    fetching.clear()
    batch(() => {
      setTg(reconcile({ ...initialTelegramState(), auth: tg.auth, connection: tg.connection, errors: [...tg.errors] }))
      setView(reconcile({ list: { kind: "main" } }))
    })
  }

  const dispatch = (event: TelegramEvent) => {
    if (event.type === "error") log.warn("telegram error:", event.message)
    const wasReady = tg.auth.kind === "ready"
    setTg(produce((s) => reduce(s, event)))
    if (event.type === "auth" && wasReady && event.state.kind !== "ready") resetSession()
    if (event.type === "auth" && event.state.kind === "ready") {
      void actions.loadInitialChats()
      if (opts.cacheLimitMb) void attempt("trim the media cache", () => telegram.trimCache(opts.cacheLimitMb! * 1024 * 1024))
    }
  }

  const attempt = async (what: string, fn: () => Promise<unknown>) => {
    try {
      await fn()
    } catch (e) {
      log.error(`${what} failed`, e)
      dispatch({ type: "error", message: `Couldn't ${what}: ${describe(e)}` })
    }
  }

  /** Login steps report their error to the login screen instead of a toast. Resolves to the error, if any. */
  const authStep = async (what: string, fn: () => Promise<unknown>): Promise<string | undefined> => {
    try {
      await fn()
      return undefined
    } catch (e) {
      log.warn(`${what} failed:`, describe(e))
      return describe(e)
    }
  }

  const actions = {
    async start() {
      await attempt("start Telegram", () => telegram.start(dispatch))
    },

    requestQrLogin: () => authStep("QR login", () => telegram.requestQrLogin()),
    cancelQrLogin: () => authStep("leaving QR login", () => telegram.cancelQrLogin()),
    submitPhone: (phone: string) => authStep("phone number", () => telegram.submitPhone(phone.replace(/[^\d+]/g, ""))),
    submitCode: (code: string) => authStep("login code", () => telegram.submitCode(code.replace(/\D/g, ""))),
    submitPassword: (password: string) => authStep("password", () => telegram.submitPassword(password)),
    register: (first: string, last: string) => authStep("sign up", () => telegram.register(first.trim(), last.trim())),
    logOut: () => attempt("log out", () => telegram.logOut()),

    async loadInitialChats() {
      await Promise.all([actions.loadMoreChats({ kind: "main" }), actions.loadMoreChats({ kind: "archive" })])
      if (view.selectedChatId === undefined) {
        const first = chatsInList(tg, view.list)[0]
        if (first) await actions.selectChat(first.id)
      }
    },

    /** Load the next page of a chat list, unless it's complete or already loading. */
    async loadMoreChats(list: ChatListRef) {
      const key = listKey(list)
      if (tg.listsComplete[key] || loadingLists.has(key)) return
      loadingLists.add(key)
      await attempt("load chats", async () => {
        if (!(await telegram.loadChats(list, CHAT_PAGE))) dispatch({ type: "chatListEnd", list })
      })
      loadingLists.delete(key)
    },

    /** Show another list (a folder, the archive, or all chats) in the sidebar. */
    selectList(list: ChatListRef) {
      // reconcile replaces the object; a plain set would merge and keep a stale folder `id`.
      setView("list", reconcile(list))
      void actions.loadMoreChats(list)
    },

    async selectChat(chatId: ChatId) {
      const previous = view.selectedChatId
      if (previous === chatId) return
      if (previous !== undefined) {
        clearViewed(previous)
        openPromises.delete(previous)
      }
      batch(() => {
        setView("topicId", undefined)
        setView("selectedChatId", chatId)
      })
      if (previous !== undefined) void attempt("close chat", () => telegram.closeChat(previous))
      const open = attempt("open chat", () => telegram.openChat(chatId))
      openPromises.set(chatId, open)
      await open
      if (view.selectedChatId !== chatId) return
      if (tg.chats[chatId]?.isForum) await actions.refreshTopics(chatId)
      else await actions.loadOlder(chatId, !!tg.messages[chatId])
    },

    async refreshTopics(chatId: number) {
      await attempt("load topics", async () => {
        dispatch({ type: "topics", chatId, topics: await telegram.topics(chatId) })
      })
    },

    async selectTopic(id?: number) {
      const chatId = view.selectedChatId
      if (chatId === undefined) return
      clearViewed(chatId)
      setView("topicId", id)
      if (id === undefined) await actions.refreshTopics(chatId)
      else await actions.loadOlder(chatId, true)
    },

    activeMessages(): Message[] {
      if (view.selectedChatId === undefined) return []
      const all = tg.messages[view.selectedChatId] ?? []
      return view.topicId === undefined ? all : all.filter(m => m.topicId === view.topicId)
    },

    atStart: (chatId: number) => !!tg.historyStart[historyKey(chatId)],
    isLoadingOlder: (chatId: number) => loadingHistory.has(historyKey(chatId)),
    loadOlder(chatId: ChatId, latest = false): Promise<void> {
      const key = historyKey(chatId)
      const pending = loadingHistory.get(key)
      if (pending) return pending
      const topic = view.topicId
      if (view.selectedChatId !== chatId || (tg.chats[chatId]?.isForum && !topic) || (!latest && tg.historyStart[key])) return Promise.resolve()
      const oldest = latest ? 0 : actions.activeMessages()[0]?.id ?? 0
      const task = attempt("load messages", async () => {
        const page = await telegram.getHistory(chatId, oldest, HISTORY_PAGE, topic)
        const older = oldest === 0 ? page : page.filter(m => m.id < oldest)
        dispatch({ type: "history", chatId, messages: older, reachedStart: !older.length, topicId: topic })
      }).finally(() => loadingHistory.delete(key))
      loadingHistory.set(key, task)
      return task
    },

    async loadUntil(chatId: ChatId, messageId: MessageId, maxPages = 40): Promise<boolean> {
      const key = historyKey(chatId)
      for (let page = 0; page <= maxPages; page++) {
        if (chatId !== view.selectedChatId || key !== historyKey(chatId)) return false
        const messages = actions.activeMessages()
        if (messages.some(m => m.id === messageId)) return true
        if (tg.historyStart[key] || page === maxPages || (messages[0]?.id ?? Infinity) < messageId) break
        const before = messages.length
        await actions.loadOlder(chatId)
        if (actions.activeMessages().length === before) break
      }
      return false
    },

    async botCommands(chatId: ChatId) {
      try { return await telegram.botCommands(chatId) } catch { return [] }
    },
    async reactions(m: Message) {
      try { return await telegram.reactions(m) } catch { return [] }
    },
    react(m: Message, emoji: string) {
      const current = findMessage(tg, m.chatId, m.id) ?? m
      const chosen = current.reactions?.some(r => r.emoji === emoji && r.chosen)
      return attempt("change reaction", () => telegram.react(current, emoji, !!chosen))
    },
    vote: (m: Message, ids: number[]) => attempt("vote", () => telegram.vote(m, ids)),
    async callback(m: Message, data: string) {
      try { return await telegram.callback(m, data) }
      catch { dispatch({ type: "error", message: "The bot didn't respond" }) }
    },
    async searchMessages(query: string, chatId?: number, offset?: string) {
      try { return await telegram.searchMessages(query, chatId, offset) }
      catch { return undefined }
    },
    /**
     * Report visible non-pending messages to TDLib (each once per open chat/topic).
     * TDLib requires `viewMessages` on already-read and outgoing messages too: in groups
     * and channels it only polls reactions and view counts for recently viewed messages.
     */
    markViewed(chatId: ChatId, messageIds: MessageId[]) {
      const chat = tg.chats[chatId]
      if (!chat) return
      const topicId = view.topicId
      if (chat.isForum && topicId === undefined) return
      const list = tg.messages[chatId]
      if (!list) return
      const key = historyKey(chatId)
      let seen = viewed.get(key)
      const fresh = messageIds.filter((id) => !seen?.has(id) && list.some((m) => m.id === id && !m.pending && !m.failed))
      if (fresh.length === 0) return
      if (!seen) viewed.set(key, (seen = new Set()))
      for (const id of fresh) seen.add(id)
      const pendingOpen = openPromises.get(chatId)
      void attempt("mark messages as read", async () => {
        if (pendingOpen) await pendingOpen
        if (view.selectedChatId !== chatId || view.topicId !== topicId) return
        await telegram.viewMessages(chatId, fresh, topicId)
      })
    },

    moveSelection(delta: number) {
      const chats = chatsInList(tg, view.list)
      if (chats.length === 0) return
      const i = chats.findIndex((c) => c.id === view.selectedChatId)
      const next = chats[i < 0 ? 0 : Math.max(0, Math.min(chats.length - 1, i + delta))]
      if (next) void actions.selectChat(next.id)
    },

    /** Send markdown text to the open chat, optionally as a reply. */
    async send(text: string, replyTo?: MessageId) {
      const chatId = view.selectedChatId
      const trimmed = text.trim()
      if (chatId === undefined || !trimmed) return
      await attempt("send the message", () => telegram.sendText(chatId, trimmed, replyTo, view.topicId))
    },

    /** Send one or more attachments to the open chat, with an optional markdown caption and reply. */
    async sendMedia(items: OutgoingMedia[], caption?: string, replyTo?: MessageId) {
      const chatId = view.selectedChatId
      if (chatId === undefined || items.length === 0) return
      await attempt("send the attachment", () => telegram.sendMedia(chatId, items, caption, replyTo, view.topicId))
    },

    async editMessage(chatId: ChatId, messageId: MessageId, text: string) {
      if (!text.trim()) return
      await attempt("edit the message", () => telegram.editText(chatId, messageId, text.trim()))
    },

    async deleteMessages(chatId: ChatId, messageIds: MessageId[], forEveryone: boolean) {
      await attempt("delete the message", () => telegram.deleteMessages(chatId, messageIds, forEveryone))
    },

    async forwardMessages(fromChatId: ChatId, messageIds: MessageId[], toChatId: ChatId) {
      await attempt("forward the message", () => telegram.forwardMessages(toChatId, fromChatId, messageIds))
    },

    /** Save the composer's text as the chat's draft, if it changed. */
    async saveDraft(chatId: ChatId, text: string, replyTo?: MessageId, topicId?: number) {
      const chat = tg.chats[chatId]
      if (!chat) return
      if (chat.isForum && !topicId) return
      const draft = topicId ? tg.topics[chatId]?.find(t => t.id === topicId)?.draft : chat.draft
      const saved = draft ? telegram.toMarkdown(draft.text) : ""
      if (saved === text && draft?.replyTo === replyTo) return
      await attempt("save the draft", () => telegram.setDraft(chatId, text, replyTo, topicId))
    },

    toMarkdown: (text: FormattedText) => telegram.toMarkdown(text),

    /** Fetch a message that isn't in the loaded history (a reply's target), once. */
    loadMessage(chatId: ChatId, messageId: MessageId) {
      const key = messageKey(chatId, messageId)
      if (findMessage(tg, chatId, messageId) || fetching.has(key)) return
      fetching.add(key)
      telegram
        .getMessage(chatId, messageId)
        .then((message) => dispatch({ type: "messageLoaded", message }))
        .catch((e) => log.warn("couldn't load replied message", describe(e)))
    },

    async messageActions(chatId: ChatId, messageId: MessageId): Promise<MessageActions | undefined> {
      try {
        return await telegram.messageActions(chatId, messageId)
      } catch (e) {
        log.warn("message actions failed", describe(e))
        return undefined
      }
    },

    async messageLink(chatId: ChatId, messageId: MessageId): Promise<string | undefined> {
      try {
        return await telegram.messageLink(chatId, messageId)
      } catch (e) {
        dispatch({ type: "error", message: `Couldn't get a link: ${describe(e)}` })
        return undefined
      }
    },

    async searchChats(query: string): Promise<ChatId[]> {
      try {
        return await telegram.searchChats(query)
      } catch (e) {
        log.warn("search failed", describe(e))
        return []
      }
    },

    /** Fetch recent messages for a non-marking chat preview (does not call openChat or viewMessages). */
    async previewChat(chatId: ChatId): Promise<Message[]> {
      try {
        return await telegram.getHistory(chatId, 0, 25)
      } catch (e) {
        log.warn("preview failed", describe(e))
        return tg.messages[chatId] ?? []
      }
    },

    pinChat(chatId: ChatId, list: ChatListRef, pinned: boolean) {
      return attempt(pinned ? "pin chat" : "unpin chat", () => telegram.pinChat(chatId, list, pinned))
    },

    archiveChat(chatId: ChatId, archived: boolean) {
      return attempt(archived ? "archive chat" : "unarchive chat", () => telegram.archiveChat(chatId, archived))
    },

    markChatRead(chatId: ChatId, read: boolean) {
      const last = tg.chats[chatId]?.lastMessage?.id
      return attempt(read ? "mark chat as read" : "mark chat as unread", () => telegram.markChatRead(chatId, read, last))
    },

    muteChat(chatId: ChatId, muted: boolean) {
      return attempt(muted ? "mute chat" : "unmute chat", () => telegram.muteChat(chatId, muted))
    },

    leaveChat(chatId: ChatId) {
      return attempt("leave chat", () => telegram.leaveChat(chatId))
    },

    async chatProfile(chatId: ChatId): Promise<ChatProfile | undefined> {
      try {
        return await telegram.getChatProfile(chatId)
      } catch (e) {
        log.warn("profile load failed", describe(e))
        return undefined
      }
    },

    async userProfile(userId: number): Promise<ChatProfile | undefined> {
      try {
        return await telegram.getUserProfile(userId)
      } catch (e) {
        log.warn("user profile load failed", describe(e))
        return undefined
      }
    },

    async sharedMedia(chatId: ChatId, tab: SharedMediaTab): Promise<Message[]> {
      try {
        return await telegram.getSharedMedia(chatId, tab)
      } catch (e) {
        log.warn("shared media load failed", describe(e))
        return []
      }
    },

    /**
     * Download a file in the background, once (avatars, photos and GIFs on screen).
     * Progress arrives as `file` events. Higher `priority` (1–32) goes first.
     */
    downloadFile(fileId: number, priority = 1) {
      if (requested.has(fileId) || tg.files[fileId]?.done) return
      requested.add(fileId)
      void attempt("download a file", () => telegram.downloadFile(fileId, { priority }))
    },

    /** The file on disk, downloading it first (top priority) if needed. Undefined if that failed or was cancelled. */
    async fetchFile(fileId: number): Promise<FileInfo | undefined> {
      const known = tg.files[fileId]
      if (known?.done && known.path) return known
      requested.add(fileId)
      try {
        const file = await telegram.downloadFile(fileId, { priority: 32, wait: true })
        return file?.done && file.path ? file : undefined
      } catch (e) {
        requested.delete(fileId)
        if (!/cancel/i.test(describe(e))) dispatch({ type: "error", message: `Couldn't download the file: ${describe(e)}` })
        return undefined
      }
    },

    async cancelDownload(fileId: number) {
      requested.delete(fileId)
      await attempt("cancel the download", () => telegram.cancelDownload(fileId))
    },


    /** Remove and return errors waiting to be shown. */
    takeErrors(): string[] {
      if (tg.errors.length === 0) return []
      const errors = [...tg.errors]
      batch(() => setTg("errors", []))
      return errors
    },
  }

  return { tg, view, actions, dispatch }
}

export type AppStore = ReturnType<typeof createAppStore>
