import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { deflateSync } from "node:zlib"
import { defaultConfig } from "../src/config/config"
import { initials } from "../src/ui/avatar"
import { locate, renderApp, type Setup } from "./helpers"

let setup: Setup | undefined
afterEach(async () => {
  await setup?.dispose()
  setup = undefined
})

test("the header button hides and shows the chat list", async () => {
  const app = await renderApp()
  setup = app.setup
  const at = locate(setup.captureCharFrame(), "<")
  await setup.mockMouse.click(at.x, at.y)
  await setup.waitForFrame((f) => !f.includes("teletty dev") && f.includes(">"))
  expect(app.saved.at(-1)?.sidebarVisible).toBe(false)
  const again = locate(setup.captureCharFrame(), ">")
  await setup.mockMouse.click(again.x, again.y)
  await setup.waitForFrame((f) => f.includes("teletty dev"))
})

test("Alt+S toggles the chat list", async () => {
  const app = await renderApp()
  setup = app.setup
  setup.mockInput.pressKey("s", { meta: true })
  await setup.waitForFrame((f) => !f.includes("teletty dev"))
  expect(app.prefs.prefs.sidebarVisible).toBe(false)
})

test("dragging the divider resizes the chat list and saves once at the end", async () => {
  const app = await renderApp({ width: 120 })
  setup = app.setup
  const start = app.prefs.prefs.sidebarWidth // handle sits right after the sidebar
  await setup.mockMouse.drag(start, 10, start + 16, 10)
  await setup.flush()
  expect(app.prefs.prefs.sidebarWidth).toBe(start + 16)
  expect(app.saved.at(-1)?.sidebarWidth).toBe(start + 16)
})

test("a drag paints only the latest column per frame, then saves the release position once", async () => {
  const app = await renderApp({ width: 120 })
  setup = app.setup
  const mouse = setup.mockMouse
  const start = app.prefs.prefs.sidebarWidth
  await mouse.pressDown(start, 10)
  for (const x of [36, 40, 48, 43]) await mouse.moveTo(x, 10)
  expect(app.prefs.prefs.sidebarWidth).toBe(start)
  await setup.renderOnce()
  expect(app.prefs.prefs.sidebarWidth).toBe(43)
  expect(locate(setup.captureCharFrame(), "│").x).toBe(43)
  expect(app.saved).toHaveLength(0)

  await mouse.moveTo(50, 10)
  await mouse.release(52, 10)
  expect(app.prefs.prefs.sidebarWidth).toBe(52)
  await setup.flush()
  expect(app.prefs.prefs.sidebarWidth).toBe(52)
  expect(app.saved.map(p => p.sidebarWidth)).toEqual([52])
})

test("the chat list stops at 24, snaps to avatars-only when dragged further, and never crushes the chat", async () => {
  const app = await renderApp({ width: 100 })
  setup = app.setup
  const start = app.prefs.prefs.sidebarWidth
  // First minimal size stops at 24 when dragged near it (above the snap midpoint 16).
  await setup.mockMouse.drag(start, 10, 20, 10)
  await setup.flush()
  expect(app.prefs.prefs.sidebarWidth).toBe(24)
  const normalBottom = setup.captureCharFrame().trimEnd().split("\n").at(-1)!.slice(0, 24)
  expect(normalBottom).toContain("Settings")
  expect(normalBottom).not.toContain("You")

  // Dragging further past column 16 snaps ("clicks") to 8 (profile pictures + search & settings icons).
  await setup.mockMouse.drag(24, 10, 10, 10)
  await setup.flush()
  expect(app.prefs.prefs.sidebarWidth).toBe(8)
  const frame = setup.captureCharFrame()
  const sidebarLines = frame.trimEnd().split("\n").map((l) => l.slice(0, 8))
  const sidebar = sidebarLines.join("\n")
  expect(sidebar).not.toContain("Search")
  expect(sidebar).not.toContain("Settings")
  expect(sidebar).not.toContain("Saved")
  expect(sidebar).not.toContain("⇩")
  expect(sidebar).toContain("⌕")
  expect(sidebar).toContain("+")
  expect(sidebar).toContain("⚙")
  expect(sidebar).toContain("SM")
  expect(sidebar).toContain("TD")
  // Equal 2-col padding on both sides of the 4-col column (no scrollbar in compact mode).
  expect(sidebarLines.at(-1)).toBe("  ●  ⚙  ")

  // Clicking a profile picture still opens that chat.
  const aliceAvatar = locate(sidebar, " A ")
  await setup.mockMouse.click(aliceAvatar.x + 1, aliceAvatar.y)
  await setup.waitForFrame((f) => f.includes("Very 1870s"))

  // Clicking the search icon opens the search dialog.
  const searchIcon = locate(sidebar, "⌕")
  await setup.mockMouse.click(searchIcon.x, searchIcon.y)
  await setup.waitForFrame((f) => f.includes("Chats, people, @usernames"))
  setup.mockInput.pressEscape()
  await Bun.sleep(100)
  await setup.waitForFrame((f) => !f.includes("Chats, people, @usernames"))

  // Clicking the settings icon opens Settings.
  const settingsIcon = locate(sidebar, "⚙")
  await setup.mockMouse.click(settingsIcon.x, settingsIcon.y)
  await setup.waitForFrame((f) => f.includes("Settings") && f.includes("Theme"))
  setup.mockInput.pressEscape()
  await Bun.sleep(100)
  await setup.waitForFrame((f) => !f.includes("Theme"))

  // Dragging right past 16 snaps back to 24; dragging all the way right caps at width - 40.
  await setup.mockMouse.drag(8, 10, 20, 10)
  await setup.flush()
  expect(app.prefs.prefs.sidebarWidth).toBe(24)
  await setup.mockMouse.drag(24, 10, 99, 10)
  await setup.flush()
  expect(app.prefs.prefs.sidebarWidth).toBe(60) // 100 columns - 40 for the chat
})

test("Alt+Shift+←/→ steps the sidebar and snaps between 24 and 8", async () => {
  const app = await renderApp({ prefs: { sidebarWidth: 26 } })
  setup = app.setup
  setup.mockInput.pressKey("ARROW_LEFT", { meta: true, shift: true })
  await setup.flush()
  expect(app.prefs.prefs.sidebarWidth).toBe(24)
  setup.mockInput.pressKey("ARROW_LEFT", { meta: true, shift: true })
  await setup.flush()
  expect(app.prefs.prefs.sidebarWidth).toBe(8)
  setup.mockInput.pressKey("ARROW_RIGHT", { meta: true, shift: true })
  await setup.flush()
  expect(app.prefs.prefs.sidebarWidth).toBe(24)
  setup.mockInput.pressKey("ARROW_RIGHT", { meta: true, shift: true })
  await setup.flush()
  expect(app.prefs.prefs.sidebarWidth).toBe(26)
})

test("Alt+Shift+→ widens the chat list", async () => {
  const app = await renderApp()
  setup = app.setup
  const start = app.prefs.prefs.sidebarWidth
  setup.mockInput.pressKey("ARROW_RIGHT", { meta: true, shift: true })
  await setup.flush()
  expect(app.prefs.prefs.sidebarWidth).toBe(start + 2)
})

test("the chat header leaves layout to Settings and shortcuts", async () => {
  const app = await renderApp()
  setup = app.setup
  const header = () => setup!.captureCharFrame().split("\n").slice(0, 3).join("\n")
  expect(header()).toContain("Find")
  expect(header()).not.toContain("Bubbles")
  setup.mockInput.pressKey("l", { meta: true })
  await setup.waitForFrame(f => f.includes("▗▄"))
  expect(header()).not.toContain("▤ List")
  setup.mockInput.pressKey("l", { meta: true })
  await setup.waitForFrame(f => !f.includes("▗▄"))
})

test("bubbles: yours on the right, others on the left", async () => {
  const app = await renderApp({ prefs: { messageLayout: "bubbles" } })
  setup = app.setup
  await app.store.actions.selectChat(11)
  await app.store.actions.send("mine")
  const frame = await setup.waitForFrame((f) => f.includes("mine") && f.includes("Very 1870s"))
  // The bubble shows "mine" followed by its time; the sidebar preview shows "mine" with a badge.
  const bubble = frame.split("\n").map((line, y) => ({ y, x: line.search(/mine  \d\d:\d\d/) })).find((p) => p.x >= 0)!
  expect(bubble.x).toBeGreaterThan(locate(frame, "Very 1870s").x + 20)
})

test("sidebar previews and bubble timestamp placement follow edits and resizes", async () => {
  const app = await renderApp({ width: 120, prefs: { messageLayout: "bubbles" } })
  setup = app.setup
  const { actions } = app.store
  await actions.selectChat(11)
  await actions.send("short")
  const sent = actions.activeMessages().at(-1)!
  const text = "Updated message with enough words"
  await actions.editMessage(11, sent.id, text)
  const inline = /Updated message with enough words  edited \d\d:\d\d/
  const wide = await setup.waitForFrame(f => inline.test(f))
  expect(locate(wide, "Updated message").x).toBeLessThan(34)
  await setup.mockMouse.drag(34, 10, 70, 10)
  await setup.waitForFrame(f => f.includes(text) && !inline.test(f))
  await setup.mockMouse.drag(70, 10, 34, 10)
  await setup.waitForFrame(f => inline.test(f))
})

test("channels and read-only chats hide the message input box", async () => {
  const app = await renderApp({ width: 110, height: 34 })
  setup = app.setup

  // Private chat shows the input box and Attach button.
  expect(setup.captureCharFrame()).toContain("Write a message…")
  expect(setup.captureCharFrame()).toContain("+ Attach")

  // Channel (Old Channel, id 13) hides the input box and Attach button.
  await app.store.actions.selectChat(13)
  const channelFrame = await setup.waitForFrame((f) => f.includes("Old Channel") && !f.includes("Write a message…"))
  expect(channelFrame).not.toContain("+ Attach")
  expect(channelFrame).not.toContain("Enter send")

  // Restricted group (canSendMessages: false) also hides the input box.
  await app.store.actions.selectChat(12)
  await setup.waitForFrame((f) => f.includes("Write a message…"))
  app.store.dispatch({ type: "chatPatch", chatId: 12, patch: { canSendMessages: false } })
  const restricted = await setup.waitForFrame((f) => !f.includes("Write a message…"))
  expect(restricted).not.toContain("+ Attach")
})

test("avatars fall back to colored initials", async () => {
  const app = await renderApp({ width: 100 })
  setup = app.setup
  expect(setup.captureCharFrame()).toContain("SM")
  expect(initials("Alice Morse")).toBe("AM")
  expect(initials("🚀 teletty dev")).toBe("TD")
  expect(initials("")).toBe("?")
})
/** A solid-color PNG, so the test doesn't need an image fixture. */
function png(size: number, rgb: [number, number, number]): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(Bun.hash.crc32(body) >>> 0)
    return Buffer.concat([len, body, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr.set([8, 2, 0, 0, 0], 8) // 8-bit RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: size }, () => rgb).flat())])
  const raw = Buffer.concat(Array.from({ length: size }, () => row))
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))])
}

test("with photos on, a downloaded profile picture replaces the initials", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "avatar-")), "alice.png")
  writeFileSync(path, png(32, [200, 60, 90]))
  const config = defaultConfig()
  config.chat.avatars = "photos"
  const app = await renderApp({ config, width: 100 })
  setup = app.setup
  app.store.dispatch({ type: "chatPatch", chatId: 11, patch: { photo: { fileId: 77 } } })
  app.store.dispatch({ type: "file", file: { id: 77, path, done: true } })
  const alice = (f: string) => f.split("\n").find((l) => l.includes("1870s"))!
  await setup.waitForFrame((f) => !alice(f).includes(" A "))
  expect(app.store.tg.files[77]?.done).toBe(true)
  expect(setup.captureCharFrame()).toContain("SM") // chats without a photo keep their initials
})
