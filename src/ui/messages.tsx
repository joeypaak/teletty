import type { BorderCharacters, Renderable } from "@opentui/core"
import { For, Match, onCleanup, Show, Switch } from "solid-js"
import { findMessage, type TelegramState } from "../state/reducer"
import { continues, displayName, messagePreview, originName } from "../state/selectors"
import { splitBlocks } from "../telegram/text"
import type { Chat, FormattedText, Message, MessageId } from "../telegram/types"
import { Avatar, AVATAR, type AvatarDisplay } from "./avatar"
import { barBorder } from "./borders"
import { clock, ellipsize } from "./format"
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
  revealed: (id: MessageId) => boolean
  register?: RegisterNode
  onReveal: (id: MessageId) => void
  /** Right-click on a message, at screen cell (x, y). */
  onMenu: (m: Message, x: number, y: number) => void
  onNeedMessage: (chatId: number, id: MessageId) => void
  onNeedFile: (fileId: number) => void
}

const isGroup = (c: Chat) => c.kind === "group" || c.kind === "supergroup"

/** Text of a message: formatted text, or a "[Photo]" style label with its caption. */
function MessageBody(props: { message: Message; reveal: boolean }) {
  const theme = useTheme()
  const label = () => {
    const c = props.message.content
    return c.kind === "unsupported" ? c.label : undefined
  }
  const text = (): FormattedText | undefined => {
    const c = props.message.content
    return c.kind === "text" ? c.text : c.caption
  }
  return (
    <box flexDirection="column" flexShrink={1} minWidth={0}>
      <Show when={label()}>{(l: () => string) => <text fg={theme().muted}>{`[${l()}]`}</text>}</Show>
      <Show when={text()}>{(t: () => FormattedText) => <RichText text={t()} reveal={props.reveal} />}</Show>
    </box>
  )
}

/** "Forwarded from …" and the replied-to message, above the text. */
function MessageContext(props: { m: Message; tg: TelegramState; width: number; onNeedMessage: MessagesProps["onNeedMessage"] }) {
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
        <box border={["left"]} customBorderChars={barBorder} borderColor={target() ? peerColor(target()!.sender.id) : theme().faint} paddingLeft={1}>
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

/** "edited", "sending…" or the failure, next to the time. */
function status(m: Message): { text: string; failed: boolean } {
  if (m.failed) return { text: "failed to send", failed: true }
  if (m.pending) return { text: "sending…", failed: false }
  return { text: (m.editDate ? "edited " : "") + clock(m.date), failed: false }
}

/** Per-message wiring: registration for the chat view, right-click, click to reveal spoilers (Q37). */
function wire(m: Message, props: MessagesProps) {
  onCleanup(() => props.register?.(m.id, undefined))
  const text = m.content.kind === "text" ? m.content.text : m.content.caption
  return {
    ref: (node: Renderable) => props.register?.(m.id, node),
    onMouseDown: (e: { button: number; x: number; y: number; stopPropagation: () => void }) => {
      if (e.button === 2) {
        e.stopPropagation()
        props.onMenu(m, e.x, e.y)
      } else if (text && hasSpoilers(text)) props.onReveal(m.id)
    },
  }
}

/** Avatar for a group sender, or a blank of the same size to keep blocks aligned. */
function SenderAvatar(props: { m: Message; tg: TelegramState; show: boolean; display: AvatarDisplay; onNeedFile: (id: number) => void }) {
  const photo = () => (props.m.sender.kind === "user" ? props.tg.users[props.m.sender.id]?.photo : props.tg.chats[props.m.sender.id]?.photo)
  return (
    <Show when={props.show} fallback={<box width={AVATAR.width} flexShrink={0} />}>
      <Avatar id={props.m.sender.id} title={displayName(props.tg, props.m.sender)} photo={photo()} tg={props.tg} display={props.display} onNeedFile={props.onNeedFile} />
    </Show>
  )
}

/**
 * Classic layout: messages left-aligned with an accent bar (yours in blue). A sender's
 * consecutive messages form one block: only the first has the name and time. In groups
 * the sender's picture sits beside the block.
 */
export function MessageList(props: MessagesProps) {
  const theme = useTheme()
  const withAvatars = () => isGroup(props.chat) && props.avatars !== "off"
  return (
    <For each={props.messages}>
      {(m, i) => {
        const w = wire(m, props)
        const first = () => !continues(props.messages[i() - 1], m)
        const st = () => status(m)
        const textWidth = () => props.width - 3 - (withAvatars() ? AVATAR.width + 1 : 0)
        return (
          <box ref={w.ref} onMouseDown={w.onMouseDown} flexDirection="row" gap={1} flexShrink={0} marginTop={first() ? 1 : 0}>
            <Show when={withAvatars()}>
              <SenderAvatar m={m} tg={props.tg} show={first() && !m.outgoing} display={props.avatars} onNeedFile={props.onNeedFile} />
            </Show>
            <box
              flexDirection="column"
              flexGrow={1}
              minWidth={0}
              paddingLeft={2}
              border={["left"]}
              customBorderChars={barBorder}
              borderColor={m.outgoing ? theme().outgoing : theme().incoming}
              backgroundColor={props.selected === m.id ? theme().surfaceHigh : undefined}
            >
              <Show when={first()}>
                <box flexDirection="row" gap={2}>
                  <text fg={m.outgoing ? theme().outgoing : isGroup(props.chat) ? peerColor(m.sender.id) : theme().text}>
                    <b>{displayName(props.tg, m.sender)}</b>
                  </text>
                  <text fg={st().failed ? theme().error : theme().faint}>{st().text}</text>
                </box>
              </Show>
              <MessageContext m={m} tg={props.tg} width={textWidth()} onNeedMessage={props.onNeedMessage} />
              <MessageBody message={m} reveal={props.revealed(m.id)} />
              <Show when={!first() && (m.editDate || m.pending || m.failed)}>
                <text fg={st().failed ? theme().error : theme().faint}>{st().text}</text>
              </Show>
            </box>
          </box>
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

/** A one-line plain message, short enough to put the time beside it. */
function inlineText(m: Message, room: number, time: string): boolean {
  if (m.content.kind !== "text" || m.replyTo || m.forwardedFrom) return false
  const blocks = splitBlocks(m.content.text)
  const only = blocks[0]
  return blocks.length === 1 && only?.kind === "text" && !only.text.text.includes("\n") && Bun.stringWidth(only.text.text) + 2 + time.length <= room
}

/**
 * Bubble layout: yours on the right, others on the left, at most ~70% of the width.
 * A sender's consecutive bubbles stack without gaps; the name shows on the first (groups
 * only) and the picture beside the last, like Telegram.
 */
export function MessageBubbles(props: MessagesProps) {
  const theme = useTheme()
  const withAvatars = () => isGroup(props.chat) && props.avatars !== "off"
  const maxText = () => Math.max(16, Math.floor(props.width * 0.7) - 4)

  return (
    <For each={props.messages}>
      {(m, i) => {
        const w = wire(m, props)
        const first = () => !continues(props.messages[i() - 1], m)
        const last = () => {
          const next = props.messages[i() + 1]
          return !next || !continues(m, next)
        }
        const showName = () => isGroup(props.chat) && !m.outgoing && first()
        const st = () => (m.failed ? { text: "failed", failed: true } : m.pending ? { text: "…", failed: false } : { text: (m.editDate ? "edited " : "") + clock(m.date), failed: false })
        const inline = () => inlineText(m, maxText(), st().text)
        const bg = () => (m.outgoing ? theme().bubbleOut : theme().bubbleIn)
        const Time = () => (
          <text fg={st().failed ? theme().error : theme().muted} flexShrink={0}>
            {st().text}
          </text>
        )
        return (
          <box
            ref={w.ref}
            onMouseDown={w.onMouseDown}
            flexDirection="row"
            gap={1}
            alignItems="flex-end"
            justifyContent={m.outgoing ? "flex-end" : "flex-start"}
            marginTop={first() ? 1 : 0}
            flexShrink={0}
            backgroundColor={props.selected === m.id ? theme().surfaceHigh : undefined}
          >
            <Show when={withAvatars() && !m.outgoing}>
              <SenderAvatar m={m} tg={props.tg} show={last()} display={props.avatars} onNeedFile={props.onNeedFile} />
            </Show>
            <box flexDirection="column" maxWidth={maxText() + 4} flexShrink={1}>
              <box height={1} border={["top", "left", "right"]} customBorderChars={bubbleTop} borderColor={bg()} />
              <box backgroundColor={bg()} paddingLeft={2} paddingRight={2} flexDirection="column">
                <Show when={showName()}>
                  <text fg={peerColor(m.sender.id)}>
                    <b>{displayName(props.tg, m.sender)}</b>
                  </text>
                </Show>
                <MessageContext m={m} tg={props.tg} width={maxText()} onNeedMessage={props.onNeedMessage} />
                <Switch>
                  <Match when={inline()}>
                    <box flexDirection="row" gap={2}>
                      <MessageBody message={m} reveal={props.revealed(m.id)} />
                      <Time />
                    </box>
                  </Match>
                  <Match when={!inline()}>
                    <MessageBody message={m} reveal={props.revealed(m.id)} />
                    <box flexDirection="row" justifyContent="flex-end">
                      <Time />
                    </box>
                  </Match>
                </Switch>
              </box>
              <box height={1} border={["bottom", "left", "right"]} customBorderChars={bubbleBottom} borderColor={bg()} />
            </box>
          </box>
        )
      }}
    </For>
  )
}
