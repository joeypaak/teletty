import { createMemo, createSignal, Show } from "solid-js"
import type { PrefsStore } from "../state/prefs"
import type { AppStore } from "../state/store"
import type { Chat } from "../telegram/types"
import { Avatar, type AvatarDisplay } from "./avatar"
import { Composer } from "./composer"
import { chatSubtitle, ellipsize } from "./format"
import { formatKey, type CommandName } from "./keys"
import { MessageBubbles, MessageList } from "./messages"
import { useTheme } from "./theme"
import { renderWallpaper, type Wallpaper } from "./wallpapers"

/** A clickable word or icon in a header. Highlights on hover. */
export function HeaderButton(props: { label: string; title?: string; active?: boolean; onClick: () => void }) {
  const theme = useTheme()
  const [hover, setHover] = createSignal(false)
  return (
    <box
      paddingLeft={1}
      paddingRight={1}
      flexShrink={0}
      backgroundColor={hover() ? theme().buttonHover : undefined}
      onMouseOver={() => setHover(true)}
      onMouseOut={() => setHover(false)}
      onMouseDown={(e) => {
        e.stopPropagation()
        props.onClick()
      }}
    >
      <text fg={props.active ? theme().accent : theme().button}>{props.label}</text>
    </box>
  )
}

/** Faint ASCII art filling the area behind the bubbles. */
function WallpaperLayer(props: { wallpaper: Wallpaper; width: number; height: number }) {
  const theme = useTheme()
  const art = createMemo(() => renderWallpaper(props.wallpaper, props.width, props.height))
  return (
    <box position="absolute" left={0} top={0} width={props.width} height={props.height} zIndex={0}>
      <text fg={theme().wallpaper} wrapMode="none" selectable={false}>
        {art()}
      </text>
    </box>
  )
}

export interface ChatViewProps {
  /** Columns available to the chat pane (known from the layout, so it's right on the first frame). */
  width: number
  store: AppStore
  prefs: PrefsStore
  wallpapers: Wallpaper[]
  focused: boolean
  keys: Record<CommandName, string[]>
  avatars: AvatarDisplay
  onToggleSidebar: () => void
  onPickWallpaper: () => void
}

/** Right pane: header with view controls, messages (list or bubbles), composer and key hints. */
export function ChatView(props: ChatViewProps) {
  const theme = useTheme()
  const { tg, view, actions } = props.store
  const prefs = props.prefs.prefs
  const chat = () => (view.selectedChatId === undefined ? undefined : tg.chats[view.selectedChatId])
  const messages = () => (view.selectedChatId === undefined ? [] : (tg.messages[view.selectedChatId] ?? []))
  const bubbles = () => prefs.messageLayout === "bubbles"
  const wallpaper = () => (bubbles() ? props.wallpapers.find((w) => w.name === prefs.wallpaper) : undefined)
  const [area, setArea] = createSignal({ width: 0, height: 0 })
  // Header = sidebar button (3) + avatar (5) + view buttons + padding; the title gets the rest.
  const titleWidth = () => props.width - 3 - 3 - (props.avatars !== "off" ? 5 : 0) - (bubbles() ? 25 : 12) - 2

  const hints = () => {
    const k = (c: CommandName) => props.keys[c][0] && formatKey(props.keys[c][0])
    return [
      "Enter send",
      k("chat.prev") && k("chat.next") && `${k("chat.prev")}${k("chat.next")!.split("+").at(-1)} chats`,
      k("app.help") && `${k("app.help")} help`,
    ]
      .filter(Boolean)
      .join("   ")
  }

  const header = (c?: Chat) => (
    <box flexShrink={0} height={3} flexDirection="row" alignItems="flex-end" paddingRight={1} gap={1}>
      {/* Chevron points where the panel will go: "<" collapses it, ">" brings it back. */}
      <HeaderButton label={prefs.sidebarVisible ? "<" : ">"} onClick={props.onToggleSidebar} />
      <Show when={c}>
        {(c: () => Chat) => (
          <>
            <Show when={props.avatars !== "off"}>
              <Avatar id={c().id} title={c().title} photo={c().photo} tg={tg} display={props.avatars} onNeedFile={actions.downloadFile} />
            </Show>
            <box flexDirection="column" flexGrow={1} minWidth={0}>
              <text fg={theme().text} wrapMode="none">
                <b>{ellipsize(c().title, Math.max(8, titleWidth()))}</b>
              </text>
              <text fg={theme().muted}>{chatSubtitle(c())}</text>
            </box>
            <HeaderButton label={bubbles() ? "▤ List" : "◔ Bubbles"} onClick={() => props.prefs.update({ messageLayout: bubbles() ? "list" : "bubbles" })} />
            <Show when={bubbles()}>
              <HeaderButton label="▦ Wallpaper" onClick={props.onPickWallpaper} />
            </Show>
          </>
        )}
      </Show>
    </box>
  )

  return (
    <box flexGrow={1} minWidth={0} height="100%" flexDirection="column" backgroundColor={bubbles() ? theme().chatBackdrop : theme().bg}>
      <Show
        when={chat()}
        fallback={
          <>
            {header()}
            <box flexGrow={1} alignItems="center" justifyContent="center">
              <text fg={theme().muted}>Select a chat to start messaging</text>
            </box>
          </>
        }
      >
        {(c: () => Chat) => (
          <>
            <box backgroundColor={theme().bg} flexShrink={0}>
              {header(c())}
            </box>
            <box
              flexGrow={1}
              minHeight={0}
              onSizeChange={function () {
                setArea({ width: this.width, height: this.height })
              }}
            >
              <Show when={wallpaper()}>{(wp: () => Wallpaper) => <WallpaperLayer wallpaper={wp()} width={props.width} height={area().height} />}</Show>
              <scrollbox
                flexGrow={1}
                zIndex={1}
                stickyScroll
                stickyStart="bottom"
                paddingLeft={2}
                paddingRight={2}
                scrollbarOptions={{ visible: false }}
                contentOptions={{ minHeight: "100%", justifyContent: "flex-end", paddingBottom: bubbles() ? 1 : 0 }}
              >
                <Show when={bubbles()} fallback={<MessageList tg={tg} messages={messages()} />}>
                  <MessageBubbles tg={tg} chat={c()} messages={messages()} width={props.width - 4} />
                </Show>
              </scrollbox>
            </box>
            <box flexShrink={0} paddingLeft={1} paddingRight={1} paddingTop={1} flexDirection="column" backgroundColor={theme().bg}>
              <Composer store={props.store} focused={props.focused} />
              <box flexDirection="row" justifyContent="flex-end" height={1} paddingRight={1}>
                <text fg={theme().faint}>{hints()}</text>
              </box>
            </box>
          </>
        )}
      </Show>
    </box>
  )
}