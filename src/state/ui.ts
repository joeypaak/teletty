import { createSignal, type JSX } from "solid-js"

export type ToastKind = "info" | "success" | "warning" | "error"

export interface Toast {
  id: number
  kind: ToastKind
  text: string
}

export interface Overlay {
  id: number
  /** Renders the overlay's content. Placement is handled by the overlay host. */
  render: () => JSX.Element
  /** Dialog title, shown with a clickable "esc" (centered dialogs only). */
  title?: string
  /** Dialog width in cells (centered dialogs only). Default 60. */
  width?: number
  /** "center" for dialogs, or a cell position for menus (clamped to the screen). */
  placement: "center" | { x: number; y: number }
  /** Close when the user clicks outside the content. Default true. */
  dismissOnOutsideClick?: boolean
  onClose?: () => void
}

const TOAST_MS: Record<ToastKind, number> = { info: 3000, success: 3000, warning: 6000, error: 8000 }

/**
 * UI-only state: overlays (modal stack) and toasts.
 * Kept separate from Telegram state so it never goes through the reducer.
 */
export function createUiStore(opts: { setTimer?: (fn: () => void, ms: number) => unknown } = {}) {
  const setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
  let nextId = 1
  const [overlays, setOverlays] = createSignal<Overlay[]>([])
  const [toasts, setToasts] = createSignal<Toast[]>([])

  const ui = {
    overlays,
    toasts,
    hasOverlay: () => overlays().length > 0,

    /** Open an overlay on top of the stack. Returns a function that closes it. */
    openOverlay(overlay: Omit<Overlay, "id">): () => void {
      const id = nextId++
      setOverlays((s) => [...s, { ...overlay, id }])
      return () => ui.closeOverlay(id)
    },

    /** Close one overlay by id, or the top one. */
    closeOverlay(id?: number) {
      const stack = overlays()
      const target = id === undefined ? stack.at(-1) : stack.find((o) => o.id === id)
      if (!target) return
      setOverlays(stack.filter((o) => o !== target))
      target.onClose?.()
    },

    toast(kind: ToastKind, text: string) {
      const id = nextId++
      setToasts((t) => [...t.slice(-4), { id, kind, text }]) // keep at most 5
      setTimer(() => ui.dismissToast(id), TOAST_MS[kind])
      return id
    },

    dismissToast(id: number) {
      setToasts((t) => t.filter((x) => x.id !== id))
    },
  }
  return ui
}

export type UiStore = ReturnType<typeof createUiStore>