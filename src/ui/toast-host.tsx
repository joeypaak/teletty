import { useTerminalDimensions } from "@opentui/solid"
import { For } from "solid-js"
import type { ToastKind, UiStore } from "../state/ui"
import { barBorder } from "./borders"
import { useTheme, type ThemeToken } from "./theme"

const color: Record<ToastKind, ThemeToken> = { info: "info", success: "success", warning: "warning", error: "error" }

/** Stack of short notices in the top-right corner. Click one to dismiss it. */
export function ToastHost(props: { ui: UiStore }) {
  const theme = useTheme()
  const dims = useTerminalDimensions()
  return (
    <box position="absolute" right={2} top={1} zIndex={200} flexDirection="column" gap={1} width={Math.min(50, dims().width - 4)}>
      <For each={props.ui.toasts()}>
        {(toast) => (
          <box
            border={["left", "right"]}
            customBorderChars={barBorder}
            borderColor={theme()[color[toast.kind]]}
            backgroundColor={theme().surfaceHigh}
            paddingLeft={2}
            paddingRight={2}
            paddingTop={1}
            paddingBottom={1}
            onMouseUp={(e) => {
              e.stopPropagation()
              props.ui.dismissToast(toast.id)
            }}
          >
            <text fg={theme().text} wrapMode="word">
              {toast.text}
            </text>
          </box>
        )}
      </For>
    </box>
  )
}