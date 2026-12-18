import { For, Show } from "solid-js"
import { displayName } from "../state/selectors"
import type { TelegramState } from "../state/reducer"
import type { Chat, Message } from "../telegram/types"
import { barBorder } from "./borders"
import { clock, messageBody } from "./format"
import { peerColor, useTheme } from "./theme"
import type { BorderCharacters } from "@opentui/core"

/** Classic layout: every message left-aligned with an accent bar (yours in blue). */
export function MessageList(props: { tg: TelegramState; messages: Message[] }) {
  const theme = useTheme()
  return (
    <For each={props.messages}>
      {(m) => (
        <box flexDirection="column" marginTop={1} paddingLeft={1} border={["left"]} customBorderChars={barBorder} borderColor={m.outgoing ? theme().outgoing : theme().incoming}>
          <box flexDirection="row" gap={2}>
            <text fg={m.outgoing ? theme().outgoing : theme().text}>
              <b>{displayName(props.tg, m.sender)}</b>
            </text>
            <text fg={theme().faint}>{m.pending ? "sending…" : clock(m.date)}</text>
          </box>
          <text fg={theme().text} wrapMode="word">
            {messageBody(m)}
          </text>
        </box>
      )}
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

/**
 * Bubble layout: yours on the right, others on the left, at most ~70% of the width.
 * Sender names appear only in groups. The time sits on the last line when it fits.
 */
export function MessageBubbles(props: { tg: TelegramState; chat: Chat; messages: Message[]; width: number }) {
  const theme = useTheme()
  const maxText = () => Math.max(16, Math.floor(props.width * 0.7) - 2)
  const isGroup = () => props.chat.kind === "group" || props.chat.kind === "supergroup"

  return (
    <For each={props.messages}>
      {(m, i) => {
        const prev = () => props.messages[i() - 1]
        const sameSender = () => prev()?.sender.id === m.sender.id && prev()?.outgoing === m.outgoing
        const showName = () => isGroup() && !m.outgoing && !sameSender()
        const time = () => (m.pending ? "…" : clock(m.date))
        const body = () => messageBody(m)
        // Short single-line messages get the time on the same line, like Telegram.
        const inline = () => !body().includes("\n") && Bun.stringWidth(body()) + 2 + time().length <= maxText()
        const bg = () => (m.outgoing ? theme().bubbleOut : theme().bubbleIn)
        return (
          <box flexDirection="row" justifyContent={m.outgoing ? "flex-end" : "flex-start"} marginTop={sameSender() ? 0 : 1} flexShrink={0}>
            <box flexDirection="column" maxWidth={maxText() + 2} flexShrink={1}>
              <box height={1} border={["top", "left", "right"]} customBorderChars={bubbleTop} borderColor={bg()} />
              <box backgroundColor={bg()} paddingLeft={1} paddingRight={1} flexDirection="column">
                <Show when={showName()}>
                  <text fg={peerColor(m.sender.id)}>
                    <b>{displayName(props.tg, m.sender)}</b>
                  </text>
                </Show>
                <Show
                  when={inline()}
                  fallback={
                    <>
                      <text fg={theme().text} wrapMode="word">
                        {body()}
                      </text>
                      <box flexDirection="row" justifyContent="flex-end">
                        <text fg={theme().muted}>{time()}</text>
                      </box>
                    </>
                  }
                >
                  <box flexDirection="row" gap={2}>
                    <text fg={theme().text}>{body()}</text>
                    <text fg={theme().muted}>{time()}</text>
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