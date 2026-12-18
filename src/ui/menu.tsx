import { useTerminalDimensions } from "@opentui/solid"
import type { ColorInput, ScrollBoxRenderable } from "@opentui/core"
import { useBindings } from "@opentui/keymap/solid"
import { createSignal, For, onMount, Show } from "solid-js"
import { useTheme } from "./theme"

export interface MenuItem {
  label: string
  run: () => void
  /** Destructive actions are drawn in the error color. */
  danger?: boolean
  /** Shortcut shown on the right. */
  hint?: string
  swatches?: ColorInput[]
}

/**
 * A list of actions: the right-click menu and small choice dialogs. Hover or ↑/↓ to
 * highlight, click or Enter to run. Running an item closes the menu first.
 */
export function Menu(props: { items: MenuItem[]; onClose: () => void; width?: number; enabled?: boolean; scope?: string; initialIndex?: number; maxRows?: number }) {
  const theme = useTheme()
  const [active, setActive] = createSignal(props.initialIndex ?? 0)
  const run = (i: number) => {
    const item = props.items[i]
    if (!item) return
    props.onClose()
    item.run()
  }
  const dims = useTerminalDimensions()
  const maxRows = () => Math.max(1, Math.min(props.maxRows ?? Infinity, dims().height - 11))
  const scope = props.scope ?? 'menu'
  let scroll: ScrollBoxRenderable | undefined
  const move = (d: number) => {
    const n = props.items.length
    if (!n) return
    const i = (active() + d + n) % n
    setActive(i)
    if (!scroll || scroll.isDestroyed) return
    if (i < scroll.scrollTop) scroll.scrollTo(i)
    else if (i >= scroll.scrollTop + scroll.height) scroll.scrollTo(i - scroll.height + 1)
  }
  onMount(() => {
    if (props.initialIndex) scroll?.afterLayout(() => move(0))
  })
  useBindings(() => ({
    commands: [
      { name: `${scope}.up`, run: () => move(-1) },
      { name: `${scope}.down`, run: () => move(1) },
      { name: `${scope}.run`, run: () => run(active()) },
    ],
    bindings: props.enabled === false ? [] : [
      { key: "up", cmd: `${scope}.up` },
      { key: "down", cmd: `${scope}.down` },
      { key: "return", cmd: `${scope}.run` },
    ],
  }))
  const rows = () => (
      <For each={props.items}>
        {(item, i) => (
          <box
            flexDirection="row"
            gap={2} flexShrink={0} height={1}
            paddingLeft={2}
            paddingRight={2}
            backgroundColor={active() === i() ? theme().selectedBg : undefined}
            onMouseMove={() => setActive(i())}
            onMouseDown={(e) => {
              if (e.button === 0) {
                e.stopPropagation()
                run(i())
              }
            }}
          >
            <text fg={active() === i() ? theme().selectedText : item.danger ? theme().error : theme().text} flexGrow={1} wrapMode="none">
              {item.label}
            </text>
            <Show when={dims().width >= 40 && item.swatches}>
              <box flexDirection="row" flexShrink={0}>
                <For each={item.swatches}>{color => <text fg={color}>██</text>}</For>
              </box>
            </Show>
            <text fg={active() === i() ? theme().selectedMuted : theme().faint} minWidth={item.swatches ? 1 : 0} flexShrink={0}>
              {item.hint ?? ""}
            </text>
          </box>
        )}
      </For>
  )
  return (
    <Show when={props.items.length > maxRows()} fallback={<box width={props.width}>{rows()}</box>}>
      <scrollbox ref={scroll} focusable={false} height={maxRows()} width={props.width} scrollbarOptions={{ visible: false }}>
        {rows()}
      </scrollbox>
    </Show>
  )
}
