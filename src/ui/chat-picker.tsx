import { useBindings } from "@opentui/keymap/solid"
import { createEffect, createMemo, createSignal, For, on, Show, type Accessor } from "solid-js"
import { chatsInList } from "../state/selectors"
import type { AppStore } from "../state/store"
import type { Chat, ChatId } from "../telegram/types"
import { Avatar, type AvatarDisplay } from "./avatar"
import { chatSubtitle, ellipsize } from "./format"
import { useTheme } from "./theme"

const MAX_RESULTS = 8

/**
 * Chats matching `query`: your chats by title at once, then Telegram's answer (contacts,
 * public @usernames) appended. Answers to older queries are dropped. Empty query: recent chats.
 */
export function createChatSearch(store: AppStore, query: Accessor<string>, limit = MAX_RESULTS): Accessor<Chat[]> {
  const { tg } = store
  const [remote, setRemote] = createSignal<ChatId[]>([])
  let seq = 0
  createEffect(
    on(query, (q) => {
      const mine = ++seq
      setRemote([])
      if (!q.trim()) return
      void store.actions.searchChats(q).then((ids) => {
        if (mine === seq) setRemote(ids)
      })
    }),
  )
  return createMemo((): Chat[] => {
    const q = query().trim().replace(/^@/, "").toLowerCase()
    const recent = chatsInList(tg, { kind: "main" })
    if (!q) return recent.slice(0, limit)
    const out = recent.filter((c) => c.title.toLowerCase().includes(q))
    for (const id of remote()) {
      const c = tg.chats[id]
      if (c && !out.some((o) => o.id === id)) out.push(c)
    }
    return out.slice(0, limit)
  })
}

/**
 * Type to find a chat: your chats match instantly by title, then Telegram adds contacts
 * and public @usernames. ↑/↓ or hover to highlight, Enter or click to pick.
 * Used by Ctrl+K search and by Forward.
 */
export function ChatPicker(props: { store: AppStore; avatars: AvatarDisplay; width: number; placeholder: string; onPick: (chatId: ChatId) => void }) {
  const theme = useTheme()
  const { tg } = props.store
  const [query, setQuery] = createSignal("")
  const [active, setActive] = createSignal(0)
  const results = createChatSearch(props.store, query)
  createEffect(on(query, () => setActive(0)))

  const pick = (i: number) => {
    const c = results()[i]
    if (c) props.onPick(c.id)
  }
  const move = (d: number) => setActive((a) => Math.max(0, Math.min(results().length - 1, a + d)))
  useBindings(() => ({
    commands: [
      { name: "picker.up", run: () => move(-1) },
      { name: "picker.down", run: () => move(1) },
    ],
    bindings: [
      { key: "up", cmd: "picker.up" },
      { key: "down", cmd: "picker.down" },
    ],
  }))

  return (
    <box flexDirection="column" gap={1}>
      <box backgroundColor={theme().input} paddingLeft={1} paddingRight={1}>
        <input
          focused
          placeholder={props.placeholder}
          backgroundColor={theme().input}
          focusedBackgroundColor={theme().input}
          textColor={theme().text}
          focusedTextColor={theme().text}
          placeholderColor={theme().faint}
          cursorColor={theme().accent}
          onInput={setQuery}
          onSubmit={() => pick(active())}
        />
      </box>
      <box flexDirection="column">
        <Show when={results().length > 0} fallback={<text fg={theme().faint}>{query().trim() ? "Nothing found" : "No chats yet"}</text>}>
          <For each={results()}>
            {(c, i) => (
              <box
                flexDirection="row"
                gap={1}
                paddingLeft={1}
                paddingRight={1}
                backgroundColor={active() === i() ? theme().selectedBg : undefined}
                onMouseOver={() => setActive(i())}
                onMouseUp={() => pick(i())}
              >
                <Show when={props.avatars !== "off"}>
                  <Avatar id={c.id} title={c.title} photo={c.photo} tg={tg} display={props.avatars} onNeedFile={props.store.actions.downloadFile} />
                </Show>
                <box flexDirection="column" flexGrow={1} minWidth={0}>
                  <text fg={active() === i() ? theme().selectedText : theme().text} wrapMode="none">
                    {ellipsize(c.title, props.width - 10)}
                  </text>
                  <text fg={active() === i() ? theme().selectedMuted : theme().muted}>{c.positions.length ? chatSubtitle(c) : `${chatSubtitle(c)} · not joined`}</text>
                </box>
              </box>
            )}
          </For>
        </Show>
      </box>
    </box>
  )
}
