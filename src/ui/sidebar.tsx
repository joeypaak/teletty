import type { ScrollBoxRenderable } from "@opentui/core"
import { createSignal, For, onCleanup, Show } from "solid-js"
import type { PrefsStore } from "../state/prefs"
import { listKey } from "../state/reducer"
import { chatsInList, previewText } from "../state/selectors"
import { plainText } from "../telegram/text"
import type { AppStore } from "../state/store"
import type { Chat, ChatId, ConnectionState } from "../telegram/types"
import { Avatar, AVATAR, type AvatarDisplay } from "./avatar"
import { FolderTabs, folderTabs } from "./folder-tabs"
import { ellipsize, listTime } from "./format"
import { useTheme } from "./theme"

const connectionLabel: Record<ConnectionState, string> = {
  waitingForNetwork: "Waiting for network…",
  connectingToProxy: "Connecting to proxy…",
  connecting: "Connecting…",
  updating: "Updating…",
  ready: "Connected",
}

/** Rows from the bottom at which scrolling down loads more chats. */
const LOAD_MORE_AT = 10

function Badge(props: { count: number }) {
  const theme = useTheme()
  return (
    <Show when={props.count > 0}>
      <text fg={theme().unreadBadgeText} bg={theme().unreadBadge} flexShrink={0}>
        {` ${props.count} `}
      </text>
    </Show>
  )
}

interface SidebarProps {
  store: AppStore
  prefs: PrefsStore
  width: number
  account?: string
  avatars: AvatarDisplay
  /** A chat row was clicked. In the narrow layout this also switches to the chat. */
  onOpen: (chatId: ChatId) => void
}

/** Left panel: folder tabs (or the archive's title), the chat list, and account status. */
export function Sidebar(props: SidebarProps) {
  const theme = useTheme()
  const { tg, view, actions } = props.store
  const prefs = props.prefs.prefs
  const chats = () => chatsInList(tg, view.list)
  const archived = () => chatsInList(tg, { kind: "archive" })
  const inArchive = () => view.list.kind === "archive"
  const showArchiveRow = () => view.list.kind === "main" && prefs.archive !== "hidden" && archived().length > 0
  const tabs = () => folderTabs(tg.folders)

  const attach = (el: ScrollBoxRenderable) => {
    const check = () => {
      if (el.scrollTop + el.viewport.height >= el.scrollHeight - LOAD_MORE_AT) void actions.loadMoreChats(view.list)
    }
    el.verticalScrollBar.on("change", check)
    onCleanup(() => el.verticalScrollBar.off("change", check))
  }

  return (
    <box width={props.width} flexShrink={0} height="100%" backgroundColor={theme().surface} flexDirection="column">
      <Show
        when={inArchive()}
        fallback={
          <>
            <box flexShrink={0} height={2} paddingLeft={2} paddingRight={2} paddingTop={1}>
              <text fg={theme().text}>
                <b>teletty</b>
              </text>
            </box>
            <Show when={tabs().length > 1}>
              <box flexShrink={0} paddingTop={1}>
                <FolderTabs tabs={tabs()} current={view.list} unread={tg.unreadChats} onSelect={actions.selectList} />
              </box>
            </Show>
          </>
        }
      >
        <box flexShrink={0} height={2} paddingTop={1} paddingLeft={1} flexDirection="row" onMouseDown={() => actions.selectList({ kind: "main" })}>
          <text fg={theme().button}> ← </text>
          <text fg={theme().text}>
            <b>Archived chats</b>
          </text>
        </box>
      </Show>

      <scrollbox ref={attach} flexGrow={1} marginTop={1} scrollbarOptions={{ visible: false }}>
        <Show when={showArchiveRow()}>
          <ArchiveRow {...props} archived={archived()} />
        </Show>
        <For each={chats()}>{(chat) => <ChatRow {...props} chat={chat} />}</For>
        <Show when={chats().length === 0 && tg.listsComplete[listKey(view.list)]}>
          <box paddingLeft={2} paddingTop={1}>
            <text fg={theme().faint}>No chats here.</text>
          </box>
        </Show>
      </scrollbox>

      <box flexShrink={0} flexDirection="row" height={1} paddingLeft={2} paddingRight={2} gap={1}>
        <text fg={tg.connection === "ready" ? theme().success : theme().warning}>●</text>
        <text fg={theme().muted} flexGrow={1} wrapMode="none">
          {ellipsize(tg.connection === "ready" ? (props.account ?? connectionLabel.ready) : connectionLabel[tg.connection], props.width - 6)}
        </text>
      </box>
    </box>
  )
}

function ChatRow(props: SidebarProps & { chat: Chat }) {
  const theme = useTheme()
  const { tg, view, actions } = props.store
  const chat = props.chat
  const hasAvatar = () => props.avatars !== "off"
  const selected = () => chat.id === view.selectedChatId
  // Row = padding (2 left, 2 right) + avatar and gap; the rest is shared by text and the right-hand item.
  const inner = () => props.width - 4 - (hasAvatar() ? AVATAR.width + 1 : 0)
  const time = () => (chat.lastMessage ? listTime(chat.lastMessage.date) : "")
  const badge = () => (chat.unreadCount > 0 ? ` ${chat.unreadCount} ` : "")
  const title = () => ellipsize(chat.kind === "secret" ? `🔒 ${chat.title}` : chat.title, inner() - (time() ? time().length + 1 : 0))
  // A draft replaces the preview, except in the chat you're typing in.
  const draft = () => (chat.draft?.text.text && !selected() ? plainText(chat.draft.text).replace(/\s+/g, " ") : undefined)
  const room = () => inner() - (badge() ? badge().length + 1 : 0)
  const preview = () => ellipsize(previewText(chat), room()) || " "
  return (
    <box
      flexDirection="row"
      gap={1}
      paddingLeft={2}
      paddingRight={2}
      paddingTop={1}
      paddingBottom={1}
      flexShrink={0}
      backgroundColor={selected() ? theme().selectedBg : undefined}
      onMouseDown={() => props.onOpen(chat.id)}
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
          <Show
            when={draft()}
            fallback={
              <text fg={selected() ? theme().selectedMuted : theme().muted} flexGrow={1} wrapMode="none">
                {preview()}
              </text>
            }
          >
            {(d: () => string) => (
              <text flexGrow={1} wrapMode="none">
                <span style={{ fg: theme().error }}>Draft: </span>
                <span style={{ fg: theme().muted }}>{ellipsize(d(), room() - 7)}</span>
              </text>
            )}
          </Show>
          <Badge count={chat.unreadCount} />
        </box>
      </box>
    </box>
  )
}

/**
 * "Archived chats" at the top of the main list. Expanded it looks like a chat row listing
 * the archived chats; collapsed it's one line. "−"/"+" switches (Alt+Shift+A).
 */
function ArchiveRow(props: SidebarProps & { archived: Chat[] }) {
  const theme = useTheme()
  const { tg, actions } = props.store
  const [hover, setHover] = createSignal(false)
  const expanded = () => props.prefs.prefs.archive === "expanded"
  const unread = () => tg.unreadChats.archive ?? 0
  const inner = () => props.width - 4 - (expanded() && props.avatars !== "off" ? AVATAR.width + 1 : 0)
  const toggle = (e: { stopPropagation: () => void }) => {
    e.stopPropagation()
    props.prefs.update({ archive: expanded() ? "collapsed" : "expanded" })
  }
  const Toggle = () => (
    <text fg={theme().button} flexShrink={0} onMouseDown={toggle}>
      {expanded() ? "−" : "+"}
    </text>
  )
  return (
    <box
      flexDirection="row"
      gap={1}
      paddingLeft={2}
      paddingRight={2}
      paddingTop={expanded() ? 1 : 0}
      paddingBottom={expanded() ? 1 : 0}
      flexShrink={0}
      backgroundColor={hover() ? theme().buttonHover : undefined}
      onMouseOver={() => setHover(true)}
      onMouseOut={() => setHover(false)}
      onMouseDown={() => actions.selectList({ kind: "archive" })}
    >
      <Show
        when={expanded()}
        fallback={
          <>
            <text fg={theme().muted} flexGrow={1} wrapMode="none">
              {ellipsize(`⇩  Archived chats`, inner() - 6)}
            </text>
            <Badge count={unread()} />
            <Toggle />
          </>
        }
      >
        <Show when={props.avatars !== "off"}>
          <box width={AVATAR.width} height={AVATAR.height} flexShrink={0} backgroundColor={theme().surfaceHigh} alignItems="center" justifyContent="center">
            <text fg={theme().muted}>⇩</text>
          </box>
        </Show>
        <box flexDirection="column" flexGrow={1} minWidth={0}>
          <box flexDirection="row" gap={1}>
            <text fg={theme().text} flexGrow={1} wrapMode="none">
              Archived chats
            </text>
            <Toggle />
          </box>
          <box flexDirection="row" gap={1}>
            <text fg={theme().muted} flexGrow={1} wrapMode="none">
              {ellipsize(props.archived.map((c) => c.title).join(", "), inner() - (unread() ? String(unread()).length + 3 : 0))}
            </text>
            <Badge count={unread()} />
          </box>
        </box>
      </Show>
    </box>
  )
}
