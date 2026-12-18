import { batch } from "solid-js"
import { createStore, produce } from "solid-js/store"
import type { Logger } from "../log"
import type { ChatId, ChatListRef, TelegramEvent, TelegramService } from "../telegram/types"
import { initialTelegramState, reduce } from "./reducer"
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

  const actions = {
    async start() {
      await attempt("start Telegram", () => telegram.start(dispatch))
    },

    async loadInitialChats() {
      await attempt("load chats", () => Promise.all([telegram.loadChats({ kind: "main" }, CHAT_PAGE), telegram.loadChats({ kind: "archive" }, CHAT_PAGE)]))
      if (view.selectedChatId === undefined) {
        const first = chatsInList(tg, view.list)[0]
        if (first) await actions.selectChat(first.id)
      }
    },

    async selectChat(chatId: ChatId) {
      const previous = view.selectedChatId
      if (previous === chatId) return
      setView("selectedChatId", chatId)
      if (previous !== undefined) void attempt("close chat", () => telegram.closeChat(previous))
      await attempt("open chat", () => telegram.openChat(chatId))
      if (!tg.messages[chatId]) {
        await attempt("load messages", async () => {
          const messages = await telegram.getHistory(chatId, 0, HISTORY_PAGE)
          dispatch({ type: "history", chatId, messages })
        })
      }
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