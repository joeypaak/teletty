import { For } from "solid-js"
import { commandSpecs, formatKey, type CommandName } from "./keys"
import { useTheme } from "./theme"

const groups = ["General", "Chats", "Messages"] as const

/** Content of the keyboard shortcuts overlay. Lists the effective (user-overridden) keys. */
export function HelpOverlay(props: { keys: Record<CommandName, string[]> }) {
  const theme = useTheme()
  const entries = (Object.entries(commandSpecs) as [CommandName, (typeof commandSpecs)[CommandName]][]).filter(([name]) => props.keys[name].length > 0)
  return (
    <box flexDirection="column" minWidth={44}>
      <text fg={theme().accent}>Keyboard shortcuts</text>
      <For each={groups.filter((g) => entries.some(([, s]) => s.group === g))}>
        {(group) => (
          <box flexDirection="column" marginTop={1}>
            <text fg={theme().muted}>{group}</text>
            <For each={entries.filter(([, s]) => s.group === group)}>
              {([name, spec]) => (
                <box flexDirection="row">
                  <text fg={theme().text} flexGrow={1}>
                    {spec.title}
                  </text>
                  <text fg={theme().accent}>{props.keys[name].map(formatKey).join("  ")}</text>
                </box>
              )}
            </For>
          </box>
        )}
      </For>
      <text fg={theme().muted} marginTop={1}>
        Esc or click outside to close
      </text>
    </box>
  )
}