import { For, Show } from "solid-js"
import { chatsInList, previewText } from "../state/selectors"
import type { AppStore } from "../state/store"
import type { ConnectionState } from "../telegram/types"
import { Avatar, AVATAR, type AvatarDisplay } from "./avatar"
import { barBorder } from "./borders"
import { ellipsize, listTime } from "./format"
import { useTheme } from "./theme"

const connectionLabel: Record<ConnectionState, string> = {
  waitingForNetwork: "Waiting for network…",
  connectingToProxy: "Connecting to proxy…",
  connecting: "Connecting…",
  updating: "Updating…",
  ready: "Connected",
}

/** Left panel: app title, chat list, account and connection status. */
export function Sidebar(props: { store: AppStore; width: number; account?: string; avatars: AvatarDisplay }) {
  const theme = useTheme()
  const { tg, view, actions } = props.store
  const chats = () => chatsInList(tg, view.list)
  const hasAvatar = () => props.avatars !== "off"

  return (
    <box width={props.width} flexShrink={0} height="100%" backgroundColor={theme().surface} flexDirection="column">
      <box flexShrink={0} height={3} paddingLeft={2} paddingRight={2} paddingTop={1}>
        <text fg={theme().text}>
          <b>teletty</b>
        </text>
      </box>

      <scrollbox flexGrow={1} scrollbarOptions={{ visible: false }}>
        <For each={chats()}>
          {(chat) => {
            const selected = () => chat.id === view.selectedChatId
            // Row = bar (1) + padding (1 left, 2 right) + avatar and gap; the rest is shared by text and the right-hand item.
            const inner = () => props.width - 4 - (hasAvatar() ? AVATAR.width + 1 : 0)
            const time = () => (chat.lastMessage ? listTime(chat.lastMessage.date) : "")
            const badge = () => (chat.unreadCount > 0 ? ` ${chat.unreadCount} ` : "")
            const title = () => ellipsize(chat.kind === "secret" ? `🔒 ${chat.title}` : chat.title, inner() - (time() ? time().length + 1 : 0))
            const preview = () => ellipsize(previewText(chat), inner() - (badge() ? badge().length + 1 : 0)) || " "
            return (
              <box
                flexDirection="row"
                gap={1}
                paddingLeft={1}
                paddingRight={2}
                paddingBottom={1}
                border={["left"]}
                customBorderChars={barBorder}
                borderColor={selected() ? theme().accent : theme().surface}
                backgroundColor={selected() ? theme().selectedBg : undefined}
                onMouseDown={() => void actions.selectChat(chat.id)}
              >
                <Show when={hasAvatar()}>
                  <Avatar id={chat.id} title={chat.title} photo={chat.photo} tg={tg} display={props.avatars} onNeedFile={actions.downloadFile} />
                </Show>
                <box flexDirection="column" flexGrow={1} minWidth={0}>
                  <box flexDirection="row" gap={1}>
                    <text fg={selected() ? theme().selectedText : theme().text} flexGrow={1} wrapMode="none">
                      {title()}
                    </text>
                    <text fg={selected() ? theme().selectedMuted : theme().faint} flexShrink={0}>
                      {time()}
                    </text>
                  </box>
                  <box flexDirection="row" gap={1}>
                    <text fg={selected() ? theme().selectedMuted : theme().muted} flexGrow={1} wrapMode="none">
                      {preview()}
                    </text>
                    <Show when={badge()}>
                      <text fg={theme().unreadBadgeText} bg={theme().unreadBadge} flexShrink={0}>
                        {badge()}
                      </text>
                    </Show>
                  </box>
                </box>
              </box>
            )
          }}
        </For>
      </scrollbox>

      <box flexShrink={0} flexDirection="row" paddingLeft={2} paddingRight={2} paddingTop={1} paddingBottom={1} gap={1}>
        <text fg={tg.connection === "ready" ? theme().success : theme().warning}>●</text>
        <text fg={theme().muted} flexGrow={1} wrapMode="none">
          {ellipsize(tg.connection === "ready" ? (props.account ?? connectionLabel.ready) : connectionLabel[tg.connection], props.width - 6)}
        </text>
      </box>
    </box>
  )
}