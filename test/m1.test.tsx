import { afterEach, expect, test } from "bun:test"
import { CliRenderEvents } from "@opentui/core"
import { DEMO_CODE } from "../src/telegram/demo"
import { locate, renderApp, type Setup } from "./helpers"

let setup: Setup | undefined
afterEach(async () => {
  await setup?.dispose()
  setup = undefined
})

const click = async (s: Setup, text: string) => {
  const at = locate(s.captureCharFrame(), text)
  await s.mockMouse.click(at.x, at.y)
}

// --- Login

test("login starts with a QR code; scanning it logs in", async () => {
  const app = await renderApp({ demo: { loggedOut: true } })
  setup = app.setup
  await setup.waitForFrame((f) => f.includes("Scan to log in") && f.includes("Settings → Devices"))
  app.demo.scanQr()
  await setup.waitForFrame((f) => f.includes("Note to self"))
})

test("phone login: bad number, wrong code, then two-step password", async () => {
  const app = await renderApp({ demo: { loggedOut: true, password: "hunter2" } })
  setup = app.setup
  await setup.waitForFrame((f) => f.includes("Log in with phone number"))
  await click(setup, "Log in with phone number")
  await setup.waitForFrame((f) => f.includes("Phone number, with the country code"))

  await setup.mockInput.typeText("123")
  setup.mockInput.pressEnter()
  await setup.waitForFrame((f) => f.includes("That number isn't valid"))

  await setup.mockInput.typeText("4567890")
  setup.mockInput.pressEnter()
  await setup.waitForFrame((f) => f.includes("Enter the code") && f.includes("Telegram on your other device"))

  await setup.mockInput.typeText("00000")
  setup.mockInput.pressEnter()
  await setup.waitForFrame((f) => f.includes("That code is wrong"))

  for (let i = 0; i < 5; i++) setup.mockInput.pressBackspace()
  await setup.mockInput.typeText(DEMO_CODE)
  setup.mockInput.pressEnter()
  await setup.waitForFrame((f) => f.includes("Two-step verification") && f.includes("hint: the usual"))

  await setup.mockInput.typeText("hunter2")
  const masked = await setup.waitForFrame((f) => f.includes("•••••••"))
  expect(masked).not.toContain("hunter2")
  setup.mockInput.pressEnter()
  await setup.waitForFrame((f) => f.includes("Note to self"))
})

test("from the phone form you can go back to the QR code", async () => {
  const app = await renderApp({ demo: { loggedOut: true } })
  setup = app.setup
  await setup.waitForFrame((f) => f.includes("Log in with phone number"))
  await click(setup, "Log in with phone number")
  await setup.waitForFrame((f) => f.includes("QR code instead"))
  await click(setup, "QR code instead")
  await setup.waitForFrame((f) => f.includes("Scan to log in"))
})

// --- Chat list

test("folder tabs filter the list and show unread badges", async () => {
  const app = await renderApp()
  setup = app.setup
  expect(setup.captureCharFrame()).toMatch(/All chats\s+1\s+Personal\s+1/)
  // Only the chat list column (the chat header also says "Saved Messages").
  const list = (f: string) => f.split("\n").map((l) => l.slice(0, 30)).join("\n")
  await click(setup, "Personal")
  await setup.waitForFrame((f) => !list(f).includes("Saved Messages") && list(f).includes("Alice"))
  setup.mockInput.pressKey("\x1b[6;5~") // Ctrl+PageDown (no named key in the mock); wraps around to All chats
  await setup.waitForFrame((f) => list(f).includes("Saved Messages"))
  expect(app.store.view.list).toEqual({ kind: "main" })
})

test("the archive row opens archived chats; Esc comes back", async () => {
  const app = await renderApp()
  setup = app.setup
  expect(setup.captureCharFrame()).not.toContain("Old Channel")
  await click(setup, "Archived chats")
  await setup.waitForFrame((f) => f.includes("Old Channel") && f.includes("Book club") && f.includes("←"))
  setup.mockInput.pressEscape()
  await Bun.sleep(100)
  await setup.waitForFrame((f) => f.includes("Saved Messages") && !f.includes("Old Channel"))
  setup.mockInput.pressKey("a", { meta: true })
  await setup.waitForFrame((f) => f.includes("Old Channel"))
})

test("the archive row expands to list archived chats, and the choice is saved", async () => {
  const app = await renderApp()
  setup = app.setup
  const frame = setup.captureCharFrame()
  const row = locate(frame, "Archived chats")
  const plus = frame.split("\n")[row.y]!.lastIndexOf("+")
  await setup.mockMouse.click(plus, row.y)
  await setup.waitForFrame((f) => f.includes("Old Channel, Book"))
  expect(app.saved.at(-1)?.archive).toBe("expanded")
  expect(app.store.view.list.kind).toBe("main") // the toggle doesn't open the archive
  setup.mockInput.pressKey("a", { meta: true, shift: true })
  await setup.waitForFrame((f) => !f.includes("Old Channel, Book"))
})

// --- Chat

test("scrolling to the top loads older messages and keeps your place", async () => {
  const app = await renderApp({ height: 30 })
  setup = app.setup
  await app.store.actions.selectChat(12)
  await setup.waitForFrame((f) => f.includes("TDLib baseline is in.") && f.includes("Formatted text works"))
  expect(app.store.tg.messages[12]).toHaveLength(50)
  const chatArea = { x: 60, y: 12 }
  // One wheel step is one row here; the first page is ~150 rows tall.
  for (let i = 0; i < 400 && app.store.tg.messages[12]!.length === 50; i++) await setup.mockMouse.scroll(chatArea.x, chatArea.y, "up")
  expect(app.store.tg.messages[12]!.length).toBe(100)
  // The oldest messages of the first page (#73, #74) stay on screen while the older page lands above them.
  const frame = await setup.waitForFrame((f) => /#7[34] /.test(f))
  expect(frame).not.toContain("#23 ")
  // Keep going until the start of the chat.
  for (let i = 0; i < 2000 && !app.store.tg.historyStart[12]; i++) await setup.mockMouse.scroll(chatArea.x, chatArea.y, "up")
  expect(app.store.tg.messages[12]).toHaveLength(122)
})

test("opening a chat marks what's on screen as read, but not while the window is in the background", async () => {
  const app = await renderApp()
  setup = app.setup
  setup.renderer.emit(CliRenderEvents.BLUR)
  await app.store.actions.selectChat(11)
  await setup.waitForFrame((f) => f.includes("Very 1870s"))
  await setup.flush()
  expect(app.store.tg.chats[11]?.unreadCount).toBe(2)
  setup.renderer.emit(CliRenderEvents.FOCUS)
  await setup.waitForFrame(() => app.store.tg.chats[11]?.unreadCount === 0)
  expect(app.store.tg.unreadChats.main).toBe(0)
})

test("formatted text: spoilers are hidden until the message is clicked", async () => {
  const app = await renderApp({ height: 40 })
  setup = app.setup
  await app.store.actions.selectChat(12)
  const frame = await setup.waitForFrame((f) => f.includes("Formatted text works"))
  expect(frame).not.toContain("secret spoiler")
  expect(frame).toContain("░░░░░░ ░░░░░░░")
  expect(frame).toContain("bun check")
  expect(frame).toContain("Quotes get a bar.")
  await click(setup, "░░░░░░")
  await setup.waitForFrame((f) => f.includes("secret spoiler"))
  // Bold is real bold, not just text.
  const spans = setup.captureSpans().lines.flatMap((l) => l.spans)
  expect(spans.find((s) => s.text === "bold")?.attributes).toBeTruthy()
})

// --- Narrow layout

test("narrow windows show one screen at a time, with ← and Esc to go back", async () => {
  const app = await renderApp({ width: 60 })
  setup = app.setup
  let frame = setup.captureCharFrame()
  expect(frame).toContain("Saved Messages")
  expect(frame).not.toContain("Write a message")
  await click(setup, "teletty dev")
  frame = await setup.waitForFrame((f) => f.includes("Write a message") && f.includes("TDLib baseline is in."))
  expect(frame).not.toContain("Saved Messages")
  await click(setup, "←")
  await setup.waitForFrame((f) => f.includes("Saved Messages") && !f.includes("Write a message"))
  setup.mockInput.pressEnter() // opens the selected chat
  await setup.waitForFrame((f) => f.includes("Write a message"))
  setup.mockInput.pressEscape()
  await Bun.sleep(100)
  await setup.waitForFrame((f) => !f.includes("Write a message"))
})