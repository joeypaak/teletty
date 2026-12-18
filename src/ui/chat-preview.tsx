import type { ScrollBoxRenderable } from "@opentui/core"
import { useBindings } from "@opentui/keymap/solid"
import { useTerminalDimensions } from "@opentui/solid"
import { createSignal, onMount, Show } from "solid-js"
import type { AppStore } from "../state/store"
import type { Chat, Message, MessageId } from "../telegram/types"
import { Avatar, type AvatarDisplay } from "./avatar"
import { chatSubtitle, ellipsize } from "./format"
import { MessageBubbles, MessageList } from "./messages"
import { useTheme } from "./theme"

/**
 * Peek at a chat's recent messages without opening it or marking anything as read.
 * ↑/↓/PageUp/PageDown or mouse wheel scrolls; Enter or "Open chat" switches to it; Esc closes.
 */
export function ChatPreview(props: {
  chat: Chat
  store: AppStore
  avatars: AvatarDisplay
  bubbles: boolean
  images: boolean
  width: number
  onOpen: () => void
  onMarkRead: () => void
}) {
  const theme = useTheme()
  const dims = useTerminalDimensions()
  const { tg, actions } = props.store
  const [messages, setMessages] = createSignal<Message[]>(tg.messages[props.chat.id] ?? [])
  const [loading, setLoading] = createSignal(messages().length === 0)
  const [revealed, setRevealed] = createSignal<Record<MessageId, true>>({})
  let scroll: ScrollBoxRenderable | undefined

  const liveChat = () => tg.chats[props.chat.id] ?? props.chat
  const isUnread = () => liveChat().unreadCount > 0 || !!liveChat().markedUnread
  const viewportHeight = () => Math.max(6, Math.min(22, dims().height - 12))

  onMount(() => {
    void actions.previewChat(props.chat.id).then((list) => {
      setMessages(list)
      setLoading(false)
      scroll?.afterLayout(() => scroll?.scrollTo(Infinity))
    })
  })

  const scrollBy = (delta: number) => {
    if (!scroll || scroll.isDestroyed) return
    scroll.scrollTo(Math.max(0, scroll.scrollTop + delta))
  }

  useBindings(() => ({
    commands: [
      { name: "preview.up", run: () => scrollBy(-2) },
      { name: "preview.down", run: () => scrollBy(2) },
      { name: "preview.pageUp", run: () => scrollBy(-viewportHeight()) },
      { name: "preview.pageDown", run: () => scrollBy(viewportHeight()) },
      { name: "preview.open", run: props.onOpen },
    ],
    bindings: [
      { key: "up", cmd: "preview.up" },
      { key: "down", cmd: "preview.down" },
      { key: "pageup", cmd: "preview.pageUp" },
      { key: "pagedown", cmd: "preview.pageDown" },
      { key: "return", cmd: "preview.open" },
    ],
  }))

  const noop = () => {}
  const messageProps = () => ({
    tg,
    chat: liveChat(),
    messages: messages(),
    avatars: props.avatars,
    selected: undefined,
    revealed: (id: MessageId) => !!revealed()[id],
    register: noop,
    onReveal: (id: MessageId) => setRevealed((r) => ({ ...r, [id]: true })),
    onMenu: noop,
    onNeedMessage: actions.loadMessage,
    onNeedFile: actions.downloadFile,
    images: props.images,
    onOpenMedia: noop,
    onJump: noop,
    onCancelDownload: noop,
  })

  return (
    <box flexDirection="column" gap={1}>
      <box flexDirection="row" alignItems="center" gap={1}>
        <Show when={props.avatars !== "off"}>
          <Avatar
            id={liveChat().id}
            title={liveChat().title}
            photo={liveChat().photo}
            tg={tg}
            display={props.avatars}
            onNeedFile={actions.downloadFile}
          />
        </Show>
        <box flexDirection="column" flexGrow={1} minWidth={0}>
          <text fg={theme().text} wrapMode="none">
            <b>{ellipsize(liveChat().title, Math.max(10, props.width - 28))}</b>
          </text>
          <text fg={theme().muted} wrapMode="none">
            {`${chatSubtitle(liveChat())} · unread stay unread`}
          </text>
        </box>
        <Show when={isUnread()}>
          <text
            fg={theme().muted}
            flexShrink={0}
            onMouseDown={(e) => {
              if (e.button === 0) {
                e.stopPropagation()
                props.onMarkRead()
              }
            }}
          >
            Mark read
          </text>
        </Show>
        <text
          fg={theme().accent}
          flexShrink={0}
          onMouseDown={(e) => {
            if (e.button === 0) {
              e.stopPropagation()
              props.onOpen()
            }
          }}
        >
          Open chat
        </text>
      </box>
      <box backgroundColor={props.bubbles ? theme().chatBackdrop : theme().bg} paddingLeft={1} paddingRight={1}>
        <Show
          when={!loading()}
          fallback={
            <box height={viewportHeight()} justifyContent="center" alignItems="center">
              <text fg={theme().faint}>Loading preview…</text>
            </box>
          }
        >
          <Show
            when={messages().length > 0}
            fallback={
              <box height={viewportHeight()} justifyContent="center" alignItems="center">
                <text fg={theme().faint}>No messages yet</text>
              </box>
            }
          >
            <scrollbox
              ref={(el: ScrollBoxRenderable) => { scroll = el }}
              focusable={false}
              scrollX={false}
              height={viewportHeight()}
              stickyScroll
              stickyStart="bottom"
              verticalScrollbarOptions={{
                visible: true,
                trackOptions: { foregroundColor: theme().divider, backgroundColor: props.bubbles ? theme().chatBackdrop : theme().bg },
              }}
              horizontalScrollbarOptions={{ visible: false }}
              contentOptions={{ minHeight: "100%", justifyContent: "flex-end", paddingBottom: props.bubbles ? 1 : 0 }}
            >
              <Show when={props.bubbles} fallback={<MessageList {...messageProps()} width={Math.max(20, props.width - 4)} />}>
                <MessageBubbles {...messageProps()} width={Math.max(20, props.width - 4)} />
              </Show>
            </scrollbox>
          </Show>
        </Show>
      </box>
      <box flexDirection="row" justifyContent="space-between">
        <text fg={theme().faint}>↑/↓ scroll   Enter open   Esc close</text>
        <text fg={theme().faint}>{`${messages().length} recent`}</text>
      </box>
    </box>
  )
}
