import { batch } from "solid-js"
import { createStore, produce, reconcile } from "solid-js/store"
import type { Logger } from "../log"
import type { ChatId, ChatListRef, FileInfo, FormattedText, MessageActions, MessageId, TelegramEvent, TelegramService } from "../telegram/types"
import { findMessage, initialTelegramState, listKey, messageKey, reduce } from "./reducer"
import { chatsInList } from "./selectors"

export interface ViewState {
  list: ChatListRef
  selectedChatId?: ChatId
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
  const loadingHistory = new Set<ChatId>()
  // Highest message id already reported as viewed, per chat.
  const viewedUpTo = new Map<ChatId, MessageId>()
  const fetching = new Set<string>()

  const dispatch = (event: TelegramEvent) => {
    if (event.type === "error") log.warn("telegram error:", event.message)
    setTg(produce((s) => reduce(s, event)))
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
      setView("selectedChatId", chatId)
      if (previous !== undefined) void attempt("close chat", () => telegram.closeChat(previous))
      await attempt("open chat", () => telegram.openChat(chatId))
      if (!tg.messages[chatId]) await actions.loadOlder(chatId)
    },

    /** Load the page of history before the oldest loaded message. */
    async loadOlder(chatId: ChatId) {
      if (tg.historyStart[chatId] || loadingHistory.has(chatId)) return
      loadingHistory.add(chatId)
      await attempt("load messages", async () => {
        const oldest = tg.messages[chatId]?.[0]?.id ?? 0
        const page = await telegram.getHistory(chatId, oldest, HISTORY_PAGE)
        const older = oldest === 0 ? page : page.filter((m) => m.id < oldest)
        dispatch({ type: "history", chatId, messages: older, reachedStart: older.length === 0 })
      })
      loadingHistory.delete(chatId)
    },

    isLoadingOlder: (chatId: ChatId) => loadingHistory.has(chatId),

    /**
     * Load older pages until `messageId` is in the history (to jump to a replied-to message).
     * Gives up at the start of the chat or after `maxPages`. True if it's loaded.
     */
    async loadUntil(chatId: ChatId, messageId: MessageId, maxPages = 40): Promise<boolean> {
      const has = () => !!tg.messages[chatId]?.some((m) => m.id === messageId)
      for (let page = 0; !has() && !tg.historyStart[chatId] && page < maxPages; page++) {
        if (loadingHistory.has(chatId)) await new Promise((r) => setTimeout(r, 20))
        else await actions.loadOlder(chatId)
      }
      return has()
    },

    /** Report messages on screen. Only unread incoming ones are sent, each once. */
    markViewed(chatId: ChatId, messageIds: MessageId[]) {
      const chat = tg.chats[chatId]
      if (!chat) return
      const after = Math.max(chat.lastReadInboxId, viewedUpTo.get(chatId) ?? 0)
      const fresh = messageIds.filter((id) => id > after && tg.messages[chatId]?.some((m) => m.id === id && !m.outgoing && !m.pending))
      if (fresh.length === 0) return
      viewedUpTo.set(chatId, Math.max(...fresh))
      void attempt("mark messages as read", () => telegram.viewMessages(chatId, fresh))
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
      await attempt("send the message", () => telegram.sendText(chatId, trimmed, replyTo))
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
    async saveDraft(chatId: ChatId, text: string, replyTo?: MessageId) {
      const chat = tg.chats[chatId]
      if (!chat) return
      const saved = chat.draft ? telegram.toMarkdown(chat.draft.text) : ""
      if (saved === text && chat.draft?.replyTo === replyTo) return
      await attempt("save the draft", () => telegram.setDraft(chatId, text, replyTo))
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
