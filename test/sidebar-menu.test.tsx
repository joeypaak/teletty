import { afterEach, expect, test } from "bun:test"
import { locate, renderApp, type Setup } from "./helpers"

let setup: Setup | undefined
afterEach(async () => {
  await setup?.dispose()
  setup = undefined
})

test("right-clicking a sidebar chat opens actions without switching chats, and Preview leaves messages unread", async () => {
  const app = await renderApp({ width: 110, height: 34 })
  setup = app.setup

  // Starts on Saved Messages (chat 10); Alice (chat 11) has 2 unread messages.
  expect(app.store.view.selectedChatId).toBe(10)
  expect(app.store.tg.chats[11]?.unreadCount).toBe(2)

  // Right-click Alice in the sidebar.
  const alice = locate(setup.captureCharFrame(), "Alice")
  await setup.mockMouse.click(alice.x + 1, alice.y, 2)
  await setup.waitForFrame((f) => f.includes("Preview") && f.includes("Mark as read") && f.includes("Archive"))
  expect(app.store.view.selectedChatId).toBe(10)

  // Click Preview: loads Alice's messages without marking them read.
  const preview = locate(setup.captureCharFrame(), "Preview")
  await setup.mockMouse.click(preview.x + 1, preview.y)
  await setup.waitForFrame((f) => f.includes("unread stay unread") && f.includes("Very 1870s of you."))
  expect(app.store.view.selectedChatId).toBe(10)
  expect(app.store.tg.chats[11]?.unreadCount).toBe(2)

  // Press Enter inside Preview to switch to Alice's chat.
  setup.mockInput.pressEnter()
  await setup.waitForFrame((f) => !f.includes("unread stay unread"))
  expect(app.store.view.selectedChatId).toBe(11)
})

test("sidebar right-click toggles Pin, Mark read/unread, Mute, and Archive", async () => {
  const app = await renderApp({ width: 110, height: 34 })
  setup = app.setup

  const rightClick = async (name: string) => {
    const pos = locate(setup!.captureCharFrame(), name)
    await setup!.mockMouse.click(pos.x + 1, pos.y, 2)
    await setup!.waitForFrame((f) => f.includes("Preview"))
  }
  const pick = async (label: string, fromX = 0) => {
    const pos = locate(setup!.captureCharFrame(), label, fromX)
    await setup!.mockMouse.click(pos.x + 1, pos.y)
    await setup!.flush()
  }

  // Mark Alice as read, then mark as unread.
  await rightClick("Alice")
  await pick("Mark as read")
  await setup.waitForFrame(() => app.store.tg.chats[11]?.unreadCount === 0)

  await rightClick("Alice")
  await pick("Mark as unread")
  await setup.waitForFrame((f) => f.includes(" ● "))
  expect(app.store.tg.chats[11]?.markedUnread).toBe(true)

  // Mute Alice: shows muted icon.
  await rightClick("Alice")
  await pick("Mute")
  await setup.waitForFrame((f) => f.includes("🔕"))
  expect(app.store.tg.chats[11]?.muted).toBe(true)

  // Pin Alice in main list.
  await rightClick("Alice")
  await pick("Pin")
  await setup.waitForFrame(() => !!app.store.tg.chats[11]?.positions.find((p) => p.list.kind === "main")?.isPinned)

  // Archive Alice: disappears from main list.
  await rightClick("Alice")
  await pick("Archive", 8)
  await setup.waitForFrame(() => app.store.tg.chats[11]?.positions.some((p) => p.list.kind === "archive") ?? false)
})

test("Alt+P previews the open chat and Alt+Shift+M opens its chat menu", async () => {
  const app = await renderApp({ width: 110, height: 34 })
  setup = app.setup

  setup.mockInput.pressKey("p", { meta: true })
  await setup.waitForFrame((f) => f.includes("unread stay unread") && f.includes("Note to self"))
  setup.mockInput.pressEscape()
  await Bun.sleep(100)
  await setup.waitForFrame((f) => !f.includes("unread stay unread"))

  setup.mockInput.pressKey("m", { meta: true, shift: true })
  await setup.waitForFrame((f) => f.includes("Preview") && f.includes("Mark as unread"))
})
