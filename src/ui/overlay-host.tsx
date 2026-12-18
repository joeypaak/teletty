import type { BoxRenderable } from "@opentui/core"
import { useTerminalDimensions } from "@opentui/solid"
import { createSignal, For, Show } from "solid-js"
import type { Overlay, UiStore } from "../state/ui"
import { useTheme } from "./theme"

/**
 * Renders the overlay stack above the app (docs/PLAN.md: overlay/modal system).
 * Each overlay gets a full-screen hit area; clicking it outside the content closes the overlay.
 * Esc handling lives in the keymap layer registered by <App>.
 */
export function OverlayHost(props: { ui: UiStore }) {
  return (
    <For each={props.ui.overlays()}>
      {(overlay, index) => <OverlayLayer overlay={overlay} z={100 + index()} ui={props.ui} />}
    </For>
  )
}

function OverlayLayer(props: { overlay: Overlay; z: number; ui: UiStore }) {
  const theme = useTheme()
  const dims = useTerminalDimensions()
  const [size, setSize] = createSignal({ width: 0, height: 0 })
  let backdrop: BoxRenderable | undefined

  const point = () => (props.overlay.placement === "center" ? undefined : props.overlay.placement)
  const clamp = (v: number, size: number, max: number) => Math.max(0, Math.min(v, max - size))

  return (
    <box
      ref={backdrop}
      position="absolute"
      left={0}
      top={0}
      width="100%"
      height="100%"
      zIndex={props.z}
      alignItems="center"
      justifyContent="center"
      onMouseDown={(e) => {
        if (e.target === backdrop && props.overlay.dismissOnOutsideClick !== false) {
          e.stopPropagation()
          props.ui.closeOverlay(props.overlay.id)
        }
      }}
    >
      <Show
        when={point()}
        fallback={
          <box border borderStyle="rounded" borderColor={theme().borderFocused} backgroundColor={theme().overlayBg} padding={1}>
            {props.overlay.render()}
          </box>
        }
      >
        {(p: () => { x: number; y: number }) => (
          <box
            position="absolute"
            left={clamp(p().x, size().width, dims().width)}
            top={clamp(p().y, size().height, dims().height)}
            border
            borderStyle="rounded"
            borderColor={theme().borderFocused}
            backgroundColor={theme().overlayBg}
            onSizeChange={function () {
              setSize({ width: this.width, height: this.height })
            }}
          >
            {props.overlay.render()}
          </box>
        )}
      </Show>
    </box>
  )
}