import type { ScrollBoxRenderable } from "@opentui/core"
import { useBindings } from "@opentui/keymap/solid"
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show } from "solid-js"
import { SIDEBAR_MIN, type PrefsStore } from "../state/prefs"
import { listKey } from "../state/reducer"
import { chatsInList, outgoingReceipt, previewText } from "../state/selectors"
import { plainText } from "../telegram/text"
import type { AppStore } from "../state/store"
import type { Chat, ChatId, ConnectionState } from "../telegram/types"
import { Avatar, AVATAR, type AvatarDisplay } from "./avatar"
import { createChatSearch } from "./chat-picker"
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

function Badge(props: { count: number; marked?: boolean }) {
  const theme = useTheme()
  return (
    <Show when={props.count > 0 || props.marked}>
      <text fg={theme().unreadBadgeText} bg={theme().unreadBadge} flexShrink={0}>
        {props.count > 0 ? ` ${props.count} ` : " ● "}
      </text>
    </Show>
  )
}

interface SidebarProps {
  store: AppStore
  prefs: PrefsStore
  width: number
  account?: string
  onSettings: () => void
  avatars: AvatarDisplay
  /** A chat row was clicked. In the narrow layout this also switches to the chat. */
  onOpen: (chatId: ChatId) => void
  /** A chat row was right-clicked at screen cell (x, y). */
  onChatMenu: (chat: Chat, x: number, y: number) => void
  search: SearchBox
}

/** The search box at the top of the list. The app owns it so Ctrl+K and Esc can reach it. */
export interface SearchBox {
  focused: boolean
  query: string
  setQuery: (q: string) => void
  /** Clicked into the box. */
  onFocus: () => void
  /** A result was picked (click or Enter): open it and leave search. */
  onPick: (chatId: ChatId) => void
  /** Hint shown on the right of the box, e.g. "Ctrl+K". */
  hint?: string
}

/**
 * Search box replacing the app title. Typing swaps the chat list for results;
 * ↑/↓ move, Enter or click opens, Esc (bound in the app) clears.
 */
function SearchField(props: { box: SearchBox; width: number }) {
  const theme = useTheme()
  return (
    <box flexShrink={0} paddingLeft={2} paddingRight={2} paddingTop={1}>
      <box
        flexDirection="row"
        gap={1}
        paddingLeft={1}
        paddingRight={1}
        backgroundColor={theme().input}
        onMouseDown={() => props.box.onFocus()}
      >
        <box flexGrow={1} minWidth={0}>
          <input
            value={props.box.query}
            focused={props.box.focused}
            placeholder="Search"
            backgroundColor={theme().input}
            focusedBackgroundColor={theme().input}
            textColor={theme().text}
            focusedTextColor={theme().text}
            placeholderColor={theme().faint}
            cursorColor={theme().accent}
            onInput={props.box.setQuery}
          />
        </box>
        <Show when={!props.box.focused && !props.box.query && props.box.hint && props.width >= 28}>
          <text fg={theme().faint} flexShrink={0}>
            {props.box.hint}
          </text>
        </Show>
      </box>
    </box>
  )
}

/** Left panel: folder tabs (or the archive's title), the chat list, and account status. */
export function Sidebar(props: SidebarProps) {
  const theme = useTheme()
  const { tg, view, actions } = props.store
  const prefs = props.prefs.prefs
  const compact = () => props.width < SIDEBAR_MIN
  const chats = () => chatsInList(tg, view.list)
  const archived = () => chatsInList(tg, { kind: "archive" })
  const inArchive = () => view.list.kind === "archive"
  const showArchiveRow = () => view.list.kind === "main" && prefs.archive !== "hidden" && archived().length > 0
  const tabs = () => folderTabs(tg.folders)
  const searching = () => props.search.query.trim() !== ""
  const results = createChatSearch(props.store, () => props.search.query, 30)
  const [active, setActive] = createSignal(0)
  createEffect(on(() => props.search.query, () => setActive(0)))
  useBindings(() =>
    props.search.focused
      ? {
          commands: [
            { name: "search.up", run: () => setActive((a) => Math.max(0, a - 1)) },
            { name: "search.down", run: () => setActive((a) => Math.min(results().length - 1, a + 1)) },
            {
              name: "search.pick",
              run: () => {
                const c = results()[active()]
                if (c) props.search.onPick(c.id)
              },
            },
          ],
          bindings: [
            { key: "up", cmd: "search.up" },
            { key: "down", cmd: "search.down" },
            { key: "return", cmd: "search.pick" },
          ],
        }
      : { commands: [], bindings: [] },
  )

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
          <Show
            when={!compact()}
            fallback={
              <box flexShrink={0} paddingTop={1} paddingLeft={2} paddingRight={2} alignItems="center">
                <box
                  width={AVATAR.width}
                  height={1}
                  backgroundColor={theme().input}
                  alignItems="center"
                  justifyContent="center"
                  onMouseDown={() => props.search.onFocus()}
                >
                  <text fg={theme().muted}>⌕</text>
                </box>
              </box>
            }
          >
            <SearchField box={props.search} width={props.width} />
            <Show when={tabs().length > 1 && !searching()}>
              <box flexShrink={0} paddingTop={1}>
                <FolderTabs tabs={tabs()} current={view.list} unread={tg.unreadChats} onSelect={actions.selectList} />
              </box>
            </Show>
          </Show>
        }
      >
        <box
          flexShrink={0}
          height={2}
          paddingTop={1}
          paddingLeft={compact() ? 0 : 1}
          justifyContent={compact() ? "center" : "flex-start"}
          flexDirection="row"
          onMouseDown={() => actions.selectList({ kind: "main" })}
        >
          <text fg={theme().button}> ← </text>
          <Show when={!compact()}>
            <text fg={theme().text}>
              <b>Archived chats</b>
            </text>
          </Show>
        </box>
      </Show>

      <scrollbox
        ref={attach}
        flexGrow={1}
        marginTop={1}
        scrollX={false}
        verticalScrollbarOptions={{
          visible: !compact(),
          trackOptions: { foregroundColor: theme().divider, backgroundColor: theme().surface },
        }}
        horizontalScrollbarOptions={{ visible: false }}
      >
        <Show
          when={!searching() || compact()}
          fallback={
            <>
              <For each={results()}>
                {(chat, i) => <ChatRow {...props} chat={chat} highlighted={active() === i()} onOpen={props.search.onPick} onHover={() => setActive(i())} />}
              </For>
              <Show when={results().length === 0}>
                <box paddingLeft={2} paddingTop={1}>
                  <text fg={theme().faint}>Searching…</text>
                </box>
              </Show>
            </>
          }
        >
          <Show when={showArchiveRow()}>
            <ArchiveRow {...props} archived={archived()} />
          </Show>
          <For each={chats()}>{(chat) => <ChatRow {...props} chat={chat} />}</For>
        </Show>
        <Show when={(!searching() || compact()) && chats().length === 0 && tg.listsComplete[listKey(view.list)]}>
          <box paddingLeft={compact() ? 0 : 2} paddingTop={1} justifyContent={compact() ? "center" : "flex-start"} flexDirection="row">
            <text fg={theme().faint}>{compact() ? "—" : "No chats here."}</text>
          </box>
        </Show>
      </scrollbox>

      <Show
        when={!compact()}
        fallback={
          <box flexShrink={0} flexDirection="row" height={1} paddingLeft={2} paddingRight={2} justifyContent="space-between">
            <text fg={tg.connection === "ready" ? theme().success : theme().warning}>●</text>
            <text fg={theme().accent} onMouseDown={props.onSettings}>⚙</text>
          </box>
        }
      >
        <box flexShrink={0} flexDirection="row" height={1} paddingLeft={2} paddingRight={2} gap={1}>
          <text fg={tg.connection === "ready" ? theme().success : theme().warning}>●</text>
          <text fg={theme().muted} flexGrow={1} wrapMode="none">
            {tg.connection === "ready" ? "" : ellipsize(connectionLabel[tg.connection], props.width - 15)}
          </text>
          <text fg={theme().accent} flexShrink={0} onMouseDown={props.onSettings}>Settings</text>
        </box>
      </Show>
    </box>
  )
}

function ChatRow(props: SidebarProps & { chat: Chat; highlighted?: boolean; onHover?: () => void }) {
  const theme = useTheme()
  const { tg, view, actions } = props.store
  const chat = props.chat
  const compact = () => props.width < SIDEBAR_MIN
  const hasAvatar = () => compact() || props.avatars !== "off"
  const avatarDisplay = (): AvatarDisplay => (compact() && props.avatars === "off" ? "initials" : props.avatars)
  // In search results the keyboard highlight decides; otherwise the open chat.
  const selected = () => (props.highlighted !== undefined ? props.highlighted : chat.id === view.selectedChatId)
  // Row = padding (2 left, 2 right) + 1 scrollbar + avatar and gap; the rest is shared by text and the right-hand item.
  const inner = () => props.width - 5 - (hasAvatar() ? AVATAR.width + 1 : 0)
  const time = createMemo(() => chat.lastMessage ? listTime(chat.lastMessage.date) : "")
  const receipt = () => (chat.lastMessage ? outgoingReceipt(tg, chat, chat.lastMessage) : undefined)
  const receiptGlyph = () => {
    const r = receipt()
    return r === "read" ? "✓✓" : r === "sent" ? "✓" : r === "pending" ? "…" : r === "failed" ? "!" : ""
  }
  const receiptColor = () => {
    const r = receipt()
    if (r === "failed") return theme().error
    if (r === "read") return selected() ? theme().selectedText : theme().accent
    return selected() ? theme().selectedMuted : theme().muted
  }
  const metaWidth = () => {
    const g = receiptGlyph()
    const t = time()
    return (g ? Bun.stringWidth(g) + (t ? 1 : 0) : 0) + Bun.stringWidth(t)
  }
  const badge = () => (chat.unreadCount > 0 ? ` ${chat.unreadCount} ` : chat.markedUnread ? " ● " : "")
  const mutedSuffix = () => (chat.muted ? " 🔕" : "")
  const title = () => ellipsize(chat.kind === "secret" ? `🔒 ${chat.title}` : chat.title, inner() - (metaWidth() ? metaWidth() + 1 : 0) - (mutedSuffix() ? 3 : 0)) + mutedSuffix()
  // A draft replaces the preview, except in the chat you're typing in.
  const draft = () => (chat.draft?.text.text && !selected() ? plainText(chat.draft.text).replace(/\s+/g, " ") : undefined)
  const room = () => inner() - (badge() ? badge().length + 1 : 0)
  const fullPreview = createMemo(() => previewText(chat))
  const preview = () => ellipsize(fullPreview(), room()) || " "
  return (
    <box
      flexDirection="row"
      gap={compact() ? 0 : 1}
      justifyContent={compact() ? "center" : "flex-start"}
      paddingLeft={2}
      paddingRight={2}
      paddingTop={1}
      paddingBottom={1}
      flexShrink={0}
      backgroundColor={selected() ? theme().selectedBg : undefined}
      onMouseDown={(e) => {
        if (e.button === 2) {
          e.stopPropagation()
          props.onChatMenu(chat, e.x, e.y)
        } else if (e.button === 0) {
          props.onOpen(chat.id)
        }
      }}
      onMouseOver={props.onHover}
    >
      <Show when={hasAvatar()}>
        <Avatar id={chat.id} title={chat.title} photo={chat.photo} tg={tg} display={avatarDisplay()} onNeedFile={actions.downloadFile} />
      </Show>
      <Show when={!compact()}>
        <box flexDirection="column" flexGrow={1} minWidth={0}>
          <box flexDirection="row" gap={1}>
            <text fg={selected() ? theme().selectedText : theme().text} flexGrow={1} wrapMode="none">
              {title()}
            </text>
            <Show when={receiptGlyph()}>
              <text fg={receiptColor()} flexShrink={0} wrapMode="none">
                {receiptGlyph()}
              </text>
            </Show>
            <Show when={time()}>
              <text fg={selected() ? theme().selectedMuted : theme().faint} flexShrink={0} wrapMode="none">
                {time()}
              </text>
            </Show>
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
            <Badge count={chat.unreadCount} marked={chat.markedUnread} />
          </box>
        </box>
      </Show>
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
  const compact = () => props.width < SIDEBAR_MIN
  const expanded = () => props.prefs.prefs.archive === "expanded"
  const unread = () => tg.unreadChats.archive ?? 0
  const inner = () => props.width - 5 - (expanded() && props.avatars !== "off" ? AVATAR.width + 1 : 0)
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
      gap={compact() ? 0 : 1}
      justifyContent={compact() ? "center" : "flex-start"}
      paddingLeft={2}
      paddingRight={2}
      paddingTop={!compact() && expanded() ? 1 : 0}
      paddingBottom={!compact() && expanded() ? 1 : 0}
      flexShrink={0}
      backgroundColor={hover() ? theme().buttonHover : undefined}
      onMouseOver={() => setHover(true)}
      onMouseOut={() => setHover(false)}
      onMouseDown={() => actions.selectList({ kind: "archive" })}
    >
      <Show
        when={!compact()}
        fallback={
          <box width={AVATAR.width} height={1} flexShrink={0} backgroundColor={theme().surfaceHigh} alignItems="center" justifyContent="center">
            <text fg={theme().muted}>+</text>
          </box>
        }
      >
        <Show
          when={expanded()}
          fallback={
            <>
              <text fg={theme().muted} flexGrow={1} wrapMode="none">
                {ellipsize("Archived chats", inner() - 6)}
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
      </Show>
    </box>
  )
}
