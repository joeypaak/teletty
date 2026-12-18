import { batch } from "solid-js"
import { createStore, produce, reconcile } from "solid-js/store"
import type { Logger } from "../log"
import type { ChatId, ChatListRef, MessageId, TelegramEvent, TelegramService } from "../telegram/types"
import { initialTelegramState, listKey, reduce } from "./reducer"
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
export function createAppStore(telegram: TelegramService, log: Logger) {
  const [tg, setTg] = createStore(initialTelegramState())
  const [view, setView] = createStore<ViewState>({ list: { kind: "main" } })
  const requested = new Set<number>()
  // Requests in flight, so scrolling doesn't fire the same page twice.
  const loadingLists = new Set<string>()
  const loadingHistory = new Set<ChatId>()
  // Highest message id already reported as viewed, per chat.
  const viewedUpTo = new Map<ChatId, MessageId>()

  const dispatch = (event: TelegramEvent) => {
    if (event.type === "error") log.warn("telegram error:", event.message)
    setTg(produce((s) => reduce(s, event)))
    if (event.type === "auth" && event.state.kind === "ready") void actions.loadInitialChats()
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

    async send(text: string) {
      const chatId = view.selectedChatId
      const trimmed = text.trim()
      if (chatId === undefined || !trimmed) return
      await attempt("send the message", () => telegram.sendText(chatId, trimmed))
    },

    /** Download a file once (avatars, later media). Progress arrives as `file` events. */
    downloadFile(fileId: number) {
      if (requested.has(fileId) || tg.files[fileId]?.done) return
      requested.add(fileId)
      void attempt("download a file", () => telegram.downloadFile(fileId))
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
