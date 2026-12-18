import { createSignal } from "solid-js"
import type { AppStore } from "../state/store"
import { theme } from "../theme"

export function Composer(props: { store: AppStore }) {
  const { state, actions } = props.store
  const [value, setValue] = createSignal("")
  const focused = () => state.focus === "composer"

  return (
    <box border borderStyle="rounded" borderColor={focused() ? theme.borderFocused : theme.border} height={3}>
      <input
        focused={focused()}
        value={value()}
        placeholder={focused() ? "Message…  (Enter to send, Esc to leave)" : "Press i or Tab to write"}
        onInput={setValue}
        onSubmit={(text) => {
          void actions.send(text)
          setValue("")
        }}
      />
    </box>
  )
}