import type { BoxRenderable } from "@opentui/core"
import { useRenderer, useTerminalDimensions } from "@opentui/solid"
import { createSignal, For, Show } from "solid-js"
import type { Overlay, UiStore } from "../state/ui"
import { useTheme } from "./theme"

/**
 * Renders the overlay stack above the app (docs/PLAN.md: overlay/modal system).
 * Dialogs sit on a dimmed backdrop; clicking the backdrop closes them unless the
 * click ended a text selection. Esc is handled by the keymap layer in <App>.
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
  const renderer = useRenderer()
  const [size, setSize] = createSignal({ width: 0, height: 0 })
  let backdrop: BoxRenderable | undefined
  let pressedOnBackdrop = false

  const close = () => props.ui.closeOverlay(props.overlay.id)
  const point = () => (props.overlay.placement === "center" ? undefined : props.overlay.placement)
  const clamp = (v: number, size: number, max: number) => Math.max(0, Math.min(v, max - size))
  const dismissible = () => props.overlay.dismissOnOutsideClick !== false

  return (
    <box
      ref={backdrop}
      visible={props.ui.overlays().at(-1)?.id === props.overlay.id}
      position="absolute"
      left={0}
      top={0}
      width={dims().width}
      height={dims().height}
      zIndex={props.z}
      alignItems="center"
      justifyContent="center"
      backgroundColor={point() ? undefined : theme().backdrop}
      onMouseDown={(e) => {
        pressedOnBackdrop = e.target === backdrop
      }}
      onMouseUp={(e) => {
        const selecting = !!renderer.getSelection()?.getSelectedText()
        if (pressedOnBackdrop && e.target === backdrop && !selecting && dismissible()) close()
        pressedOnBackdrop = false
      }}
    >
      <Show
        when={point()}
        fallback={
          <box
            backgroundColor={theme().surfaceHigh}
            width={Math.min(props.overlay.width ?? 60, dims().width - 4)}
            maxHeight={dims().height - 2}
            paddingLeft={3}
            paddingRight={3}
            paddingTop={1}
            paddingBottom={1}
            flexDirection="column"
            gap={1}
          >
            <Show when={props.overlay.title}>
              <box flexDirection="row" justifyContent="space-between">
                <text fg={theme().text}>
                  <b>{props.overlay.title}</b>
                </text>
                <text fg={theme().muted} onMouseUp={close}>
                  esc
                </text>
              </box>
            </Show>
            {props.overlay.render()}
          </box>
        }
      >
        {(p: () => { x: number; y: number }) => (
          <box
            position="absolute"
            left={clamp(p().x, size().width, dims().width)}
            top={clamp(p().y, size().height, dims().height)}
            backgroundColor={theme().surfaceHigh}
            paddingTop={1}
            paddingBottom={1}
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