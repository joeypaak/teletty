import { useBindings } from "@opentui/keymap/solid"
import { createSignal, For } from "solid-js"
import { useTheme } from "./theme"

export interface MenuItem {
  label: string
  run: () => void
  /** Destructive actions are drawn in the error color. */
  danger?: boolean
  /** Shortcut shown on the right. */
  hint?: string
}

/**
 * A list of actions: the right-click menu and small choice dialogs. Hover or ↑/↓ to
 * highlight, click or Enter to run. Running an item closes the menu first.
 */
export function Menu(props: { items: MenuItem[]; onClose: () => void; width?: number }) {
  const theme = useTheme()
  const [active, setActive] = createSignal(0)
  const run = (i: number) => {
    const item = props.items[i]
    if (!item) return
    props.onClose()
    item.run()
  }
  const move = (d: number) => setActive((a) => (a + d + props.items.length) % props.items.length)
  useBindings(() => ({
    commands: [
      { name: "menu.up", run: () => move(-1) },
      { name: "menu.down", run: () => move(1) },
      { name: "menu.run", run: () => run(active()) },
    ],
    bindings: [
      { key: "up", cmd: "menu.up" },
      { key: "down", cmd: "menu.down" },
      { key: "return", cmd: "menu.run" },
    ],
  }))
  return (
    <box flexDirection="column" width={props.width}>
      <For each={props.items}>
        {(item, i) => (
          <box
            flexDirection="row"
            gap={2}
            paddingLeft={2}
            paddingRight={2}
            backgroundColor={active() === i() ? theme().selectedBg : undefined}
            onMouseOver={() => setActive(i())}
            onMouseUp={() => run(i())}
          >
            <text fg={active() === i() ? theme().selectedText : item.danger ? theme().error : theme().text} flexGrow={1} wrapMode="none">
              {item.label}
            </text>
            <text fg={active() === i() ? theme().selectedMuted : theme().faint} flexShrink={0}>
              {item.hint ?? ""}
            </text>
          </box>
        )}
      </For>
    </box>
  )
}
