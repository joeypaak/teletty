import { MessageExtras } from "./interactions"
import type { BorderCharacters, ColorInput, Renderable } from "@opentui/core"
import { createMemo, For, Match, onCleanup, Show, Switch } from "solid-js"
import { findMessage, type TelegramState } from "../state/reducer"
import { albumAt, contentText, continues, displayName, messagePreview, originName, outgoingReceipt, type OutgoingReceipt } from "../state/selectors"
import { splitBlocks } from "../telegram/text"
import type { Chat, FormattedText, Media, Message, MessageId, MessageSender } from "../telegram/types"
import { Avatar, AVATAR, type AvatarDisplay } from "./avatar"
import { barBorder } from "./borders"
import { clock, ellipsize } from "./format"
import { AlbumView, type MediaContext, MediaView, StickerView } from "./media"
import { hasSpoilers, RichText } from "./rich-text"
import { peerColor, useTheme } from "./theme"

/** Lets the chat view find message boxes on screen (read marking, keeping the place while paging). */
export type RegisterNode = (id: MessageId, node: Renderable | undefined) => void

export interface MessagesProps {
  tg: TelegramState
  chat: Chat
  messages: Message[]
  /** Usable width of the message area. */
  width: number
  avatars: AvatarDisplay
  selected?: MessageId
  /** Id of the oldest unread message: renders an "Unread messages" line right above it. */
  unreadId?: MessageId
  /** Lets the chat view scroll the "Unread messages" line to the top of the viewport. */
  registerUnread?: (node: Renderable | undefined, prev?: Renderable) => void
  revealed: (id: MessageId) => boolean
  register?: RegisterNode
  onReveal: (id: MessageId) => void
  /** Right-click on a message, at screen cell (x, y). */
  onMenu: (m: Message, x: number, y: number) => void
  onNeedMessage: (chatId: number, id: MessageId) => void
  onNeedFile: (fileId: number, priority?: number) => void
  /** Draw photos and videos in the terminal (`media.images = "inline"`). */
  images: boolean
  onOpenMedia: (m: Message, media: Media) => void
  onCancelDownload: (fileId: number) => void
  /** Click on a reply's quote: go to the original message. */
  onJump: (chatId: number, id: MessageId) => void
  /** Click on a message sender's avatar or name: open their profile. */
  onOpenSender?: (sender: MessageSender) => void
  /** Selection mode: each message gets a checkbox and a click picks it instead. Callers leave the checkbox 2 columns. */
  picking?: boolean
  picked?: (id: MessageId) => boolean
  onPick?: (m: Message) => void
}

/** Highlighted: picked while selecting, else the message picked with Ctrl+↑/↓ or right-click. */
const lit = (props: MessagesProps, m: Message) => (props.picking ? !!props.picked?.(m.id) : props.selected === m.id)

/** Selection-mode checkbox: ◉ picked, ○ not; the keyboard cursor's is in the accent color. */
function PickMark(props: { list: MessagesProps; m: Message; width: number }) {
  const theme = useTheme()
  const picked = () => !!props.list.picked?.(props.m.id)
  return (
    <box width={props.width} flexShrink={0} alignSelf="center">
      <text fg={picked() || props.list.selected === props.m.id ? theme().accent : theme().faint}>{picked() ? "◉" : "○"}</text>
    </box>
  )
}

const mediaContext = (props: MessagesProps): MediaContext => ({
  get tg() {
    return props.tg
  },
  get images() {
    return props.images
  },
  revealed: (id) => props.revealed(id),
  onReveal: (id) => props.onReveal(id),
  onOpen: (m, media) => props.onOpenMedia(m, media),
  onCancel: (id) => props.onCancelDownload(id),
  onMenu: (m, x, y) => props.onMenu(m, x, y),
  onNeedFile: (id, priority) => props.onNeedFile(id, priority),
})

const isGroup = (c: Chat) => c.kind === "group" || c.kind === "supergroup"

/**
 * What a message shows: its media (or the whole album), a sticker, a "[Poll]" style
 * label for what teletty can't draw yet, then the text or caption.
 */
function MessageBody(props: { message: Message; reveal: boolean; album?: Message[]; width: number; media: MediaContext }) {
  const theme = useTheme()
  const c = () => props.message.content
  const label = () => {
    const content = c()
    return content.kind === "unsupported" ? content.label : undefined
  }
  const media = (): Media | undefined => {
    const content = c()
    return content.kind === "media" ? content.media : undefined
  }
  // An album's caption is whichever of its messages has one.
  const text = (): FormattedText | undefined => {
    for (const m of props.album ?? [props.message]) {
      const t = contentText(m.content)
      if (t?.text) return t
    }
    return undefined
  }
  return (
    <box flexDirection="column" flexShrink={1} minWidth={0} gap={0}>
      <Switch>
        <Match when={props.album}>{(album: () => Message[]) => <AlbumView ctx={props.media} messages={album()} width={props.width} />}</Match>
        <Match when={media()}>{(m: () => Media) => <MediaView ctx={props.media} message={props.message} media={m()} width={props.width} />}</Match>
      </Switch>
      <Show when={c().kind === "sticker" ? (c() as Extract<Message["content"], { kind: "sticker" }>) : undefined}>
        {(s: () => Extract<Message["content"], { kind: "sticker" }>) => <StickerView ctx={props.media} emoji={s().emoji} sticker={s().sticker} />}
      </Show>
      <Show when={label()}>{(l: () => string) => <text fg={theme().muted}>{`[${l()}]`}</text>}</Show>
      <Show when={text()}>{(t: () => FormattedText) => <RichText text={t()} reveal={props.reveal} />}</Show>
      <MessageExtras message={props.message} width={props.width} />
    </box>
  )
}

/** "Forwarded from …" and the replied-to message, above the text. */
function MessageContext(props: { m: Message; tg: TelegramState; width: number; onNeedMessage: MessagesProps["onNeedMessage"]; onJump: MessagesProps["onJump"] }) {
  const theme = useTheme()
  const target = () => {
    const r = props.m.replyTo
    if (!r) return undefined
    const found = findMessage(props.tg, r.chatId, r.messageId)
    if (!found) props.onNeedMessage(r.chatId, r.messageId)
    return found
  }
  return (
    <>
      <Show when={props.m.forwardedFrom}>
        {(o: () => NonNullable<Message["forwardedFrom"]>) => (
          <text fg={theme().muted} wrapMode="none">
            <i>{ellipsize(`Forwarded from ${originName(props.tg, o())}`, props.width)}</i>
          </text>
        )}
      </Show>
      <Show when={props.m.replyTo}>
        <box
          border={["left"]}
          customBorderChars={barBorder}
          borderColor={target() ? peerColor(target()!.sender.id) : theme().faint}
          paddingLeft={1}
          onMouseDown={(e) => {
            if (e.button !== 0 || !props.m.replyTo) return
            e.stopPropagation()
            props.onJump(props.m.replyTo.chatId, props.m.replyTo.messageId)
          }}
        >
          <Show when={target()} fallback={<text fg={theme().faint}>Reply to a message</text>}>
            {(t: () => Message) => (
              <text wrapMode="none">
                <span style={{ fg: peerColor(t().sender.id) }}>{displayName(props.tg, t().sender)}</span>
                <span style={{ fg: theme().muted }}>{"  " + ellipsize(messagePreview(t()), Math.max(4, props.width - displayName(props.tg, t().sender).length - 5))}</span>
              </text>
            )}
          </Show>
        </box>
      </Show>
    </>
  )
}

interface MessageStatus {
  text: string
  mark: string
  read: boolean
  failed: boolean
}

/** "edited", "sending…" or the failure, plus read checkmarks (✓ / ✓✓) for outgoing messages. */
function messageStatus(
  tg: TelegramState,
  chat: Chat,
  m: Message,
  compact: boolean,
  album?: readonly Message[],
): { receipt: OutgoingReceipt | undefined; status: MessageStatus } {
  const receipt = outgoingReceipt(tg, chat, m, album)
  if (receipt === "failed" || m.failed) {
    return { receipt, status: { text: compact ? "failed" : "failed to send", mark: "", read: false, failed: true } }
  }
  if (receipt === "pending" || m.pending) {
    return { receipt, status: { text: compact ? "…" : "sending…", mark: "", read: false, failed: false } }
  }
  const text = (m.editDate ? "edited " : "") + clock(m.date)
  const mark = receipt === "read" ? " ✓✓" : receipt === "sent" ? " ✓" : ""
  return { receipt, status: { text, mark, read: receipt === "read", failed: false } }
}

function StatusText(props: { status: MessageStatus; baseColor: ColorInput; flexShrink?: number }) {
  const theme = useTheme()
  return (
    <text fg={props.status.failed ? theme().error : props.baseColor} flexShrink={props.flexShrink} wrapMode="none">
      {props.status.text}
      <span style={{ fg: props.status.read ? theme().accent : theme().muted }}>{props.status.mark}</span>
    </text>
  )
}

/**
 * Per-message wiring: registration for the chat view, right-click, click to reveal spoilers (Q37).
 * An album registers all its messages on the one box, so they're marked read together.
 */
function wire(m: Message, props: MessagesProps, album: () => Message[] | undefined) {
  const ids = () => (album() ?? [m]).map((x) => x.id)
  onCleanup(() => ids().forEach((id) => props.register?.(id, undefined)))
  const text = contentText(m.content)
  return {
    ref: (node: Renderable) => ids().forEach((id) => props.register?.(id, node)),
    onMouseDown: (e: { button: number; x: number; y: number; stopPropagation: () => void }) => {
      if (e.button === 0 && props.picking && props.onPick) {
        e.stopPropagation()
        props.onPick(m)
      } else if (e.button === 2) {
        e.stopPropagation()
        props.onMenu(m, e.x, e.y)
      } else if (text && hasSpoilers(text)) props.onReveal(m.id)
    },
  }
}

/** Avatar for a group sender, or a blank of the same size to keep blocks aligned. */
function SenderAvatar(props: { m: Message; tg: TelegramState; show: boolean; display: AvatarDisplay; onNeedFile: (id: number) => void; onClick?: () => void }) {
  const photo = () => (props.m.sender.kind === "user" ? props.tg.users[props.m.sender.id]?.photo : props.tg.chats[props.m.sender.id]?.photo)
  return (
    <Show when={props.show} fallback={<box width={AVATAR.width} flexShrink={0} />}>
      <box
        flexShrink={0}
        onMouseDown={(e) => {
          if (e.button === 0 && props.onClick) {
            e.stopPropagation()
            props.onClick()
          }
        }}
      >
        <Avatar id={props.m.sender.id} title={displayName(props.tg, props.m.sender)} photo={photo()} tg={props.tg} display={props.display} onNeedFile={props.onNeedFile} />
      </box>
    </Show>
  )
}

/** Horizontal divider placed right above the oldest unread message when opening an unread chat. */
function UnreadDivider(props: { width: number; register?: (node: Renderable | undefined, prev?: Renderable) => void }) {
  const theme = useTheme()
  const label = " Unread messages "
  const side = () => Math.max(0, Math.floor((props.width - label.length) / 2))
  const right = () => Math.max(0, props.width - label.length - side())
  let el: Renderable | undefined
  onCleanup(() => props.register?.(undefined, el))
  return (
    <box
      ref={(node: Renderable) => {
        el = node
        props.register?.(node)
      }}
      flexDirection="row"
      marginTop={1}
      flexShrink={0}
    >
      <text fg={theme().divider} wrapMode="none">{"─".repeat(side())}</text>
      <text fg={theme().accent} wrapMode="none">{label}</text>
      <text fg={theme().divider} wrapMode="none">{"─".repeat(right())}</text>
    </box>
  )
}

/**
 * Classic layout: messages left-aligned with an accent bar (yours in blue). A sender's
 * consecutive messages form one block: only the first has the name and time, with the
 * sender's picture (yours included) beside it.
 */
export function MessageList(props: MessagesProps) {
  const theme = useTheme()
  const media = mediaContext(props)
  // Every sender's picture, yours too: the list labels every block (unlike bubbles).
  const withAvatars = () => props.avatars !== "off"
  return (
    <For each={props.messages}>
      {(m, i) => {
        const prev = () => props.messages[i() - 1]
        const album = () => albumAt(props.messages, i())
        const w = wire(m, props, album)
        const isFirstUnread = () => props.unreadId === m.id
        const first = () => isFirstUnread() || !continues(prev(), m)
        const info = () => messageStatus(props.tg, props.chat, m, false, album())
        const receiptChanged = () => {
          if (first()) return false
          const cur = info().receipt
          if (cur !== "sent" && cur !== "read") return false
          const p = prev()
          return !p || outgoingReceipt(props.tg, props.chat, p) !== cur
        }
        const showFooter = () => !first() && !receiptChanged() && !!(m.editDate || m.pending || m.failed || info().receipt === "pending" || info().receipt === "failed")
        const textWidth = () => props.width - 3 - (withAvatars() ? AVATAR.width + 1 : 0)
        return (
          <Show when={album()?.length !== 0}>
          <Show when={isFirstUnread()}>
            <UnreadDivider width={props.width} register={props.registerUnread} />
          </Show>
          <box ref={w.ref} onMouseDown={w.onMouseDown} flexDirection="row" gap={1} flexShrink={0} marginTop={first() ? 1 : 0}>
            <Show when={props.picking}>
              <PickMark list={props} m={m} width={1} />
            </Show>
            <Show when={withAvatars()}>
              <SenderAvatar m={m} tg={props.tg} show={first()} display={props.avatars} onNeedFile={props.onNeedFile} onClick={props.onOpenSender ? () => props.onOpenSender?.(m.sender) : undefined} />
            </Show>
            <box
              flexDirection="column"
              flexGrow={1}
              minWidth={0}
              paddingLeft={2}
              border={["left"]}
              customBorderChars={barBorder}
              borderColor={m.outgoing ? theme().outgoing : theme().incoming}
              backgroundColor={lit(props, m) ? theme().surfaceHigh : undefined}
            >
              <Show when={first()}>
                <box flexDirection="row" gap={2}>
                  <text
                    fg={m.outgoing ? theme().outgoing : isGroup(props.chat) ? peerColor(m.sender.id) : theme().text}
                    onMouseDown={(e) => {
                      if (e.button === 0 && props.onOpenSender) {
                        e.stopPropagation()
                        props.onOpenSender(m.sender)
                      }
                    }}
                  >
                    <b>{displayName(props.tg, m.sender)}</b>
                  </text>
                  <StatusText status={info().status} baseColor={theme().faint} />
                </box>
              </Show>
              <Show when={receiptChanged()}>
                <StatusText status={info().status} baseColor={theme().faint} />
              </Show>
              <MessageContext m={m} tg={props.tg} width={textWidth()} onNeedMessage={props.onNeedMessage} onJump={props.onJump} />
              <MessageBody message={m} reveal={props.revealed(m.id)} album={album()} width={textWidth()} media={media} />
              <Show when={showFooter()}>
                <StatusText status={info().status} baseColor={theme().faint} />
              </Show>
            </box>
          </box>
          </Show>
        )
      }}
    </For>
  )
}

/** Half-block outline that gives bubbles softly rounded corners; drawn in the bubble color. */
const bubbleBorder: BorderCharacters = {
  topLeft: "▗",
  topRight: "▖",
  bottomLeft: "▝",
  bottomRight: "▘",
  horizontal: " ",
  vertical: "█",
  topT: "▄",
  bottomT: "▀",
  leftT: "█",
  rightT: "█",
  cross: "█",
}
const bubbleTop = { ...bubbleBorder, horizontal: "▄" }
const bubbleBottom = { ...bubbleBorder, horizontal: "▀" }

/** Minimum bubble width for a single line of text and its timestamp. */
function inlineWidth(m: Message, time: string): number {
  if (m.reactions?.length || m.buttons?.length || m.content.kind !== "text" || m.replyTo || m.forwardedFrom) return Infinity
  const blocks = splitBlocks(m.content.text)
  const only = blocks[0]
  if (blocks.length !== 1 || only?.kind !== "text" || only.text.text.includes("\n")) return Infinity
  return Bun.stringWidth(only.text.text) + 2 + Bun.stringWidth(time)
}

/**
 * Bubble layout: yours on the right, others on the left, at most ~70% of the width.
 * A sender's consecutive bubbles stack without gaps; the name shows on the first (groups
 * only) and the picture beside the last, like Telegram.
 */
export function MessageBubbles(props: MessagesProps) {
  const theme = useTheme()
  const media = mediaContext(props)
  const withAvatars = () => isGroup(props.chat) && props.avatars !== "off"
  const maxText = createMemo(() => Math.max(16, Math.floor(props.width * 0.7) - 4))

  return (
    <For each={props.messages}>
      {(m, i) => {
        const album = () => albumAt(props.messages, i())
        const w = wire(m, props, album)
        const isFirstUnread = () => props.unreadId === m.id
        const first = () => isFirstUnread() || !continues(props.messages[i() - 1], m)
        const last = () => {
          // The message after the album, if this starts one.
          const next = props.messages[i() + Math.max(1, album()?.length ?? 1)]
          return !next || props.unreadId === next.id || !continues(m, next)
        }
        const showName = () => isGroup(props.chat) && !m.outgoing && first()
        const info = () => messageStatus(props.tg, props.chat, m, true, album())
        const required = createMemo(() => inlineWidth(m, info().status.text + info().status.mark))
        const inline = () => required() <= maxText()
        const bg = () => (m.outgoing ? theme().bubbleOut : theme().bubbleIn)
        const Time = () => <StatusText status={info().status} baseColor={theme().muted} flexShrink={0} />
        return (
          <Show when={album()?.length !== 0}>
          <Show when={isFirstUnread()}>
            <UnreadDivider width={props.width} register={props.registerUnread} />
          </Show>
          <box
            ref={w.ref}
            onMouseDown={w.onMouseDown}
            flexDirection="row"
            gap={0}
            alignItems="flex-end"
            justifyContent={m.outgoing ? "flex-end" : "flex-start"}
            marginTop={first() ? 1 : 0}
            flexShrink={0}
          >
            <Show when={props.picking}>
              <PickMark list={props} m={m} width={2} />
              <Show when={m.outgoing}>
                <box flexGrow={1} />
              </Show>
            </Show>
            <Show when={withAvatars() && !m.outgoing}>
              <SenderAvatar m={m} tg={props.tg} show={last()} display={props.avatars} onNeedFile={props.onNeedFile} onClick={props.onOpenSender ? () => props.onOpenSender?.(m.sender) : undefined} />
            </Show>
            {/* A one-cell margin around the bubble, filled in while the message is selected. */}
            <box
              flexDirection="column"
              maxWidth={maxText() + 6}
              flexShrink={1}
              paddingLeft={1}
              paddingRight={1}
              backgroundColor={lit(props, m) ? theme().surfaceHigh : undefined}
            >
              <box height={1} border={["top", "left", "right"]} customBorderChars={bubbleTop} borderColor={bg()} />
              <box backgroundColor={bg()} paddingLeft={2} paddingRight={2} flexDirection="column">
                <Show when={showName()}>
                  <text
                    fg={peerColor(m.sender.id)}
                    onMouseDown={(e) => {
                      if (e.button === 0 && props.onOpenSender) {
                        e.stopPropagation()
                        props.onOpenSender(m.sender)
                      }
                    }}
                  >
                    <b>{displayName(props.tg, m.sender)}</b>
                  </text>
                </Show>
                <MessageContext m={m} tg={props.tg} width={maxText()} onNeedMessage={props.onNeedMessage} onJump={props.onJump} />
                <Switch>
                  <Match when={inline()}>
                    <box flexDirection="row" gap={2}>
                      <MessageBody message={m} reveal={props.revealed(m.id)} album={album()} width={maxText()} media={media} />
                      <Time />
                    </box>
                  </Match>
                  <Match when={!inline()}>
                    <MessageBody message={m} reveal={props.revealed(m.id)} album={album()} width={maxText()} media={media} />
                    <box flexDirection="row" justifyContent="flex-end">
                      <Time />
                    </box>
                  </Match>
                </Switch>
              </box>
              <box height={1} border={["bottom", "left", "right"]} customBorderChars={bubbleBottom} borderColor={bg()} />
            </box>
          </box>
          </Show>
        )
      }}
    </For>
  )
}
