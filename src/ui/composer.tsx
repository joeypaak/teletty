import { createSignal } from "solid-js"
import type { AppStore } from "../state/store"
import { barBorder } from "./borders"
import { useTheme } from "./theme"

/** Always-focused message input (no modes). Becomes a multi-line textarea in M2. */
export function Composer(props: { store: AppStore; focused: boolean }) {
  const theme = useTheme()
  const [value, setValue] = createSignal("")

  return (
    <box
      border={["left"]}
      customBorderChars={barBorder}
      borderColor={props.focused ? theme().accent : theme().divider}
      backgroundColor={theme().input}
      paddingLeft={1}
      paddingRight={1}
      paddingTop={1}
      paddingBottom={1}
      flexShrink={0}
    >
      <input
        focused={props.focused}
        value={value()}
        placeholder="Write a message…"
        backgroundColor={theme().input}
        focusedBackgroundColor={theme().input}
        textColor={theme().text}
        focusedTextColor={theme().text}
        placeholderColor={theme().faint}
        cursorColor={theme().accent}
        onInput={setValue}
        onSubmit={(text) => {
          void props.store.actions.send(text)
          setValue("")
        }}
      />
    </box>
  )
}