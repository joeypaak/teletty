import { createSignal } from "solid-js"
import { useTheme } from "./theme"

/**
 * A single-line input that shows dots instead of what you type. OpenTUI's <input> has
 * no masking, so the real input draws its text in the background color and a row of
 * dots is laid over it. Paste, cursor movement and Enter all come from <input>.
 */
export function SecretInput(props: { focused: boolean; placeholder?: string; onSubmit: (value: string) => void }) {
  const theme = useTheme()
  const [value, setValue] = createSignal("")
  return (
    <box flexGrow={1} height={1}>
      <input
        focused={props.focused}
        value={value()}
        placeholder={props.placeholder}
        backgroundColor={theme().input}
        focusedBackgroundColor={theme().input}
        textColor={theme().input}
        focusedTextColor={theme().input}
        placeholderColor={theme().faint}
        cursorColor={theme().accent}
        onInput={setValue}
        onSubmit={(v) => props.onSubmit(v)}
      />
      <box position="absolute" left={0} top={0} height={1}>
        <text fg={theme().text} selectable={false}>
          {"•".repeat([...value()].length)}
        </text>
      </box>
    </box>
  )
}
