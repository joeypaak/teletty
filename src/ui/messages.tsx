import type { BorderCharacters, Renderable } from "@opentui/core"
import { createSignal, For, onCleanup, Show } from "solid-js"
import { displayName } from "../state/selectors"
import type { TelegramState } from "../state/reducer"
import { splitBlocks } from "../telegram/text"
import type { Chat, FormattedText, Message, MessageId } from "../telegram/types"
import { barBorder } from "./borders"
import { clock } from "./format"
import { hasSpoilers, RichText } from "./rich-text"
import { peerColor, useTheme } from "./theme"

/** Lets the chat view find message boxes on screen (read marking, keeping the place while paging). */
export type RegisterNode = (id: MessageId, node: Renderable | undefined) => void

interface ListProps {
  tg: TelegramState
  messages: Message[]
  register?: RegisterNode
}

/** Text of a message: formatted text, or a "[Photo]" style label with its caption. */
function MessageBody(props: { message: Message; reveal: boolean }) {
  const theme = useTheme()
  const content = () => props.message.content
  const label = () => {
    const c = content()
    return c.kind === "unsupported" ? c.label : undefined
  }
  const text = (): FormattedText | undefined => {
    const c = content()
    return c.kind === "text" ? c.text : c.caption
  }
  return (
    <box flexDirection="column" flexShrink={1} minWidth={0}>
      <Show when={label()}>{(l: () => string) => <text fg={theme().muted}>{`[${l()}]`}</text>}</Show>
      <Show when={text()}>{(t: () => FormattedText) => <RichText text={t()} reveal={props.reveal} />}</Show>
    </box>
  )
}

/** Shared per-message wiring: registration for the chat view, and click-to-reveal spoilers (docs/PLAN.md, Q37). */
function useMessage(m: Message, register?: RegisterNode) {
  const [reveal, setReveal] = createSignal(false)
  const text = m.content.kind === "text" ? m.content.text : m.content.caption
  onCleanup(() => register?.(m.id, undefined))
  return {
    reveal,
    ref: (node: Renderable) => register?.(m.id, node),
    onMouseDown: () => {
      if (text && hasSpoilers(text)) setReveal(true)
    },
  }
}

/** Classic layout: every message left-aligned with an accent bar (yours in blue). */
export function MessageList(props: ListProps) {
  const theme = useTheme()
  return (
    <For each={props.messages}>
      {(m) => {
        const msg = useMessage(m, props.register)
        return (
          <box
            ref={msg.ref}
            onMouseDown={msg.onMouseDown}
            flexDirection="column"
            flexShrink={0}
            marginTop={1}
            paddingLeft={2}
            border={["left"]}
            customBorderChars={barBorder}
            borderColor={m.outgoing ? theme().outgoing : theme().incoming}
          >
            <box flexDirection="row" gap={2}>
              <text fg={m.outgoing ? theme().outgoing : theme().text}>
                <b>{displayName(props.tg, m.sender)}</b>
              </text>
              <text fg={theme().faint}>{m.pending ? "sending…" : clock(m.date)}</text>
            </box>
            <MessageBody message={m} reveal={msg.reveal()} />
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
  if (m.content.kind !== "text") return false
  const blocks = splitBlocks(m.content.text)
  const only = blocks[0]
  return blocks.length === 1 && only?.kind === "text" && !only.text.text.includes("\n") && Bun.stringWidth(only.text.text) + 2 + time.length <= room
}

/**
 * Bubble layout: yours on the right, others on the left, at most ~70% of the width.
 * Sender names appear only in groups. The time sits on the last line when it fits.
 */
export function MessageBubbles(props: ListProps & { chat: Chat; width: number }) {
  const theme = useTheme()
  const maxText = () => Math.max(16, Math.floor(props.width * 0.7) - 4)
  const isGroup = () => props.chat.kind === "group" || props.chat.kind === "supergroup"

  return (
    <For each={props.messages}>
      {(m, i) => {
        const msg = useMessage(m, props.register)
        const prev = () => props.messages[i() - 1]
        const sameSender = () => prev()?.sender.id === m.sender.id && prev()?.outgoing === m.outgoing
        const showName = () => isGroup() && !m.outgoing && !sameSender()
        const time = () => (m.pending ? "…" : clock(m.date))
        const inline = () => inlineText(m, maxText(), time())
        const bg = () => (m.outgoing ? theme().bubbleOut : theme().bubbleIn)
        return (
          <box
            ref={msg.ref}
            onMouseDown={msg.onMouseDown}
            flexDirection="row"
            justifyContent={m.outgoing ? "flex-end" : "flex-start"}
            marginTop={sameSender() ? 0 : 1}
            flexShrink={0}
          >
            <box flexDirection="column" maxWidth={maxText() + 4} flexShrink={1}>
              <box height={1} border={["top", "left", "right"]} customBorderChars={bubbleTop} borderColor={bg()} />
              <box backgroundColor={bg()} paddingLeft={2} paddingRight={2} flexDirection="column">
                <Show when={showName()}>
                  <text fg={peerColor(m.sender.id)}>
                    <b>{displayName(props.tg, m.sender)}</b>
                  </text>
                </Show>
                <Show
                  when={inline()}
                  fallback={
                    <>
                      <MessageBody message={m} reveal={msg.reveal()} />
                      <box flexDirection="row" justifyContent="flex-end">
                        <text fg={theme().muted}>{time()}</text>
                      </box>
                    </>
                  }
                >
                  <box flexDirection="row" gap={2}>
                    <MessageBody message={m} reveal={msg.reveal()} />
                    <text fg={theme().muted} flexShrink={0}>
                      {time()}
                    </text>
                  </box>
                </Show>
              </box>
              <box height={1} border={["bottom", "left", "right"]} customBorderChars={bubbleBottom} borderColor={bg()} />
            </box>
          </box>
        )
      }}
    </For>
  )
}
