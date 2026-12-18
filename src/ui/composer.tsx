import { createSignal } from "solid-js"
import type { AppStore } from "../state/store"
import { useTheme } from "./theme"

/** Always-focused message input (no modes). Becomes a multi-line textarea in M2. */
export function Composer(props: { store: AppStore; focused: boolean }) {
  const theme = useTheme()
  const [value, setValue] = createSignal("")

  return (
    <box border borderStyle="rounded" borderColor={props.focused ? theme().borderFocused : theme().border} height={3} flexShrink={0}>
      <input
        focused={props.focused}
        value={value()}
        placeholder="Write a message…"
        textColor={theme().text}
        placeholderColor={theme().muted}
        onInput={setValue}
        onSubmit={(text) => {
          void props.store.actions.send(text)
          setValue("")
        }}
      />
    </box>
  )
}