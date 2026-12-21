/**
 * Every keyboard shortcut in one table (docs/PLAN.md, Q11). Users override them in
 * config.toml under [keys]; the help overlay lists them from here.
 * Key syntax is @opentui/keymap's: "ctrl+k", "alt+down", "escape", "f1".
 */
export interface CommandSpec {
  title: string
  /** Section in the help overlay. */
  group: "General" | "View" | "Chats" | "Messages" | "Formatting" | "Stickers" | "Viewer"
  keys: string[]
}

export const commandSpecs = {
  "app.quit": { title: "Quit", group: "General", keys: ["ctrl+q", "ctrl+c"] },
  "app.settings": { title: "Settings", group: "General", keys: ["ctrl+,", "f2"] },
  "app.help": { title: "Keyboard shortcuts", group: "General", keys: ["f1"] },
  "overlay.close": { title: "Close dialog", group: "General", keys: ["escape"] },
  "sidebar.toggle": { title: "Show/hide chat list", group: "View", keys: ["alt+s"] },
  "sidebar.wider": { title: "Wider chat list", group: "View", keys: ["alt+shift+right"] },
  "sidebar.narrower": { title: "Narrower chat list", group: "View", keys: ["alt+shift+left"] },
  "view.layout": { title: "Switch list / bubbles", group: "View", keys: ["alt+l"] },
  "chats.archiveRow": { title: "Collapse/expand the archive row", group: "View", keys: ["alt+shift+a"] },
  "chat.next": { title: "Next chat", group: "Chats", keys: ["alt+down", "ctrl+tab"] },
  "chat.prev": { title: "Previous chat", group: "Chats", keys: ["alt+up", "ctrl+shift+tab"] },
  "chat.open": { title: "Open the chat (narrow window)", group: "Chats", keys: ["return"] },
  "chat.latest": { title: "Jump to latest message", group: "Chats", keys: ["alt+shift+down", "alt+end"] },
  "chat.preview": { title: "Preview chat without marking read", group: "Chats", keys: ["alt+p"] },
  "chat.info": { title: "Chat info / profile", group: "Chats", keys: ["alt+shift+i"] },
  "chat.menu": { title: "Chat actions menu", group: "Chats", keys: ["alt+shift+m"] },
  "chat.back": { title: "Back", group: "Chats", keys: ["escape"] },
  "folder.next": { title: "Next folder", group: "Chats", keys: ["ctrl+pagedown"] },
  "folder.prev": { title: "Previous folder", group: "Chats", keys: ["ctrl+pageup"] },
  "chats.archive": { title: "Open/close archived chats", group: "Chats", keys: ["alt+a"] },
  "search.chat": { title: "Find messages in this chat", group: "Chats", keys: ["ctrl+f"] },
  "search.all": { title: "Find messages across chats", group: "Chats", keys: ["alt+g"] },
  "search.open": { title: "Search chats and people", group: "Chats", keys: ["ctrl+k"] },
  "search.cancel": { title: "Clear the search", group: "Chats", keys: ["escape"] },
  "message.selectPrev": { title: "Select the previous message", group: "Messages", keys: ["ctrl+up"] },
  "message.selectNext": { title: "Select the next message", group: "Messages", keys: ["ctrl+down"] },
  "message.pick": { title: "Select or unselect the message (multi-select)", group: "Messages", keys: ["alt+x"] },
  "message.pickPrev": { title: "Extend the selection up", group: "Messages", keys: ["ctrl+shift+up"] },
  "message.pickNext": { title: "Extend the selection down", group: "Messages", keys: ["ctrl+shift+down"] },
  "message.menu": { title: "Actions for the selected message", group: "Messages", keys: ["alt+m", "shift+f10"] },
  "message.reply": { title: "Reply to the selected message", group: "Messages", keys: ["alt+r"] },
  "message.edit": { title: "Edit the selected message", group: "Messages", keys: ["alt+e"] },
  "message.editLast": { title: "Edit your last message (empty box)", group: "Messages", keys: ["up"] },
  "message.forward": { title: "Forward the selected message", group: "Messages", keys: ["alt+f"] },
  "message.copy": { title: "Copy the selected message", group: "Messages", keys: ["alt+c"] },
  "message.open": { title: "View the selected photo or video, or open the file", group: "Messages", keys: ["alt+o"] },
  "message.attach": { title: "Attach photo, video or file", group: "Messages", keys: ["alt+u"] },
  "message.sticker": { title: "Send a sticker", group: "Stickers", keys: ["alt+t"] },
  "stickers.nextSet": { title: "Next sticker set", group: "Stickers", keys: ["tab"] },
  "stickers.prevSet": { title: "Previous sticker set", group: "Stickers", keys: ["shift+tab"] },
  "message.paste": { title: "Paste text, image or file", group: "Messages", keys: ["ctrl+v", "super+v"] },
  "message.pasteImage": { title: "Paste clipboard image", group: "Messages", keys: ["alt+v"] },
  "composer.dismiss": { title: "Dismiss slash commands", group: "Messages", keys: ["escape"] },
  "format.bold": { title: "Bold", group: "Formatting", keys: ["ctrl+b"] },
  "format.italic": { title: "Italic", group: "Formatting", keys: ["ctrl+i", "alt+i"] },
  "format.strike": { title: "Strikethrough", group: "Formatting", keys: ["ctrl+shift+x"] },
  "format.spoiler": { title: "Spoiler", group: "Formatting", keys: ["ctrl+shift+p"] },
  "format.code": { title: "Code or multiline code block", group: "Formatting", keys: ["ctrl+shift+m"] },
  "format.link": { title: "Insert link", group: "Formatting", keys: ["ctrl+shift+k"] },
  "viewer.prev": { title: "Previous photo or video", group: "Viewer", keys: ["left"] },
  "viewer.next": { title: "Next photo or video", group: "Viewer", keys: ["right"] },
  "viewer.play": { title: "Play / pause", group: "Viewer", keys: ["space"] },
  "viewer.back": { title: "Back 5 seconds", group: "Viewer", keys: ["shift+left", "j"] },
  "viewer.forward": { title: "Forward 5 seconds", group: "Viewer", keys: ["shift+right", "l"] },
  "viewer.mute": { title: "Sound on / off", group: "Viewer", keys: ["m"] },
  "viewer.external": { title: "Open in another app", group: "Viewer", keys: ["o"] },
  "viewer.copy": { title: "Copy photo", group: "Viewer", keys: ["c"] },
  "viewer.save": { title: "Save to Downloads", group: "Viewer", keys: ["s"] },
  "viewer.show": { title: "Show the message in the chat", group: "Viewer", keys: ["return"] },
  "message.delete": { title: "Delete the selected message", group: "Messages", keys: ["delete"] },
  "message.cancel": { title: "Cancel reply, edit or selection (clears picked messages first)", group: "Messages", keys: ["escape"] },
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
const keyNames: Record<string, string> = {
  up: "↑",
  down: "↓",
  left: "←",
  right: "→",
  escape: "Esc",
  return: "Enter",
  tab: "Tab",
  space: "Space",
  pageup: "PgUp",
  pagedown: "PgDn",
  super: process.platform === "darwin" ? "Cmd" : "Super",
}

/** "alt+down" → "Alt+↓" for display. */
export function formatKey(key: string): string {
  return key
    .split("+")
    .map((part) => keyNames[part] ?? (part.length === 1 ? part.toUpperCase() : part[0]!.toUpperCase() + part.slice(1)))
    .join("+")
}
