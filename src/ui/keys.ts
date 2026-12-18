/**
 * Every keyboard shortcut in one table (docs/PLAN.md, Q11). Users override them in
 * config.toml under [keys]; the help overlay lists them from here.
 * Key syntax is @opentui/keymap's: "ctrl+k", "alt+down", "escape", "f1".
 */
export interface CommandSpec {
  title: string
  /** Section in the help overlay. */
  group: "General" | "View" | "Chats" | "Messages"
  keys: string[]
}

export const commandSpecs = {
  "app.quit": { title: "Quit", group: "General", keys: ["ctrl+q", "ctrl+c"] },
  "app.help": { title: "Keyboard shortcuts", group: "General", keys: ["f1"] },
  "overlay.close": { title: "Close dialog", group: "General", keys: ["escape"] },
  "sidebar.toggle": { title: "Show/hide chat list", group: "View", keys: ["alt+s"] },
  "sidebar.wider": { title: "Wider chat list", group: "View", keys: ["alt+shift+right"] },
  "sidebar.narrower": { title: "Narrower chat list", group: "View", keys: ["alt+shift+left"] },
  "view.layout": { title: "Switch list / bubbles", group: "View", keys: ["alt+l"] },
  "view.wallpaper": { title: "Choose wallpaper", group: "View", keys: ["alt+w"] },
  "chat.next": { title: "Next chat", group: "Chats", keys: ["alt+down", "ctrl+tab"] },
  "chat.prev": { title: "Previous chat", group: "Chats", keys: ["alt+up", "ctrl+shift+tab"] },
} satisfies Record<string, CommandSpec>

export type CommandName = keyof typeof commandSpecs

export interface ResolvedBindings {
  keys: Record<CommandName, string[]>
  warnings: string[]
}

/** Apply user overrides from config. Unknown command names are reported, not fatal. */
export function resolveBindings(overrides: Record<string, string[]>): ResolvedBindings {
  const keys = Object.fromEntries(Object.entries(commandSpecs).map(([name, spec]) => [name, [...spec.keys]])) as Record<CommandName, string[]>
  const warnings: string[] = []
  for (const [name, list] of Object.entries(overrides)) {
    if (name in keys) keys[name as CommandName] = list
    else warnings.push(`config: keys.${name} is not a known command`)
  }
  return { keys, warnings }
}

export function bindingsFor(keys: Record<CommandName, string[]>, names: readonly CommandName[]) {
  return names.flatMap((cmd) => keys[cmd].map((key) => ({ key, cmd })))
}
const keyNames: Record<string, string> = { up: "↑", down: "↓", left: "←", right: "→", escape: "Esc", return: "Enter", tab: "Tab", space: "Space" }

/** "alt+down" → "Alt+↓" for display. */
export function formatKey(key: string): string {
  return key
    .split("+")
    .map((part) => keyNames[part] ?? (part.length === 1 ? part.toUpperCase() : part[0]!.toUpperCase() + part.slice(1)))
    .join("+")
}
