import { For } from "solid-js"
import type { AppStore } from "../state/store"
import { theme } from "../theme"

const time = (d: Date) => d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })

export function MessageView(props: { store: AppStore }) {
  const state = props.store.state
  const chat = () => state.chats.find((c) => c.id === state.selectedChatId)
  const messages = () => (state.selectedChatId === undefined ? [] : (state.messages[state.selectedChatId] ?? []))

  return (
    <scrollbox
      title={` ${chat()?.title ?? "No chat selected"} `}
      border
      borderStyle="rounded"
      borderColor={theme.border}
      flexGrow={1}
      stickyScroll
      stickyStart="bottom"
    >
      <For each={messages()}>
        {(m) => (
          <box flexDirection="column" paddingLeft={1} paddingRight={1} marginBottom={1}>
            <text fg={m.outgoing ? theme.outgoing : theme.accent}>
              {m.senderName}
              <span style={{ fg: theme.muted }}>{`  ${time(m.date)}`}</span>
            </text>
            <text fg={theme.text}>{m.text}</text>
          </box>
        )}
      </For>
    </scrollbox>
  )
}