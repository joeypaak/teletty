import { For } from "solid-js"
import type { ToastKind, UiStore } from "../state/ui"
import { useTheme, type ThemeToken } from "./theme"

const color: Record<ToastKind, ThemeToken> = { info: "info", success: "success", warning: "warning", error: "error" }
const icon: Record<ToastKind, string> = { info: "ℹ", success: "✓", warning: "!", error: "✗" }

/** Stack of short notices in the bottom-right corner. Click one to dismiss it. */
export function ToastHost(props: { ui: UiStore }) {
  const theme = useTheme()
  return (
    <box position="absolute" right={1} bottom={2} zIndex={200} flexDirection="column" alignItems="flex-end" gap={0} maxWidth={60}>
      <For each={props.ui.toasts()}>
        {(toast) => (
          <box
            border
            borderStyle="rounded"
            borderColor={theme()[color[toast.kind]]}
            backgroundColor={theme().overlayBg}
            paddingLeft={1}
            paddingRight={1}
            onMouseDown={(e) => {
              e.stopPropagation()
              props.ui.dismissToast(toast.id)
            }}
          >
            <text fg={theme().text}>
              <span style={{ fg: theme()[color[toast.kind]] }}>{`${icon[toast.kind]} `}</span>
              {toast.text}
            </text>
          </box>
        )}
      </For>
    </box>
  )
}