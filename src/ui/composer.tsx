import { useBindings } from "@opentui/keymap/solid"
import { bindingsFor, type CommandName } from "./keys"
import type { KeyBinding, TextareaRenderable } from "@opentui/core"
import { createEffect, createSignal, For, on, Show } from "solid-js"
import type { ComposeStore } from "../state/compose"
import { findMessage, type TelegramState } from "../state/reducer"
import { displayName, messagePreview } from "../state/selectors"
import type { ChatId } from "../telegram/types"
import { kindLabel, MAX_ATTACHMENTS, parsePastedFilePaths } from "./attachments"
import { barBorder } from "./borders"
import { ellipsize, fileSize } from "./format"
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

const formats = {
  "format.bold": "**",
  "format.italic": "__",
  "format.strike": "~~",
  "format.spoiler": "||",
  "format.code": "`",
  "format.link": "[",
} as const
const formatCommands = Object.keys(formats) as (keyof typeof formats)[]

/** Use OpenTUI's selection replacement so a formatting edit can be undone. */
function format(area: TextareaRenderable, command: keyof typeof formats) {
  const selection = area.getSelection()
  const selected = area.getSelectedText()
  const link = command === "format.link"
  const block = command === "format.code" && selected.includes("\n")
  const left = block ? "```\n" : formats[command]
  const right = link ? "]()" : block ? "\n```" : left
  const start = selection?.start ?? area.cursorOffset

  // A second press at the closing delimiter resumes plain text.
  if (!selection && !link && start >= left.length && area.getTextRange(0, start).includes(left) && area.getTextRange(start, start + right.length) === right) {
    area.cursorOffset = start + right.length
    return
  }
  if (selection && !link && selected.startsWith(left) && selected.endsWith(right) && selected.length >= left.length + right.length) {
    area.insertText(selected.slice(left.length, -right.length))
    return
  }

  area.insertText(left + selected + right)
  // The markers are ASCII; leave selected Unicode text in the editor's native cell coordinates.
  if (!selection) area.cursorOffset = start + left.length
  else if (link) area.cursorOffset -= 1
}

/** The message box, with staged attachments and reply/edit bars above it. Always focused (no modes). */
export function Composer(props: {
  keys: Record<CommandName, string[]>
  tg: TelegramState
  chatId: ChatId
  compose: ComposeStore
  focused: boolean
  width: number
  onSubmit: (text: string) => void
  onAttach: () => void
  onPasteFiles?: (paths: string[]) => void
  onPasteEmpty?: () => void
  onMenu?: (x: number, y: number) => void
}) {
  const theme = useTheme()
  const state = props.compose.state
  let area: TextareaRenderable | undefined
  const [lines, setLines] = createSignal(1)

  useBindings(() => ({
    commands: formatCommands.map(name => ({
      name, run: () => { if (area && !area.isDestroyed) format(area, name) },
    })),
    bindings: props.focused ? bindingsFor(props.keys, formatCommands) : [],
  }))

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
        area.cursorOffset = area.editBuffer.stringIndexToCellOffset(state.load.text.length)
        measure()
      },
    ),
  )
  // Text inserted at the cursor (e.g. Ctrl+V / Cmd+V or right-click → Paste).
  createEffect(
    on(
      () => state.insert.seq,
      () => {
        if (!area || area.isDestroyed || !state.insert.text) return
        area.insertText(state.insert.text)
        props.compose.typed(area.plainText)
        measure()
      },
      { defer: true },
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
      <Show when={state.attachments.length > 0}>
        <box flexDirection="column" backgroundColor={theme().surface} paddingLeft={2} paddingRight={1}>
          <For each={state.attachments}>
            {(item, i) => {
              const toggleLabel = () => (item.kind === "document" ? `as ${kindLabel(item.detectedKind).toLowerCase()}` : "as file")
              return (
                <box flexDirection="row" gap={1} height={1}>
                  <text fg={theme().accent} flexShrink={0}>
                    {kindLabel(item.kind)}
                  </text>
                  <text fg={theme().text} flexGrow={1} wrapMode="none">
                    {ellipsize(`${item.name} (${fileSize(item.size)})`, Math.max(8, props.width - 34))}
                  </text>
                  <Show when={item.detectedKind !== "document"}>
                    <text
                      fg={theme().muted}
                      flexShrink={0}
                      onMouseDown={(e) => {
                        if (e.button === 0) {
                          e.stopPropagation()
                          props.compose.toggleAttachmentAsFile(i())
                        }
                      }}
                    >
                      {`[${toggleLabel()}]`}
                    </text>
                  </Show>
                  <Show when={item.kind !== "document"}>
                    <text
                      fg={item.spoiler ? theme().accent : theme().muted}
                      flexShrink={0}
                      onMouseDown={(e) => {
                        if (e.button === 0) {
                          e.stopPropagation()
                          props.compose.toggleAttachmentSpoiler(i())
                        }
                      }}
                    >
                      {item.spoiler ? "[spoiler ✓]" : "[spoiler]"}
                    </text>
                  </Show>
                  <text
                    fg={theme().button}
                    flexShrink={0}
                    onMouseDown={(e) => {
                      if (e.button === 0) {
                        e.stopPropagation()
                        props.compose.removeAttachment(i())
                      }
                    }}
                  >
                    {" × "}
                  </text>
                </box>
              )
            }}
          </For>
          <Show when={state.attachments.length < MAX_ATTACHMENTS}>
            <box flexDirection="row" justifyContent="space-between" height={1}>
              <text
                fg={theme().accent}
                onMouseDown={(e) => {
                  if (e.button === 0) {
                    e.stopPropagation()
                    props.onAttach()
                  }
                }}
              >
                + Add another
              </text>
              <text fg={theme().faint}>
                {`${state.attachments.length}/${MAX_ATTACHMENTS}`}
              </text>
            </box>
          </Show>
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
        onMouseDown={(e) => {
          if (e.button === 2) {
            e.stopPropagation()
            props.onMenu?.(e.x, e.y)
          }
        }}
      >
        <textarea
          ref={(el: TextareaRenderable) => {
            area = el
            if (state.load.text) {
              el.setText(state.load.text)
              el.cursorOffset = el.editBuffer.stringIndexToCellOffset(state.load.text.length)
            }
            queueMicrotask(() => {
              if (!el.isDestroyed && props.focused) el.focus()
              measure()
            })
          }}
          focused={props.focused}
          height={lines()}
          wrapMode="word"
          placeholder={state.editing !== undefined ? "Edit the message…" : state.attachments.length > 0 ? "Add a caption…" : "Write a message…"}
          backgroundColor={theme().input}
          focusedBackgroundColor={theme().input}
          textColor={theme().text}
          focusedTextColor={theme().text}
          placeholderColor={theme().faint}
          cursorColor={theme().accent}
          keyBindings={keyBindings}
          onPaste={(event) => {
            const text = new TextDecoder().decode(event.bytes)
            if (text.length === 0) {
              event.preventDefault()
              props.onPasteEmpty?.()
              return
            }
            const paths = parsePastedFilePaths(text)
            if (paths.length > 0) {
              event.preventDefault()
              props.onPasteFiles?.(paths)
            }
          }}
          onContentChange={() => {
            props.compose.typed(area?.plainText ?? "")
            measure()
          }}
          onSizeChange={measure}
          onSubmit={() => {
            const text = area?.plainText ?? ""
            if (text.trim() || state.attachments.length > 0) props.onSubmit(text)
          }}
        />
      </box>
    </box>
  )
}
