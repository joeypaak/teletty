import { CliRenderEvents } from "@opentui/core"
import { afterEach, expect, test } from "bun:test"
import { locate, renderApp, type Setup } from "./helpers"

let setup: Setup | undefined
afterEach(async () => {
  await setup?.dispose()
  setup = undefined
})

const chatArea = (frame: string, fromX = 35) => frame.split("\n").map((l) => l.slice(fromX)).join("\n")
const sidebarArea = (frame: string, toX = 34) => frame.split("\n").map((l) => l.slice(0, toX)).join("\n")

test("opening an unread group chat lands on the oldest unread message with an 'Unread messages' line and pages newer messages on scroll", async () => {
  const app = await renderApp({ width: 100, height: 24 })
  setup = app.setup

  // Mark messages after id 140 (#41) unread in teletty dev (chat 12, ids 100..221).
  app.demo.setUnread(12, 140)
  await setup.flush()
  const initialUnread = app.store.tg.chats[12]!.unreadCount
  expect(initialUnread).toBeGreaterThan(50)

  await app.store.actions.selectChat(12)
  const frame = await setup.waitForFrame((f) => chatArea(f).includes("Unread messages") && chatArea(f).includes("#42 "))
  const area = chatArea(frame)
  // Opens at the oldest unread message (#42, id 141), not the most recent (TDLib baseline is in.).
  expect(area).not.toContain("TDLib baseline is in.")
  const lines = area.split("\n")
  const dividerY = lines.findIndex((l) => l.includes("Unread messages"))
  const firstUnreadY = lines.findIndex((l) => l.includes("#42 "))
  expect(dividerY).toBeGreaterThan(0)
  expect(firstUnreadY).toBeGreaterThan(dividerY)

  // Only visible messages were marked read; messages further down remain unread and detached.
  await setup.waitForFrame(() => app.store.tg.chats[12]!.unreadCount < initialUnread)
  expect(app.store.tg.chats[12]!.unreadCount).toBeGreaterThan(40)
  expect(app.store.actions.isDetached(12)).toBe(true)

  // Scrolling down loads the remaining newer pages all the way to the newest message and clears unread count.
  for (let i = 0; i < 250 && !chatArea(setup.captureCharFrame()).includes("TDLib baseline is in."); i++) {
    await setup.mockMouse.scroll(60, 12, "down")
    await setup.renderOnce()
  }
  await setup.waitForFrame((f) => chatArea(f).includes("TDLib baseline is in.") && app.store.tg.chats[12]!.unreadCount === 0)
  expect(app.store.actions.isDetached(12)).toBe(false)

  // Leaving and reopening a now-read group chat lands at the newest message with no "Unread messages" line.
  await app.store.actions.selectChat(10)
  await setup.waitForFrame((f) => chatArea(f).includes("Note to self"))
  await app.store.actions.selectChat(12)
  const reopened = await setup.waitForFrame((f) => chatArea(f).includes("TDLib baseline is in."))
  expect(chatArea(reopened)).not.toContain("Unread messages")
})

test("bubble layout opens at the oldest unread message, breaks grouping at the divider, and resumes from the new unread point on reopen", async () => {
  const app = await renderApp({ width: 100, height: 24, prefs: { messageLayout: "bubbles" } })
  setup = app.setup

  // In teletty dev, ids 206 (#107) and 207 (#108) are consecutive messages from Bob; id 205 is outgoing.
  // Mark after id 205 unread so 206 (#107) is the oldest unread message (all unread fit in the bottom window).
  app.demo.setUnread(12, 205)
  await setup.flush()

  await app.store.actions.selectChat(12)
  const frame = await setup.waitForFrame((f) => chatArea(f).includes("Unread messages") && chatArea(f).includes("#107 "))
  const area = chatArea(frame)
  expect(area).not.toContain("TDLib baseline is in.")
  const lines = area.split("\n")
  const dividerY = lines.findIndex((l) => l.includes("Unread messages"))
  const senderY = lines.findIndex((l, y) => y > dividerY && l.includes("Bob"))
  const firstUnreadY = lines.findIndex((l) => l.includes("#107 "))
  expect(dividerY).toBeGreaterThan(0)
  expect(senderY).toBeGreaterThan(dividerY)
  expect(firstUnreadY).toBeGreaterThan(senderY)

  // Wait for visible messages (up to ~208) to be marked read, leaving newer ones unread.
  await setup.waitForFrame(() => app.store.tg.chats[12]!.lastReadInboxId > 205)
  const partialReadId = app.store.tg.chats[12]!.lastReadInboxId
  expect(app.store.tg.chats[12]!.unreadCount).toBeGreaterThan(0)

  // Leave and reopen: should now open at the next oldest unread message (> partialReadId).
  await app.store.actions.selectChat(10)
  await setup.waitForFrame((f) => chatArea(f).includes("Note to self"))
  await app.store.actions.selectChat(12)
  const nextFrame = await setup.waitForFrame((f) => chatArea(f).includes("Unread messages") && !chatArea(f).includes("#107 "))
  expect(chatArea(nextFrame)).toContain("Unread messages")
  expect(app.store.view.unreadAfterId).toBe(partialReadId)
})

test("opening an unread forum topic shows the 'Unread messages' line above its oldest unread message", async () => {
  const app = await renderApp({ width: 110, height: 32 })
  setup = app.setup

  // In Workshop (chat 16), General (topic 1) has incoming messages 400, 401, 402; mark after 400 unread so 401 is oldest unread.
  app.demo.setUnread(16, 400, 1)
  await app.store.actions.selectChat(16)
  await setup.waitForFrame((f) => f.includes("Topics") && f.includes("General") && f.includes("2 unread"))

  const gen = locate(setup.captureCharFrame(), "General")
  await setup.mockMouse.click(gen.x + 1, gen.y)
  const frame = await setup.waitForFrame((f) => chatArea(f).includes("Unread messages") && chatArea(f).includes("Which day works best?"))
  const lines = chatArea(frame).split("\n")
  const welcomeY = lines.findIndex((l) => l.includes("Welcome to the workshop!"))
  const dividerY = lines.findIndex((l) => l.includes("Unread messages"))
  const pollY = lines.findIndex((l) => l.includes("Which day works best?"))
  expect(dividerY).toBeGreaterThan(welcomeY)
  expect(pollY).toBeGreaterThan(dividerY)
})

test("sending a message while viewing a detached unread window jumps to the bottom and shows the sent message", async () => {
  const app = await renderApp({ width: 100, height: 24 })
  setup = app.setup

  app.demo.setUnread(12, 140)
  await app.store.actions.selectChat(12)
  await setup.waitForFrame((f) => chatArea(f).includes("Unread messages") && chatArea(f).includes("#42 "))
  expect(app.store.actions.isDetached(12)).toBe(true)

  await app.store.actions.send("Catching up now!")
  const frame = await setup.waitForFrame((f) => chatArea(f).includes("Catching up now!") && chatArea(f).includes("TDLib baseline is in."))
  expect(app.store.actions.isDetached(12)).toBe(false)
  expect(chatArea(frame)).toContain("Catching up now!")
  expect(chatArea(frame)).not.toContain("Unread messages")
})

test("scrolling up from a detached unread window loads older read context messages", async () => {
  const app = await renderApp({ width: 100, height: 24 })
  setup = app.setup

  app.demo.setUnread(12, 140)
  await setup.flush()
  await app.store.actions.selectChat(12)
  await setup.waitForFrame((f) => chatArea(f).includes("Unread messages") && chatArea(f).includes("#42 "))
  const initialCount = app.store.actions.activeMessages().length
  expect(app.store.actions.activeMessages()[0]!.id).toBeGreaterThan(100)

  for (let i = 0; i < 80 && app.store.actions.activeMessages().length === initialCount; i++) {
    await setup.mockMouse.scroll(60, 12, "up")
    await setup.renderOnce()
  }
  expect(app.store.actions.activeMessages().length).toBeGreaterThan(initialCount)
  expect(app.store.actions.activeMessages()[0]!.id).toBe(100)
})

test("opening an unread group chat while blurred lands on 'Unread messages' without marking read until focused", async () => {
  const app = await renderApp({ width: 100, height: 24 })
  setup = app.setup

  app.demo.setUnread(12, 140)
  await setup.flush()
  const initialUnread = app.store.tg.chats[12]!.unreadCount

  setup.renderer.emit(CliRenderEvents.BLUR)
  await app.store.actions.selectChat(12)
  await setup.waitForFrame((f) => chatArea(f).includes("Unread messages") && chatArea(f).includes("#42 "))
  await setup.flush()
  expect(app.store.tg.chats[12]!.unreadCount).toBe(initialUnread)

  setup.renderer.emit(CliRenderEvents.FOCUS)
  await setup.waitForFrame(() => app.store.tg.chats[12]!.unreadCount < initialUnread)
  expect(app.store.tg.chats[12]!.unreadCount).toBeGreaterThan(40)
})

test("clicking the active chat again in the chat list jumps to the latest message from a detached unread window", async () => {
  const app = await renderApp({ width: 100, height: 24 })
  setup = app.setup

  app.demo.setUnread(12, 140)
  await setup.flush()

  // First click opens the unread group chat at its oldest unread message.
  const firstClick = locate(sidebarArea(setup.captureCharFrame()), "teletty dev")
  await setup.mockMouse.click(firstClick.x + 1, firstClick.y)
  await setup.waitForFrame((f) => chatArea(f).includes("Unread messages") && chatArea(f).includes("#42 "))
  expect(app.store.actions.isDetached(12)).toBe(true)
  expect(chatArea(setup.captureCharFrame())).not.toContain("TDLib baseline is in.")

  // Clicking the active chat again jumps straight to the newest message, re-attaches, and marks read.
  const secondClick = locate(sidebarArea(setup.captureCharFrame()), "teletty dev")
  await setup.mockMouse.click(secondClick.x + 1, secondClick.y)
  const frame = await setup.waitForFrame(
    (f) => chatArea(f).includes("TDLib baseline is in.") && app.store.tg.chats[12]!.unreadCount === 0,
  )
  expect(app.store.actions.isDetached(12)).toBe(false)
  expect(chatArea(frame)).not.toContain("Unread messages")
})

test("clicking the active chat again when scrolled up jumps to the latest message while keeping composer text", async () => {
  const app = await renderApp({ width: 100, height: 24 })
  setup = app.setup

  await app.store.actions.selectChat(12)
  await setup.waitForFrame((f) => chatArea(f).includes("TDLib baseline is in."))

  // Type a draft and scroll far up into older history.
  await setup.mockInput.typeText("work in progress")
  await setup.waitForFrame((f) => chatArea(f).includes("work in progress"))
  for (let i = 0; i < 60 && chatArea(setup.captureCharFrame()).includes("TDLib baseline is in."); i++) {
    await setup.mockMouse.scroll(60, 12, "up")
    await setup.renderOnce()
  }
  expect(chatArea(setup.captureCharFrame())).not.toContain("TDLib baseline is in.")

  // Clicking the already-open chat row jumps back to the bottom without discarding the typed draft.
  const row = locate(sidebarArea(setup.captureCharFrame()), "teletty dev")
  await setup.mockMouse.click(row.x + 1, row.y)
  const frame = await setup.waitForFrame((f) => chatArea(f).includes("TDLib baseline is in."))
  expect(chatArea(frame)).toContain("work in progress")
})

test("Alt+Shift+Down jumps to the latest message as the keyboard path", async () => {
  const app = await renderApp({ width: 100, height: 24 })
  setup = app.setup

  app.demo.setUnread(12, 140)
  await setup.flush()
  await app.store.actions.selectChat(12)
  await setup.waitForFrame((f) => chatArea(f).includes("Unread messages") && chatArea(f).includes("#42 "))
  expect(app.store.actions.isDetached(12)).toBe(true)

  setup.mockInput.pressKey("ARROW_DOWN", { meta: true, shift: true })
  await setup.waitForFrame(
    (f) => chatArea(f).includes("TDLib baseline is in.") && app.store.tg.chats[12]!.unreadCount === 0,
  )
  expect(app.store.actions.isDetached(12)).toBe(false)
})
