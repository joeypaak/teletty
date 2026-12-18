import { For, Show } from "solid-js"
import type { AppStore } from "../state/store"
import { theme } from "../theme"

export function ChatList(props: { store: AppStore }) {
  const state = props.store.state
  return (
    <box
      title=" Chats "
      border
      borderStyle="rounded"
      borderColor={state.focus === "chats" ? theme.borderFocused : theme.border}
      width={30}
      flexDirection="column"
    >
      <For each={state.chats}>
        {(chat) => {
          const selected = () => chat.id === state.selectedChatId
          return (
            <box flexDirection="row" paddingLeft={1} paddingRight={1} backgroundColor={selected() ? theme.selectedBg : undefined}>
              <text fg={theme.text} flexGrow={1} wrapMode="none">
                {chat.title}
              </text>
              <Show when={chat.unreadCount > 0}>
                <text fg={theme.unread}>{` ${chat.unreadCount}`}</text>
              </Show>
            </box>
          )
        }}
      </For>
    </box>
  )
}