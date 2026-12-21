import { createStore, reconcile } from "solid-js/store"
import type { MessageId, OutgoingMediaKind } from "../telegram/types"

export interface PendingAttachment {
  path: string
  name: string
  size: number
  /** How this file will be sent ("photo", "video", "animation", or "document"). */
  kind: OutgoingMediaKind
  /** Auto-detected kind, so "as file" can be toggled back. */
  detectedKind: OutgoingMediaKind
  width?: number
  height?: number
  /** Send covered by a spoiler (photos, videos, animations). */
  spoiler?: boolean
}

export interface ComposeState {
  /** Text in the message box (markdown). */
  text: string
  /** Message picked with Ctrl+↑/↓ (or the last one right-clicked). */
  selected?: MessageId
  replyTo?: MessageId
  /** Message being edited; the box holds its text. */
  editing?: MessageId
  /** Files staged to send with the next Enter (with the box's text as caption). */
  attachments: PendingAttachment[]
  /** Text to put in the box. The composer applies it whenever `seq` changes. */
  load: { text: string; seq: number }
  /** Text to insert at the cursor. The composer applies it whenever `seq` changes. */
  insert: { text: string; seq: number }
  /** Messages whose spoilers were revealed (click, or "Reveal spoilers" in the menu). */
  revealed: Record<MessageId, true>
  /** Messages picked for a bulk action (multi-select). Non-empty means the chat is in selection mode. */
  picked: Record<MessageId, true>
}

/**
 * State of the message box for the open chat: reply/edit mode, the selected message,
 * and the text (mirrored from the textarea so drafts and shortcuts can read it).
 */
export function createComposeStore() {
  const [state, setState] = createStore<ComposeState>({ text: "", attachments: [], load: { text: "", seq: 0 }, insert: { text: "", seq: 0 }, revealed: {}, picked: {} })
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
    /** Insert text at the current cursor position. */
    insertText(text: string) {
      setState("insert", { text, seq: state.insert.seq + 1 })
    },
    select: (id: MessageId | undefined) => setState("selected", id),
    reveal: (id: MessageId) => setState("revealed", id, true),
    reply(id: MessageId) {
      if (state.editing !== undefined) compose.cancelEdit()
      setState({ replyTo: id, selected: undefined })
    },
    clearReply: () => setState("replyTo", undefined),
    /** In selection mode (at least one message picked). */
    picking: () => Object.keys(state.picked).length > 0,
    /** Picked ids, oldest first. */
    pickedIds: () => Object.keys(state.picked).map(Number).sort((a, b) => a - b),
    /** Pick or unpick messages together (an album's messages); toggles by default, judged by the first. */
    pick(ids: MessageId[], on = !state.picked[ids[0]!]) {
      if (ids.length === 0) return
      const next: Record<MessageId, true> = { ...state.picked }
      for (const id of ids) {
        if (on) next[id] = true
        else delete next[id]
      }
      setState("picked", reconcile(next))
    },
    clearPicked: () => setState("picked", reconcile({})),
    edit(id: MessageId, markdown: string) {
      if (state.editing === undefined) beforeEdit = { text: state.text, replyTo: state.replyTo }
      setState({ editing: id, replyTo: undefined, selected: undefined, attachments: [] })
      compose.setText(markdown)
    },
    attach(item: PendingAttachment) {
      if (state.editing !== undefined) compose.cancelEdit()
      setState("attachments", (prev) => [...prev, item])
    },
    removeAttachment(index: number) {
      setState("attachments", (prev) => prev.filter((_, i) => i !== index))
    },
    toggleAttachmentAsFile(index: number) {
      setState("attachments", index, (a) => {
        if (!a || a.detectedKind === "document") return a
        const kind: OutgoingMediaKind = a.kind === "document" ? a.detectedKind : "document"
        return { ...a, kind, spoiler: kind === "document" ? undefined : a.spoiler }
      })
    },
    toggleAttachmentSpoiler(index: number) {
      setState("attachments", index, (a) => {
        if (!a || a.kind === "document") return a
        return { ...a, spoiler: !a.spoiler }
      })
    },
    clearAttachments() {
      setState("attachments", [])
    },
    cancelEdit() {
      const restore = beforeEdit ?? { text: "" }
      beforeEdit = undefined
      setState({ editing: undefined, replyTo: restore.replyTo })
      compose.setText(restore.text)
    },
    /** Esc: drop the selection, else the edit, else the reply, else staged attachments. */
    cancel(): boolean {
      if (compose.picking()) {
        compose.clearPicked()
        setState("selected", undefined)
      }
      else if (state.selected !== undefined) setState("selected", undefined)
      else if (state.editing !== undefined) compose.cancelEdit()
      else if (state.replyTo !== undefined) setState("replyTo", undefined)
      else if (state.attachments.length > 0) setState("attachments", [])
      else return false
      return true
    },
    canCancel: () => compose.picking() || state.selected !== undefined || state.editing !== undefined || state.replyTo !== undefined || state.attachments.length > 0,
    /** After sending: empty box, no reply, no staged attachments. */
    sent() {
      beforeEdit = undefined
      setState({ editing: undefined, replyTo: undefined, selected: undefined, attachments: [] })
      compose.setText("")
    },
    /** Another chat opened: start from its draft. */
    reset(text: string, replyTo?: MessageId) {
      beforeEdit = undefined
      setState({ editing: undefined, selected: undefined, replyTo, attachments: [], revealed: {} })
      compose.clearPicked()
      compose.setText(text)
    },
  }
  return compose
}

export type ComposeStore = ReturnType<typeof createComposeStore>
