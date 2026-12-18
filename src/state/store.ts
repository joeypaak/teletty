import { createStore, produce } from "solid-js/store"
import type { Chat, ChatSource, Message } from "../telegram"

export type Pane = "chats" | "composer"

export interface AppState {
  status: "connecting" | "ready" | "error"
  error?: string
  account: string
  chats: Chat[]
  selectedChatId?: number
  messages: Record<number, Message[]>
  focus: Pane
}

/** Single app-wide store. All Telegram I/O goes through these actions. */
export function createAppStore(source: ChatSource) {
  const [state, setState] = createStore<AppState>({
    status: "connecting",
    account: source.label,
    chats: [],
    messages: {},
    focus: "chats",
  })

  const fail = (e: unknown) => setState({ status: "error", error: e instanceof Error ? e.message : String(e) })

  const append = (m: Message) =>
    setState(
      produce((s) => {
        const list = (s.messages[m.chatId] ??= [])
        if (!list.some((x) => x.id === m.id)) list.push(m)
        const chat = s.chats.find((c) => c.id === m.chatId)
        if (chat) {
          chat.lastMessage = m.text
          if (!m.outgoing && s.selectedChatId !== m.chatId) chat.unreadCount++
        }
      }),
    )

  const actions = {
    async init() {
      try {
        await source.connect()
        source.onMessage(append)
        const chats = await source.listChats()
        setState({ status: "ready", account: source.label, chats })
        if (chats[0]) await actions.selectChat(chats[0].id)
      } catch (e) {
        fail(e)
      }
    },

    async selectChat(chatId: number) {
      setState("selectedChatId", chatId)
      setState("chats", (c) => c.id === chatId, "unreadCount", 0)
      if (state.messages[chatId]) return
      try {
        setState("messages", chatId, await source.getHistory(chatId))
      } catch (e) {
        fail(e)
      }
    },

    moveSelection(delta: number) {
      const i = state.chats.findIndex((c) => c.id === state.selectedChatId)
      const next = state.chats[Math.max(0, Math.min(state.chats.length - 1, i + delta))]
      if (next && next.id !== state.selectedChatId) void actions.selectChat(next.id)
    },

    async send(text: string) {
      const chatId = state.selectedChatId
      if (chatId === undefined || !text.trim()) return
      try {
        append(await source.sendText(chatId, text.trim()))
      } catch (e) {
        fail(e)
      }
    },

    setFocus(focus: Pane) {
      setState("focus", focus)
    },
  }

  return { state, actions }
}

export type AppStore = ReturnType<typeof createAppStore>