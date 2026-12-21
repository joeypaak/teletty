import { parseColor } from "@opentui/core"
import { builtinThemes } from "../src/ui/theme"
import { afterEach, expect, test } from "bun:test"
import { defaultConfig } from "../src/config/config"
import { mergePrefs, prefsFromConfig } from "../src/state/prefs"
import { locate, renderApp, type Setup } from "./helpers"

let s: Setup
afterEach(async () => { await s?.dispose() })
async function click(text: string, from = 0) {
  const { x, y } = locate(s.captureCharFrame(), text, from)
  await s.mockMouse.click(x, y)
  await s.flush()
}
async function esc() {
  s.mockInput.pressEscape()
  await Bun.sleep(100)
  await s.flush()
}

test("Settings opens from the account row and changes chat and media display live", async () => {
  const app = await renderApp({ width: 110, height: 40 })
  s = app.setup
  await app.store.actions.selectChat(15)
  await s.waitForFrame(f => f.includes("Guess the colors."))
  await click("Settings")
  await click("Media", 28)
  await click("Cards", 32)
  expect(app.saved.at(-1)?.images).toBe("cards")
  await click("Message layout")
  const list = locate(s.captureCharFrame(), "List", 32)
  await s.mockMouse.click(list.x, list.y + 1)
  await s.flush()
  expect(app.prefs.prefs.messageLayout).toBe("bubbles")
  await click("Profile pictures")
  await click("Off", 32)
  await esc()
  expect(app.ui.hasOverlay()).toBe(false)
  expect(s.captureCharFrame()).toContain("❤️  Sticker")
  expect(s.captureCharFrame()).toContain("▗▄")
  expect(mergePrefs(prefsFromConfig(defaultConfig()), app.saved.at(-1))).toMatchObject({
    avatars: "off", images: "cards", messageLayout: "bubbles",
  })
})

test("F2 works with sidebar hidden, Enter chooses a theme and Esc returns without changing it", async () => {
  const app = await renderApp({ prefs: { sidebarVisible: false } })
  s = app.setup
  s.mockInput.pressKey("F2")
  await s.waitForFrame(f => f.includes("Restore defaults"))
  s.mockInput.pressEnter()
  await s.waitForFrame(f => f.includes("← Settings"))
  s.mockInput.pressArrow("down")
  s.mockInput.pressArrow("down")
  s.mockInput.pressEnter()
  await s.waitForFrame(f => f.includes("Light ›"))
  expect(app.saved.at(-1)?.theme).toBe("light")
  s.mockInput.pressEnter()
  await s.waitForFrame(f => f.includes("← Settings"))
  await esc()
  expect(app.ui.overlays()).toHaveLength(1)
  expect(app.saved).toHaveLength(1)
  await click("Sidebar")
  expect(app.prefs.prefs.sidebarVisible).toBe(true)
  await esc()
  expect(s.captureCharFrame()).toContain("Settings")
})

test("settings omit sidebar width and reset requires confirmation", async () => {
  const config = defaultConfig()
  config.layout.chatListWidth = 38
  config.theme = "light"
  config.chat.syntax = "off"
  const app = await renderApp({ config, prefs: { sidebarWidth: 55, theme: "dark", images: "cards", syntax: "extended" } })
  s = app.setup
  await click("Settings")
  expect(s.captureCharFrame()).not.toContain("Sidebar width")
  await click("Restore defaults…")
  await click("Cancel")
  expect(app.saved).toHaveLength(0)
  expect(app.prefs.prefs.sidebarWidth).toBe(55)
  await click("Restore defaults…")
  await click("Restore defaults", 31)
  expect(app.saved.at(-1)?.sidebarWidth).toBe(38)
  expect(app.saved.at(-1)?.theme).toBeUndefined()
  expect(app.saved.at(-1)?.images).toBeUndefined()
  expect(app.saved.at(-1)?.syntax).toBeUndefined()
  expect(s.captureCharFrame()).toContain("Light ›")
  expect(s.captureCharFrame()).toContain("Off ›")
})
test("a narrow settings dialog returns from a choice with the back arrow", async () => {
  const app = await renderApp({ width: 42, height: 16 })
  s = app.setup
  await click("Settings")
  await click("Theme")
  expect(s.captureCharFrame()).not.toContain("Message layout")
  await click("← Settings")
  expect(s.captureCharFrame()).toContain("Message layout")
  expect(app.saved).toHaveLength(0)
})

test("custom themes recolor the open settings dialog immediately", async () => {
  const config = defaultConfig()
  config.themes.ocean = { base: "dark", colors: { surfaceHigh: "#123456" } }
  const app = await renderApp({ config })
  s = app.setup
  await click("Settings")
  await click("Theme")
  await click("Ocean")
  expect(app.saved.at(-1)?.theme).toBe("ocean")
  const at = locate(s.captureCharFrame(), "Settings", 23)
  const title = s.captureSpans().lines[at.y]!.spans.find(span => span.text.includes("Settings"))
  expect(title?.bg.toInts()).toEqual([18, 52, 86, 255])
})
test("the theme picker shows palette samples and applies each preset without closing settings", async () => {
  const app = await renderApp()
  s = app.setup
  await click("Settings")
  for (const [label, name] of [["Nord", "nord"], ["Everforest", "everforest"], ["Dracula", "dracula"], ["One Dark", "one-dark"], ["GitHub", "github"], ["SynthWave '84", "synthwave-84"]] as const) {
    await click("Theme")
    const row = locate(s.captureCharFrame(), label)
    expect(s.captureCharFrame().split("\n")[row.y]).toContain("██████████")
    await click(label)
    expect(app.saved.at(-1)?.theme).toBe(name)
    expect(s.captureCharFrame()).toContain(`${label} ›`)
    const title = locate(s.captureCharFrame(), "Settings", 23)
    const span = s.captureSpans().lines[title.y]!.spans.find(part => part.text.includes("Settings"))
    expect(span?.bg.toInts()).toEqual(parseColor(builtinThemes[name].surfaceHigh).toInts())
  }
})

test("Settings → Syntax highlighting toggles code highlighting live and persists", async () => {
  const app = await renderApp({ width: 110, height: 34 })
  s = app.setup
  await app.store.actions.send("```rust\nfn main() { let x = 42; }\n```")
  await s.waitForFrame(f => f.includes("fn main()"))
  const pos = locate(s.captureCharFrame(), "fn main()", 36)
  const fnSpan = () => s.captureSpans().lines[pos.y]?.spans.find(span => span.text.trim() === "fn")
  for (let i = 0; i < 60 && !fnSpan(); i++) {
    await Bun.sleep(20)
    await s.flush()
  }
  expect(fnSpan()?.fg.toInts()).toEqual(parseColor(builtinThemes.dark.accent).toInts())

  // Switching to Off immediately drops highlighting to plain code.
  await click("Settings")
  await click("Syntax highlighting")
  expect(s.captureCharFrame()).toContain("Extended downloads pinned grammars.")
  await click("Off", 32)
  expect(app.saved.at(-1)?.syntax).toBe("off")
  expect(mergePrefs(prefsFromConfig(defaultConfig()), app.saved.at(-1)).syntax).toBe("off")
  await esc()
  expect(fnSpan()).toBeUndefined()
  const plain = s.captureSpans().lines[pos.y]?.spans.find(span => span.text.includes("fn main()"))
  expect(plain?.fg.toInts()).toEqual(parseColor(builtinThemes.dark.code).toInts())

  // Switching to Extended persists and re-enables highlighting, and recoloring theme works live.
  await click("Settings")
  await click("Syntax highlighting")
  await click("Extended", 32)
  expect(app.saved.at(-1)?.syntax).toBe("extended")
  await click("Theme")
  await click("Dracula")
  await esc()
  for (let i = 0; i < 60 && !fnSpan(); i++) {
    await Bun.sleep(20)
    await s.flush()
  }
  expect(fnSpan()?.fg.toInts()).toEqual(parseColor(builtinThemes.dracula.accent).toInts())
})

test("Settings → Log out asks for confirmation before logging out and returns to login", async () => {
  const app = await renderApp()
  s = app.setup
  await click("Settings")
  await click("Log out…")
  const prompt = s.captureCharFrame()
  expect(prompt).toContain("Log out of Telegram?")
  expect(prompt).toContain("Are you sure you want to log out?")

  // Cancelling keeps the session active and returns to Settings.
  await click("Cancel")
  expect(app.store.tg.auth.kind).toBe("ready")
  expect(s.captureCharFrame()).toContain("Log out…")

  // Confirming logs out, closes overlays, clears session state, and returns to login.
  await click("Log out…")
  const cancel = locate(s.captureCharFrame(), "Cancel", 31)
  await s.mockMouse.click(cancel.x, cancel.y + 1)
  await s.waitForFrame(f => f.includes("Scan to log in"))
  expect(app.ui.hasOverlay()).toBe(false)
  expect(app.store.tg.meId).toBeUndefined()
  expect(Object.keys(app.store.tg.chats)).toHaveLength(0)

  // Logging back in reloads chats cleanly.
  app.demo.scanQr()
  await s.waitForFrame(f => f.includes("Note to self"))
  expect(app.store.tg.auth.kind).toBe("ready")
})
test("Settings links to the keyboard shortcuts; Esc or ← Settings goes back", async () => {
  const app = await renderApp({ width: 110, height: 50 })
  s = app.setup
  await click("Settings")
  await s.waitForFrame(f => f.includes("Keyboard shortcuts") && f.includes("F1 ›"))
  await click("Keyboard shortcuts")
  await s.waitForFrame(f => f.includes("← Settings") && f.includes("Keyboard shortcuts") && f.includes("Quit") && !f.includes("Message layout"))
  await esc()
  await s.waitForFrame(f => f.includes("Message layout") && !f.includes("← Settings"))
  expect(app.ui.overlays().length).toBe(1)
  await click("Keyboard shortcuts")
  await s.waitForFrame(f => f.includes("← Settings"))
  await click("← Settings")
  await s.waitForFrame(f => f.includes("Message layout"))
  expect(app.ui.overlays().length).toBe(1)
})

test("from the keyboard: ↓ to Keyboard shortcuts and Enter", async () => {
  const app = await renderApp({ width: 110, height: 50 })
  s = app.setup
  s.mockInput.pressKey("F2")
  await s.waitForFrame(f => f.includes("Message layout"))
  for (let i = 0; i < 7; i++) s.mockInput.pressArrow("down")
  s.mockInput.pressEnter()
  await s.waitForFrame(f => f.includes("← Settings") && f.includes("Quit"))
  expect(app.ui.overlays().length).toBe(2)
})
