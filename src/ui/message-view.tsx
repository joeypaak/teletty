import { For } from "solid-js"
import { displayName } from "../state/selectors"
import type { AppStore } from "../state/store"
import type { Message } from "../telegram/types"
import { useTheme } from "./theme"

const time = (unix: number) => new Date(unix * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })

function body(m: Message): string {
  const c = m.content
  if (c.kind === "text") return c.text.text
  return c.caption?.text ? `[${c.label}] ${c.caption.text}` : `[${c.label}]`
}

export function MessageView(props: { store: AppStore }) {
  const theme = useTheme()
  const { tg, view } = props.store
  const chat = () => (view.selectedChatId === undefined ? undefined : tg.chats[view.selectedChatId])
  const messages = () => (view.selectedChatId === undefined ? [] : (tg.messages[view.selectedChatId] ?? []))

  return (
    <scrollbox
      title={` ${chat()?.title ?? "No chat selected"} `}
      border
      borderStyle="rounded"
      borderColor={theme().border}
      flexGrow={1}
      stickyScroll
      stickyStart="bottom"
    >
      <For each={messages()}>
        {(m) => (
          <box flexDirection="column" paddingLeft={1} paddingRight={1} marginBottom={1}>
            <text fg={m.outgoing ? theme().outgoing : theme().accent}>
              {displayName(tg, m.sender)}
              <span style={{ fg: theme().muted }}>{`  ${time(m.date)}${m.pending ? " · sending…" : ""}`}</span>
            </text>
            <text fg={theme().text}>{body(m)}</text>
          </box>
        )}
      </For>
    </scrollbox>
  )
}