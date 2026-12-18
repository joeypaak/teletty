import { For } from "solid-js"
import { commandSpecs, formatKey, type CommandName } from "./keys"
import { useTheme } from "./theme"

const groups = ["General", "View", "Chats", "Messages"] as const

/** Body of the keyboard shortcuts dialog. Lists the effective (user-overridden) keys. */
export function HelpOverlay(props: { keys: Record<CommandName, string[]> }) {
  const theme = useTheme()
  const entries = (Object.entries(commandSpecs) as [CommandName, (typeof commandSpecs)[CommandName]][]).filter(([name]) => props.keys[name].length > 0)
  return (
    <box flexDirection="column" gap={1}>
      <For each={groups.filter((g) => entries.some(([, s]) => s.group === g))}>
        {(group) => (
          <box flexDirection="column">
            <text fg={theme().accent}>{group}</text>
            <For each={entries.filter(([, s]) => s.group === group)}>
              {([name, spec]) => (
                <box flexDirection="row" gap={2}>
                  <text fg={theme().text} flexGrow={1}>
                    {spec.title}
                  </text>
                  <text fg={theme().muted}>{props.keys[name].map(formatKey).join("  ")}</text>
                </box>
              )}
            </For>
          </box>
        )}
      </For>
    </box>
  )
}