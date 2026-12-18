import { createStore } from "solid-js/store"
import type { MessageId } from "../telegram/types"

export interface ComposeState {
  /** Text in the message box (markdown). */
  text: string
  /** Message picked with Ctrl+↑/↓ (or the last one right-clicked). */
  selected?: MessageId
  replyTo?: MessageId
  /** Message being edited; the box holds its text. */
  editing?: MessageId
  /** Text to put in the box. The composer applies it whenever `seq` changes. */
  load: { text: string; seq: number }
  /** Messages whose spoilers were revealed (click, or "Reveal spoilers" in the menu). */
  revealed: Record<MessageId, true>
}

/**
 * State of the message box for the open chat: reply/edit mode, the selected message,
 * and the text (mirrored from the textarea so drafts and shortcuts can read it).
 */
export function createComposeStore() {
  const [state, setState] = createStore<ComposeState>({ text: "", load: { text: "", seq: 0 }, revealed: {} })
  // What was in the box before editing started, restored when the edit is cancelled or sent.
  let beforeEdit: { text: string; replyTo?: MessageId } | undefined

  const compose = {
    state,
    /** The user typed. */
    typed: (text: string) => setState("text", text),
    /** Replace the box's text. */
    setText(text: string) {
      setState({ text, load: { text, seq: state.load.seq + 1 } })
    },
    select: (id: MessageId | undefined) => setState("selected", id),
    reveal: (id: MessageId) => setState("revealed", id, true),
    reply(id: MessageId) {
      if (state.editing !== undefined) compose.cancelEdit()
      setState({ replyTo: id, selected: undefined })
    },
    edit(id: MessageId, markdown: string) {
      if (state.editing === undefined) beforeEdit = { text: state.text, replyTo: state.replyTo }
      setState({ editing: id, replyTo: undefined, selected: undefined })
      compose.setText(markdown)
    },
    cancelEdit() {
      const restore = beforeEdit ?? { text: "" }
      beforeEdit = undefined
      setState({ editing: undefined, replyTo: restore.replyTo })
      compose.setText(restore.text)
    },
    /** Esc: drop the selection, else the edit, else the reply. False if there was nothing to cancel. */
    cancel(): boolean {
      if (state.selected !== undefined) setState("selected", undefined)
      else if (state.editing !== undefined) compose.cancelEdit()
      else if (state.replyTo !== undefined) setState("replyTo", undefined)
      else return false
      return true
    },
    canCancel: () => state.selected !== undefined || state.editing !== undefined || state.replyTo !== undefined,
    /** After sending: empty box, no reply. */
    sent() {
      beforeEdit = undefined
      setState({ editing: undefined, replyTo: undefined, selected: undefined })
      compose.setText("")
    },
    /** Another chat opened: start from its draft. */
    reset(text: string, replyTo?: MessageId) {
      beforeEdit = undefined
      setState({ editing: undefined, selected: undefined, replyTo, revealed: {} })
      compose.setText(text)
    },
  }
  return compose
}

export type ComposeStore = ReturnType<typeof createComposeStore>
