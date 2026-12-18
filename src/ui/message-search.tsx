import { useBindings } from "@opentui/keymap/solid"
import { bindingsFor, type CommandName } from "./keys"
import { createEffect, createSignal, onCleanup, Show } from "solid-js"
import { useTerminalDimensions } from "@opentui/solid"
import type { AppStore } from "../state/store"
import { displayName, messagePreview } from "../state/selectors"
import type { Message } from "../telegram/types"
import { ellipsize, listTime } from "./format"
import { Menu, type MenuItem } from "./menu"
import { useTheme } from "./theme"

export function MessageSearch(props: { store: AppStore; keys: Record<CommandName, string[]>; chatId?: number; pick: (m: Message) => void }) {
  const theme = useTheme()
  const dims = useTerminalDimensions()
  const [chatId, setChatId] = createSignal(props.chatId)
  useBindings(() => ({
    commands: [
      { name: "search.chat", run: () => setChatId(props.store.view.selectedChatId) },
      { name: "search.all", run: () => setChatId(undefined) },
    ],
    bindings: bindingsFor(props.keys, ["search.chat", "search.all"]),
  }))
  const [query, setQuery] = createSignal("")
  const [hits, setHits] = createSignal<Message[]>([])
  const [next, setNext] = createSignal<string>()
  const [status, setStatus] = createSignal("")
  let generation = 0
  const search = async (q: string, token: number, scope: number | undefined, offset?: string) => {
    setStatus("Searching…")
    const page = await props.store.actions.searchMessages(q, scope, offset)
    if (token !== generation) return
    if (!page) return setStatus("Search failed. Try again.")
    setHits(old => offset ? old.concat(page.messages) : page.messages)
    setNext(page.next !== offset ? page.next : undefined)
    setStatus(hits().length || next() ? "" : "No messages found")
  }
  createEffect(() => {
    const scope = chatId()
    const q = query().trim()
    const token = ++generation
    setHits([])
    setNext(undefined)
    setStatus("")
    if (!q) return
    const timer = setTimeout(() => void search(q, token, scope), 180)
    onCleanup(() => { clearTimeout(timer); generation++ })
  })
  const rows = (): MenuItem[] => {
    const out: MenuItem[] = hits().map(m => {
      const name = chatId() !== undefined ? displayName(props.store.tg, m.sender) : props.store.tg.chats[m.chatId]?.title ?? "Chat"
      return {
        label: ellipsize(`${name} · ${messagePreview(m)}`, Math.min(54, dims().width - 24)),
        hint: listTime(m.date), run: () => props.pick(m),
      }
    })
    if (next() && status() !== "Searching…") out.push({ label: "More results…", run: () => { void search(query().trim(), generation, chatId(), next()) } })
    return out
  }
  return (
    <box gap={1}>
      <Show when={props.store.view.selectedChatId !== undefined}>
        <box flexDirection="row" gap={3}>
          <text fg={chatId() === undefined ? theme().muted : theme().accent} onMouseDown={() => setChatId(props.store.view.selectedChatId)}>This chat</text>
          <text fg={chatId() === undefined ? theme().accent : theme().muted} onMouseDown={() => setChatId(undefined)}>All chats</text>
        </box>
      </Show>
      <input focused placeholder="Search message text" onInput={setQuery} backgroundColor={theme().input}
        focusedBackgroundColor={theme().input} focusedTextColor={theme().text} cursorColor={theme().accent} placeholderColor={theme().faint} />
      <Show when={hits().length || next()}><Menu items={rows()} onClose={() => {}} /></Show>
      <Show when={status()}><text fg={theme().muted}>{status()}</text></Show>
    </box>
  )
}