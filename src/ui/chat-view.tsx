import { Menu, type MenuItem } from "./menu"
import type { Renderable, ScrollBoxRenderable } from "@opentui/core"
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show } from "solid-js"
import type { ComposeStore } from "../state/compose"
import type { PrefsStore } from "../state/prefs"
import { canSendInChat, firstUnreadMessageId } from "../state/selectors"
import type { AppStore } from "../state/store"
import type { Chat, ChatId, Media, Message, MessageId, MessageSender } from "../telegram/types"
import { Avatar, type AvatarDisplay } from "./avatar"
import { barBorder } from "./borders"
import { Composer } from "./composer"
import { chatSubtitle, ellipsize } from "./format"
import { formatKey, type CommandName } from "./keys"
import { MessageBubbles, MessageList } from "./messages"
import { useTheme } from "./theme"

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

export interface SelectionActions {
  /** Pick or unpick a message (its whole album). */
  toggle: (m: Message) => void
  forward: () => void
  copy: () => void
  delete: () => void
  cancel: () => void
}

export interface ChatViewProps {
  /** Columns available to the chat pane (known from the layout, so it's right on the first frame). */
  width: number
  store: AppStore
  compose: ComposeStore
  slashItems: MenuItem[]
  prefs: PrefsStore
  focused: boolean
  keys: Record<CommandName, string[]>
  avatars: AvatarDisplay
  /** The terminal window has focus. Read marking pauses while it doesn't (docs/PLAN.md, Q28). */
  windowFocused: boolean
  /** Narrow layout: the chat fills the screen and the header starts with "←" back to the list. */
  onBack?: () => void
  onToggleSidebar: () => void
  /** Right-click on a message at screen cell (x, y). */
  onMessageMenu: (m: Message, x: number, y: number) => void
  /** Selection mode (multi-select): picking messages and the bulk actions in the bar under them. */
  selection: SelectionActions
  /** Any click in the chat: the message box takes the keyboard back (e.g. from the search box). */
  onFind: (global: boolean) => void
  onActivate?: () => void
  /** Draw photos and videos (`media.images`). */
  images: boolean
  onOpenMedia: (m: Message, media: Media) => void
  onAttach: () => void
  onStickers: () => void
  onPasteFiles?: (paths: string[]) => void
  onPasteEmpty?: () => void
  onComposerMenu?: (x: number, y: number) => void
  onOpenProfile: (chat: Chat) => void
  onOpenSender: (sender: MessageSender) => void
  /** A reply's quote was clicked: go to the original. */
  onJump: (chatId: ChatId, messageId: MessageId) => void
}

/** Rows from the top/bottom at which scrolling starts loading older/newer messages. */
const LOAD_OLDER_AT = 3
const LOAD_NEWER_AT = 3

/** Right pane: header with view controls, messages (list or bubbles), composer and key hints. */
export function ChatView(props: ChatViewProps) {
  const theme = useTheme()
  const { tg, view, actions } = props.store
  const prefs = props.prefs.prefs
  const chat = () => (view.selectedChatId === undefined ? undefined : tg.chats[view.selectedChatId])
  const messages = createMemo(actions.activeMessages)
  const firstUnreadId = createMemo(() => {
    const chatId = view.selectedChatId
    return chatId === undefined ? undefined : firstUnreadMessageId(messages(), view.unreadAfterId, actions.atStart(chatId))
  })
  const detached = () => view.selectedChatId !== undefined && actions.isDetached(view.selectedChatId)
  const viewKey = () => (view.selectedChatId === undefined ? undefined : view.topicId ? `${view.selectedChatId}:${view.topicId}` : String(view.selectedChatId))
  const topic = () => tg.topics[view.selectedChatId ?? 0]?.find(t => t.id === view.topicId)
  const canSend = () => canSendInChat(tg, chat()) && !topic()?.closed
  const bubbles = () => prefs.messageLayout === "bubbles"
  // Navigation (3), Find (6), two gaps and right padding, plus optional avatar and gap.
  const titleWidth = () => Math.max(1, props.width - 12 - (props.avatars !== "off" ? 5 : 0))

  // --- Scrolling: page in older/newer history, jump to oldest unread on open, mark visible read.
  let scroll: ScrollBoxRenderable | undefined
  const nodes = new Map<MessageId, Renderable>()
  const register = (id: MessageId, node: Renderable | undefined) => (node ? nodes.set(id, node) : nodes.delete(id))
  let unreadNode: Renderable | undefined
  const registerUnread = (node: Renderable | undefined, prev?: Renderable) => {
    if (node) unreadNode = node
    else if (!prev || unreadNode === prev) unreadNode = undefined
  }
  // Chat/topic key waiting for its initial scroll to the "Unread messages" line before marking read.
  let pendingUnreadKey: string | undefined

  /** Message ids on screen, top to bottom. */
  const onScreen = (): MessageId[] => {
    if (!scroll) return []
    const top = scroll.viewport.screenY
    const bottom = top + scroll.viewport.height
    return [...nodes]
      .filter(([, n]) => !n.isDestroyed && n.screenY < bottom && n.screenY + n.height > top)
      .sort((a, b) => a[1].screenY - b[1].screenY)
      .map(([id]) => id)
  }

  const loadOlder = async (chatId: ChatId) => {
    if (!scroll || actions.isLoadingOlder(chatId)) return
    // Keep the top visible message where it is while older ones are added above it.
    const first = onScreen()[0]
    const node = first === undefined ? undefined : nodes.get(first)
    const release = node ? scroll.anchor(node) : undefined
    await actions.loadOlder(chatId)
    if (scroll?.isDestroyed) return
    scroll?.afterLayout(() => {
      release?.()
      check() // still at the top (short pages)? keep going
    })
  }

  const loadNewer = async (chatId: ChatId) => {
    if (!scroll || actions.isLoadingOlder(chatId)) return
    // Keep the top visible message steady while newer unread pages append below.
    const first = onScreen()[0]
    const node = first === undefined ? undefined : nodes.get(first)
    const release = node ? scroll.anchor(node) : undefined
    await actions.loadNewer(chatId)
    if (scroll?.isDestroyed) return
    scroll?.afterLayout(() => {
      release?.()
      check()
    })
  }

  function positionUnread() {
    const chatId = view.selectedChatId
    const key = viewKey()
    if (!scroll || scroll.isDestroyed || chatId === undefined || pendingUnreadKey !== key) return
    if (actions.isLoadingHistory(chatId)) return
    const targetId = firstUnreadId()
    const node = unreadNode && !unreadNode.isDestroyed ? unreadNode : targetId !== undefined ? nodes.get(targetId) : undefined
    if (node && !node.isDestroyed) {
      scroll.scrollChildIntoView(node, { align: "start", inset: 0 })
      pendingUnreadKey = undefined
      scroll.afterLayout(check)
      return
    }
    pendingUnreadKey = undefined
    scroll.scrollTo(Infinity)
    scroll.afterLayout(check)
  }

  function check() {
    const chatId = view.selectedChatId
    if (!scroll || chatId === undefined || scroll.isDestroyed) return
    if (pendingUnreadKey !== undefined && pendingUnreadKey === viewKey()) {
      positionUnread()
      return
    }
    if (props.windowFocused) actions.markViewed(chatId, onScreen())
    if (scroll.scrollTop <= LOAD_OLDER_AT && !actions.atStart(chatId)) void loadOlder(chatId)
    if (actions.isDetached(chatId) && scroll.scrollTop + scroll.viewport.height >= scroll.scrollHeight - LOAD_NEWER_AT) {
      void loadNewer(chatId)
    }
  }

  const attach = (el: ScrollBoxRenderable) => {
    scroll = el
    el.verticalScrollBar.on("change", check)
    if (pendingUnreadKey !== undefined) el.afterLayout(positionUnread)
    onCleanup(() => {
      el.verticalScrollBar.off("change", check)
      if (scroll === el) scroll = undefined
    })
  }

  const compose = props.compose
  // Opening another chat: keep what was typed as the old chat's draft, start from the new chat's
  // draft, and jump to the oldest unread message (or newest when already read).
  createEffect(
    on(
      [() => view.selectedChatId, () => view.topicId] as const,
      ([next, id], prev) => {
        if (prev?.[0] !== undefined && compose.state.editing === undefined) void actions.saveDraft(prev[0], compose.state.text, compose.state.replyTo, prev[1])
        const draft = next === undefined ? undefined : id ? topic()?.draft : tg.chats[next]?.draft
        compose.reset(draft ? actions.toMarkdown(draft.text) : "", draft?.replyTo)
        if (next !== undefined && view.unreadAfterId !== undefined) {
          pendingUnreadKey = id ? `${next}:${id}` : String(next)
          scroll?.afterLayout(positionUnread)
        } else {
          pendingUnreadKey = undefined
          scroll?.scrollTo(Infinity)
        }
      },
    ),
  )
  // Keep the message picked with Ctrl+↑/↓ in view.
  createEffect(
    on(
      () => compose.state.selected,
      (id) => {
        // After layout: a jump may have just loaded older pages above.
        if (id === undefined) return scroll?.scrollTo(Infinity)
        pendingUnreadKey = undefined
        scroll?.afterLayout(() => {
          const node = nodes.get(id)
          if (node && scroll) scroll.scrollChildIntoView(node, { align: "nearest", inset: 1 })
        })
      },
      { defer: true },
    ),
  )
  // Sending or jumping to latest scrolls to the bottom once laid out, then marks visible messages read.
  createEffect(
    on(
      () => view.scrollToBottom,
      () => {
        pendingUnreadKey = undefined
        scroll?.afterLayout(() => {
          if (!scroll || scroll.isDestroyed) return
          scroll.scrollTo(Infinity)
          scroll.afterLayout(check)
        })
      },
      { defer: true },
    ),
  )

  const submit = (text: string) => {
    const chatId = view.selectedChatId
    if (chatId === undefined) return
    const editing = compose.state.editing
    const replyTo = compose.state.replyTo
    const attachments = compose.state.attachments.map((a) => ({
      path: a.path,
      kind: a.kind,
      width: a.width,
      height: a.height,
      spoiler: a.spoiler,
    }))
    compose.sent()
    if (editing !== undefined) void actions.editMessage(chatId, editing, text)
    else if (attachments.length > 0) {
      void actions.sendMedia(attachments, text, replyTo)
      scroll?.scrollTo(Infinity)
    } else {
      void actions.send(text, replyTo)
      scroll?.scrollTo(Infinity)
    }
  }

  /** The message area, less the checkbox column while selecting. */
  const listWidth = () => props.width - 5 - (compose.picking() ? 2 : 0)
  const messageProps = (c: Chat) => ({
    tg,
    chat: c,
    messages: messages(),
    avatars: props.avatars,
    selected: compose.state.selected,
    unreadId: firstUnreadId(),
    registerUnread,
    revealed: (id: MessageId) => !!compose.state.revealed[id],
    register,
    onReveal: compose.reveal,
    onMenu: props.onMessageMenu,
    onNeedMessage: actions.loadMessage,
    onNeedFile: actions.downloadFile,
    images: props.images,
    // While selecting, clicking a picture picks its message instead of opening it.
    onOpenMedia: (m: Message, media: Media) => (compose.picking() ? props.selection.toggle(m) : props.onOpenMedia(m, media)),
    picking: compose.picking(),
    picked: (id: MessageId) => !!compose.state.picked[id],
    onPick: props.selection.toggle,
    onJump: props.onJump,
    onOpenSender: props.onOpenSender,
    onCancelDownload: (id: number) => void actions.cancelDownload(id),
  })
  // New messages, server IDs after send, unread boundary, another chat/topic, or focus change: look again once laid out.
  createEffect(
    on(
      [() => messages().length, () => messages().at(-1)?.id, firstUnreadId, () => view.selectedChatId, () => view.topicId, () => props.windowFocused],
      () => scroll?.afterLayout(check),
    ),
  )

  /** Key hints under the message box, dropping the least important ones when the window is narrow. */
  const hints = () => {
    const k = (c: CommandName) => props.keys[c][0] && formatKey(props.keys[c][0])
    if (canSend() && props.slashItems.length) return "↑/↓ choose   Enter select   Esc dismiss"
    const all = [
      ...(canSend() ? ["Enter send", "Alt+Enter new line"] : []),
      k("message.selectPrev") && `${k("message.selectPrev")} select`,
      k("search.open") && `${k("search.open")} search`,
      k("app.help") && `${k("app.help")} help`,
    ].filter((h): h is string => !!h)
    const room = props.width - (canSend() ? 26 : 4) // "+ Attach  ☺ Sticker"
    while (all.length > 1 && all.join("   ").length > room) all.splice(all.length - 2, 1) // keep help last
    return all.join("   ")
  }

  const header = (c?: Chat) => (
    <box flexShrink={0} height={4} paddingBottom={1} flexDirection="row" alignItems="flex-end" paddingRight={1} gap={1}>
      <Show
        when={props.onBack}
        fallback={
          // Chevron points where the panel will go: "<" collapses it, ">" brings it back.
          <HeaderButton label={prefs.sidebarVisible ? "<" : ">"} onClick={props.onToggleSidebar} />
        }
      >
        {(back: () => () => void) => <HeaderButton label="←" onClick={back()} />}
      </Show>
      <Show when={c}>
        {(c: () => Chat) => (
          <>
            <box
              flexDirection="row"
              alignItems="flex-end"
              flexGrow={1}
              minWidth={0}
              gap={1}
              onMouseDown={(e) => {
                if (e.button === 0) {
                  e.stopPropagation()
                  props.onOpenProfile(c())
                }
              }}
            >
              <Show when={props.avatars !== "off"}>
                <Avatar id={c().id} title={c().title} photo={c().photo} tg={tg} display={props.avatars} onNeedFile={actions.downloadFile} />
              </Show>
              <box flexDirection="column" flexGrow={1} minWidth={0}>
                <text fg={theme().text} wrapMode="none">
                  <b>{ellipsize(topic()?.name ?? c().title, titleWidth())}</b>
                </text>
                <text fg={theme().muted}>{topic() ? ellipsize(c().title, titleWidth()) : chatSubtitle(c())}</text>
              </box>
            </box>
            <HeaderButton label="Find" onClick={() => props.onFind(false)} />
          </>
        )}
      </Show>
    </box>
  )

  return (
    <box
      flexGrow={1}
      minWidth={0}
      height="100%"
      flexDirection="column"
      backgroundColor={bubbles() ? theme().chatBackdrop : theme().bg}
      onMouseDown={() => props.onActivate?.()}
    >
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
            <Show when={!c().isForum || view.topicId !== undefined} fallback={
              <box paddingLeft={2} paddingRight={2} paddingTop={1} gap={1}>
                <text fg={theme().accent}>Topics</text>
                <Show when={tg.topics[c().id]?.length} fallback={<text fg={theme().muted}>{tg.topics[c().id] ? "No visible topics" : "Loading topics…"}</text>}>
                  <Menu enabled={props.focused} scope="topics" onClose={() => {}} items={(tg.topics[c().id] ?? []).map(t => ({
                    label: ellipsize(t.name, props.width - 18),
                    hint: t.closed ? "Closed" : t.unread ? `${t.unread} unread` : "",
                    run: () => void actions.selectTopic(t.id),
                  }))} />
                </Show>
              </box>
            }>
              <box flexGrow={1} minHeight={0}>
                <scrollbox
                  ref={attach}
                  flexGrow={1}
                  zIndex={1}
                  scrollX={false}
                  stickyScroll={!detached()}
                  stickyStart="bottom"
                  paddingLeft={2}
                  paddingRight={2}
                  verticalScrollbarOptions={{
                    visible: true,
                    trackOptions: { foregroundColor: theme().divider, backgroundColor: bubbles() ? theme().chatBackdrop : theme().bg },
                  }}
                  horizontalScrollbarOptions={{ visible: false }}
                  contentOptions={{ minHeight: "100%", justifyContent: "flex-end", paddingBottom: bubbles() ? 1 : 0 }}
                >
                  <Show when={bubbles()} fallback={<MessageList {...messageProps(c())} width={listWidth()} />}>
                    <MessageBubbles {...messageProps(c())} width={listWidth()} />
                  </Show>
                </scrollbox>
              </box>
              <box flexShrink={0} paddingLeft={1} paddingRight={1} paddingTop={1} flexDirection="column" backgroundColor={theme().bg}>
                <Show when={!compose.picking()} fallback={<SelectionBar count={compose.pickedIds().length} keys={props.keys} width={props.width - 2} actions={props.selection} />}>
                <Show when={canSend()} fallback={<Show when={topic()?.closed}><text fg={theme().muted}>Topic closed</text></Show>}>
                  <Show when={props.slashItems.length && compose.state.text} keyed>
                    <box backgroundColor={theme().surfaceHigh}>
                      <Menu scope="slash" maxRows={5} onClose={() => {}} items={props.slashItems.map(item => ({
                        ...item, hint: ellipsize(item.hint ?? "", Math.max(0, props.width - Bun.stringWidth(item.label) - 9)),
                      }))} />
                    </box>
                  </Show>
                  <Composer
                    keys={props.keys}
                    tg={tg}
                    chatId={c().id}
                    compose={compose}
                    focused={props.focused}
                    width={props.width - 2}
                    onSubmit={submit}
                    onAttach={props.onAttach}
                    onPasteFiles={props.onPasteFiles}
                    onPasteEmpty={props.onPasteEmpty}
                    onMenu={props.onComposerMenu}
                  />
                </Show>
                <box flexDirection="row" justifyContent={canSend() ? "space-between" : "flex-end"} height={1} paddingLeft={1} paddingRight={1}>
                  <Show when={canSend()}>
                    <box flexDirection="row" gap={2} flexShrink={0}>
                      <text
                        fg={theme().button}
                        flexShrink={0}
                        onMouseDown={(e) => {
                          if (e.button === 0) {
                            e.stopPropagation()
                            props.onAttach()
                          }
                        }}
                      >
                        + Attach
                      </text>
                      <text
                        fg={theme().button}
                        flexShrink={0}
                        onMouseDown={(e) => {
                          if (e.button === 0) {
                            e.stopPropagation()
                            props.onStickers()
                          }
                        }}
                      >
                        ☺ Sticker
                      </text>
                    </box>
                  </Show>
                  <text fg={theme().faint}>{hints()}</text>
                </box>
                </Show>
              </box>
            </Show>
          </>
        )}
      </Show>
    </box>
  )
}
/**
 * Replaces the message box while messages are picked: how many, and what to do with them.
 * Each button names its key; the keys work from anywhere in the chat.
 */
function SelectionBar(props: { count: number; keys: Record<CommandName, string[]>; width: number; actions: SelectionActions }) {
  const theme = useTheme()
  const key = (c: CommandName) => (props.keys[c][0] ? formatKey(props.keys[c][0]) : "")
  const buttons = () => [
    { label: "Forward", key: key("message.forward"), run: props.actions.forward },
    { label: "Copy", key: key("message.copy"), run: props.actions.copy },
    { label: "Delete", key: key("message.delete"), run: props.actions.delete, danger: true },
    { label: "Cancel", key: key("message.cancel"), run: props.actions.cancel },
  ]
  const extend = () => [key("message.pickPrev"), key("message.pickNext")].filter(Boolean).join(" / ")
  return (
    <box flexDirection="column" flexShrink={0}>
      <box
        flexDirection="row"
        justifyContent="space-between"
        border={["left"]}
        customBorderChars={barBorder}
        borderColor={theme().accent}
        backgroundColor={theme().input}
        paddingLeft={1}
        paddingRight={1}
        paddingTop={1}
        paddingBottom={1}
      >
        <text fg={theme().text} flexShrink={0}>
          <b>{`${props.count} selected`}</b>
        </text>
        <box flexDirection="row" gap={2} flexShrink={1}>
          <For each={buttons()}>
            {(b) => (
              <text
                fg={b.danger ? theme().error : theme().button}
                wrapMode="none"
                onMouseDown={(e) => {
                  if (e.button !== 0) return
                  e.stopPropagation()
                  b.run()
                }}
              >
                {props.width >= 70 && b.key ? `${b.label} ${b.key}` : b.label}
              </text>
            )}
          </For>
        </box>
      </box>
      <box flexDirection="row" justifyContent="flex-end" height={1} paddingLeft={1} paddingRight={1}>
        <text fg={theme().faint} wrapMode="none">
          {ellipsize(`Click messages to select${extend() ? `   ${extend()} extend` : ""}`, Math.max(8, props.width - 2))}
        </text>
      </box>
    </box>
  )
}
