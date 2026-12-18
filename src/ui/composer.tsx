import type { KeyBinding, TextareaRenderable } from "@opentui/core"
import { createEffect, createSignal, on, Show } from "solid-js"
import type { ComposeStore } from "../state/compose"
import { findMessage, type TelegramState } from "../state/reducer"
import { displayName, messagePreview } from "../state/selectors"
import type { ChatId } from "../telegram/types"
import { barBorder } from "./borders"
import { ellipsize } from "./format"
import { useTheme } from "./theme"

/** Most lines the box grows to before it scrolls (docs/PLAN.md, Q25). */
const MAX_LINES = 8

/**
 * Enter sends. Shift+Enter adds a line where the terminal reports it (kitty keyboard
 * protocol); Alt+Enter works everywhere. Pasting multi-line text keeps the lines.
 */
const keyBindings: KeyBinding[] = [
  { name: "return", action: "submit" },
  { name: "kpenter", action: "submit" },
  { name: "return", shift: true, action: "newline" },
  { name: "return", meta: true, action: "newline" },
  { name: "linefeed", action: "newline" },
]

/** The message box, with the reply or edit it belongs to shown above it. Always focused (no modes). */
export function Composer(props: { tg: TelegramState; chatId: ChatId; compose: ComposeStore; focused: boolean; width: number; onSubmit: (text: string) => void }) {
  const theme = useTheme()
  const state = props.compose.state
  let area: TextareaRenderable | undefined
  const [lines, setLines] = createSignal(1)

  // The textarea's own virtualLineCount stops at its current height, so count rows here:
  // each line takes ceil(width / box width) rows once wrapped.
  const measure = () => {
    if (!area || area.isDestroyed) return
    const width = Math.max(1, area.width)
    const rows = area.plainText.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(Bun.stringWidth(line) / width)), 0)
    setLines(Math.max(1, Math.min(MAX_LINES, Math.max(rows, area.virtualLineCount))))
  }
  // Text put in from outside (a draft, the message being edited, cleared after sending).
  createEffect(
    on(
      () => state.load.seq,
      () => {
        if (!area || area.isDestroyed) return
        area.setText(state.load.text)
        area.cursorOffset = state.load.text.length
        measure()
      },
    ),
  )

  const target = () => {
    const id = state.editing ?? state.replyTo
    return id === undefined ? undefined : findMessage(props.tg, props.chatId, id)
  }
  const barLabel = () => (state.editing !== undefined ? "Edit message" : `Reply to ${target() ? displayName(props.tg, target()!.sender) : "message"}`)

  return (
    <box flexDirection="column" flexShrink={0}>
      <Show when={state.editing !== undefined || state.replyTo !== undefined}>
        <box flexDirection="row" gap={1} paddingLeft={2} paddingRight={1} backgroundColor={theme().surface}>
          <text fg={theme().accent} flexShrink={0}>
            {state.editing !== undefined ? "✎" : "↩"}
          </text>
          <text fg={theme().accent} flexShrink={0}>
            {barLabel()}
          </text>
          <text fg={theme().muted} flexGrow={1} wrapMode="none">
            {target() ? ellipsize(messagePreview(target()!), Math.max(4, props.width - barLabel().length - 12)) : ""}
          </text>
          <text fg={theme().button} flexShrink={0} onMouseDown={() => (state.editing !== undefined ? props.compose.cancelEdit() : props.compose.cancel())}>
            {" × "}
          </text>
        </box>
      </Show>
      <box
        border={["left"]}
        customBorderChars={barBorder}
        borderColor={props.focused ? theme().accent : theme().divider}
        backgroundColor={theme().input}
        paddingLeft={1}
        paddingRight={1}
        paddingTop={1}
        paddingBottom={1}
        flexShrink={0}
      >
        <textarea
          ref={(el: TextareaRenderable) => {
            area = el
            if (state.load.text) {
              el.setText(state.load.text)
              el.cursorOffset = state.load.text.length
            }
            queueMicrotask(measure)
          }}
          focused={props.focused}
          height={lines()}
          wrapMode="word"
          placeholder={state.editing !== undefined ? "Edit the message…" : "Write a message…"}
          backgroundColor={theme().input}
          focusedBackgroundColor={theme().input}
          textColor={theme().text}
          focusedTextColor={theme().text}
          placeholderColor={theme().faint}
          cursorColor={theme().accent}
          keyBindings={keyBindings}
          onContentChange={() => {
            props.compose.typed(area?.plainText ?? "")
            measure()
          }}
          onSizeChange={measure}
          onSubmit={() => {
            const text = area?.plainText ?? ""
            if (text.trim()) props.onSubmit(text)
          }}
        />
      </box>
    </box>
  )
}
