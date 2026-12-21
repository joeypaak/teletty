import { useTerminalDimensions } from "@opentui/solid"
import { For } from "solid-js"
import { commandSpecs, formatKey, type CommandName } from "./keys"
import { useTheme } from "./theme"

const groups = ["General", "View", "Chats", "Messages", "Formatting", "Stickers", "Viewer"] as const
type Group = (typeof groups)[number]

/** Dialog width for the shortcuts list: two columns when the terminal is wide enough. */
export const helpWidth = (terminalWidth: number) => (terminalWidth >= 120 ? 112 : 60)

/**
 * Body of the keyboard shortcuts dialog. Lists the effective (user-overridden) keys,
 * in two columns when there's room, and scrolls (wheel or ↑/↓) when it's taller than the screen.
 */
export function HelpOverlay(props: { keys: Record<CommandName, string[]>; /** Rows used above the list (a back link). */ reserve?: number }) {
  const theme = useTheme()
  const dims = useTerminalDimensions()
  const entries = (Object.entries(commandSpecs) as [CommandName, (typeof commandSpecs)[CommandName]][]).filter(([name]) => props.keys[name].length > 0)
  const present = groups.filter((g) => entries.some(([, s]) => s.group === g))
  const size = (g: Group) => entries.filter(([, s]) => s.group === g).length + 2 // title + gap

  // Fill columns in order, starting a new one at the group that passes half the lines.
  const columns = () => {
    if (helpWidth(dims().width) < 112) return [present]
    const total = present.reduce((n, g) => n + size(g), 0)
    const left: Group[] = []
    let n = 0
    for (const g of present) {
      if (n > 0 && n + size(g) / 2 > total / 2) break
      left.push(g)
      n += size(g)
    }
    return [left, present.filter((g) => !left.includes(g))]
  }
  const tallest = () => Math.max(...columns().map((c) => c.reduce((n, g) => n + size(g), 0)))

  return (
    <scrollbox focused height={Math.min(tallest(), dims().height - 8 - (props.reserve ?? 0))} scrollbarOptions={{ visible: false }} contentOptions={{ flexDirection: "row", gap: 4 }}>
      <For each={columns()}>
        {(column) => (
          <box flexDirection="column" gap={1} flexGrow={1} flexBasis={0}>
            <For each={column}>
              {(group) => (
                <box flexDirection="column">
                  <text fg={theme().accent}>{group}</text>
                  <For each={entries.filter(([, s]) => s.group === group)}>
                    {([name, spec]) => (
                      <box flexDirection="row" gap={2}>
                        <text fg={theme().text} flexGrow={1} wrapMode="none">
                          {spec.title}
                        </text>
                        <text fg={theme().muted} flexShrink={0}>
                          {props.keys[name].map(formatKey).join("  ")}
                        </text>
                      </box>
                    )}
                  </For>
                </box>
              )}
            </For>
          </box>
        )}
      </For>
    </scrollbox>
  )
}
