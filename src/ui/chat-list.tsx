import { For, Show } from "solid-js"
import { chatsInList, previewText } from "../state/selectors"
import type { AppStore } from "../state/store"
import { useTheme } from "./theme"

export function ChatList(props: { store: AppStore; width: number }) {
  const theme = useTheme()
  const { tg, view, actions } = props.store
  const chats = () => chatsInList(tg, view.list)

  return (
    <box title=" Chats " border borderStyle="rounded" borderColor={theme().border} width={props.width} flexShrink={0}>
      <scrollbox flexGrow={1}>
        <For each={chats()}>
          {(chat) => {
            const selected = () => chat.id === view.selectedChatId
            const fg = () => (selected() ? theme().selectedText : theme().text)
            return (
              <box
                flexDirection="column"
                paddingLeft={1}
                paddingRight={1}
                backgroundColor={selected() ? theme().selectedBg : undefined}
                onMouseDown={() => void actions.selectChat(chat.id)}
              >
                <box flexDirection="row">
                  <text fg={fg()} flexGrow={1} flexShrink={1} wrapMode="none">
                    {chat.kind === "secret" ? `🔒 ${chat.title}` : chat.title}
                  </text>
                  <Show when={chat.unreadCount > 0}>
                    <text fg={theme().unreadBadgeText} bg={theme().unreadBadge} flexShrink={0}>{` ${chat.unreadCount} `}</text>
                  </Show>
                </box>
                <text fg={selected() ? theme().selectedText : theme().muted} wrapMode="none">
                  {previewText(chat) || " "}
                </text>
              </box>
            )
          }}
        </For>
      </scrollbox>
    </box>
  )
}