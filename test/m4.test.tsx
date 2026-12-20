import { reactionGlyph } from "../src/ui/format"
import { afterEach, expect, test } from "bun:test"
import { locate, renderApp, type Setup } from "./helpers"

let s: Setup
afterEach(async () => { await s?.dispose() })
async function click(text: string, button: 0 | 2 = 0) {
  const frame = s.captureCharFrame()
  const { x, y } = locate(frame, text)
  // locate returns a UTF-16 index. Joined emoji before the target occupy fewer cells.
  const column = Bun.stringWidth(frame.split("\n")[y]!.slice(0, x))
  await s.mockMouse.click(column, y, button)
}
async function workshop() {
  const app = await renderApp({ width: 110, height: 36 })
  s = app.setup
  await app.store.actions.selectChat(16)
  await s.waitForFrame(f => f.includes("Topics") && f.includes("General"))
  await click("General")
  await s.waitForFrame(f => f.includes("Check build"))
  return app
}

test("forum topic list, Back, isolated history, sending and drafts", async () => {
  const { store } = await workshop()
  expect(store.actions.activeMessages().length).toBe(3)
  await s.mockInput.typeText("draft in General")
  await click("←")
  await s.waitForFrame(f => f.includes("Topics") && f.includes("Design"))
  s.mockInput.pressArrow("down")
  s.mockInput.pressEnter()
  await s.waitForFrame(f => f.includes("Wallpaper sketches") && f.includes("Write a message"))
  expect(store.view.topicId).toBe(2)
  await s.mockInput.typeText("Nice!")
  s.mockInput.pressEnter()
  await s.waitForFrame(f => f.includes("Nice!") && f.includes("Write a message"))
  expect(store.actions.activeMessages().at(-1)?.topicId).toBe(2)
  s.mockInput.pressEscape()
  await Bun.sleep(100)
  await s.waitForFrame(f => f.includes("Topics"))
  await click("General")
  await s.waitForFrame(f => f.includes("draft in General") && !f.includes("Wallpaper sketches"))
})

test("vote, retract, bot callback and confirmed bot URL", async () => {
  const app = await workshop()
  await click("Saturday")
  await s.waitForFrame(f => f.includes("4 voters") && f.includes("50%"))
  await click("Retract vote")
  await s.waitForFrame(f => f.includes("3 voters") && !f.includes("Retract vote"))
  await click("Check build")
  await s.waitForFrame(f => f.includes("Build passed"))
  await click("Docs ↗")
  await s.waitForFrame(f => f.includes("Open this link?"))
  expect(app.opened).toEqual([])
  s.mockInput.pressEnter()
  await s.waitForFrame(() => app.opened.length > 0)
  expect(app.opened).toEqual(["https://opentui.com/"])
})

test("reaction chips toggle and More opens the full picker", async () => {
  await workshop()
  await click("👍 2")
  await s.waitForFrame(f => f.includes("👍 3"))
  await click("👍 3")
  await s.waitForFrame(f => f.includes("👍 2"))
  await click("Welcome to the workshop!", 2)
  await s.waitForFrame(f => f.includes("More…"))
  await click("More…")
  await s.waitForFrame(f => f.includes("Reactions") && f.includes("Thumbs up"))
  s.mockInput.pressArrow("right")
  s.mockInput.pressEnter()
  await s.waitForFrame(f => f.includes("❤️ 1"))
})

test("message search in chat and across chats opens the correct topic", async () => {
  const app = await renderApp()
  s = app.setup
  s.mockInput.pressKey("f", {ctrl:true})
  await s.waitForFrame(f => f.includes("Search messages"))
  await s.mockInput.typeText("Note to self")
  await Bun.sleep(240)
  await s.waitForFrame(f => f.includes("You · Note to self"))
  s.mockInput.pressEnter()
  await s.waitForFrame(() => !app.ui.hasOverlay())
  s.mockInput.pressKey("g", {meta:true})
  await s.waitForFrame(f => f.includes("Search messages"))
  await s.mockInput.typeText("sketches")
  await Bun.sleep(240)
  await s.waitForFrame(f => f.includes("Workshop · Wallpaper sketches"))
  s.mockInput.pressEnter()
  await s.waitForFrame(f => f.includes("Design") && f.includes("Write a message"))
  expect(app.store.view.topicId).toBe(2)
  s.mockInput.pressKey("r", {meta:true})
  await s.waitForFrame(f => f.includes("Reply to Alice"))
})
test("Find switches scope without losing the query", async () => {
  const app = await renderApp()
  s = app.setup
  await click("Find")
  await s.waitForFrame(f => f.includes("Search messages"))
  await s.mockInput.typeText("sketches")
  await Bun.sleep(240)
  await s.waitForFrame(f => f.includes("No messages found"))
  s.mockInput.pressKey("g", {meta:true})
  await Bun.sleep(240)
  await s.waitForFrame(f => f.includes("Workshop · Wallpaper sketches"))
})

test("poll actions are available from the keyboard in bubbles", async () => {
  await workshop()
  s.mockInput.pressKey("l", {meta:true})
  await s.waitForFrame(f => f.includes("▗▄") && f.includes("Saturday"))
  s.mockInput.pressArrow("up", {ctrl:true})
  s.mockInput.pressArrow("up", {ctrl:true})
  s.mockInput.pressKey("m", {meta:true})
  await s.waitForFrame(f => f.includes("Vote…"))
  await click("Vote…")
  await s.waitForFrame(f => !f.includes("Vote…") && f.includes("Vote"))
  s.mockInput.pressArrow("down")
  s.mockInput.pressEnter()
  await s.waitForFrame(f => f.includes("4 voters") && f.includes("75%"))
})

test("reaction presentation preserves existing selectors, skin tones and joined emoji", () => {
  expect(["❤", "❤️", "🕊", "✍", "✍🏽", "❤‍🔥", "🤷‍♂", "😶‍🌫", "👍"].map(reactionGlyph))
    .toEqual(["❤️", "❤️", "🕊️", "✍️", "✍🏽", "❤️‍🔥", "🤷‍♂️", "😶‍🌫️", "👍"])
})

test("the quick row, full picker and counts show emoji while taps use Telegram's original value", async () => {
  const app = await workshop()
  app.demo.reactions = async () => ["❤", "🕊", "✍", "❤‍🔥", "🤷‍♂"]
  await click("Welcome to the workshop!", 2)
  await s.waitForFrame(f => f.split("\n").some(line => ["❤️", "🕊️", "✍️", "❤️‍🔥", "🤷‍♂️", "More…"].every(g => line.includes(g))))
  await click("More…")
  await s.waitForFrame(f => f.includes("Reactions") && f.includes("❤️‍🔥"))
  await click("❤️‍🔥")
  await s.waitForFrame(f => f.includes("❤️‍🔥 1"))
  expect(app.store.actions.activeMessages()[0]?.reactions?.at(-1)?.emoji).toBe("❤‍🔥")
})
test("reaction grid keeps the column across a partial row and marks chosen reactions", async () => {
  await workshop()
  await click("👍 2")
  await s.waitForFrame(f => f.includes("👍 3"))
  await click("Welcome to the workshop!", 2)
  await s.waitForFrame(f => f.includes("More…"))
  await click("More…")
  await s.waitForFrame(f => f.includes("👍✓") && f.includes("Remove"))
  s.mockInput.pressArrow("down")
  await s.waitForFrame(f => f.includes("Hundred points"))
  s.mockInput.pressArrow("down")
  await s.waitForFrame(f => f.includes("Thumbs up"))
  s.mockInput.pressEnter()
  await s.waitForFrame(f => f.includes("👍 2") && !f.includes("Reactions"))
})

test("reaction grid reflows and scrolls to the focused row in a small terminal", async () => {
  await workshop()
  await click("Welcome to the workshop!", 2)
  await s.waitForFrame(f => f.includes("More…"))
  await click("More…")
  await s.waitForFrame(f => f.includes("Thumbs up"))
  s.resize(29, 12)
  await s.waitForFrame(f => f.includes("Thumbs up") && !f.includes("💯"))
  s.mockInput.pressArrow("down")
  await s.waitForFrame(f => f.includes("Eyes"))
  s.mockInput.pressArrow("down")
  await s.waitForFrame(f => f.includes("💯") && f.includes("Hundred"))
})

test("group chats report visible already-read messages to viewMessages and refresh history on reopen", async () => {
  const app = await renderApp({ width: 110, height: 34 })
  s = app.setup
  const viewedCalls: { chatId: number; ids: number[] }[] = []
  const origView = app.demo.viewMessages.bind(app.demo)
  app.demo.viewMessages = async (chatId, messageIds) => {
    viewedCalls.push({ chatId, ids: [...messageIds] })
    return origView(chatId, messageIds)
  }

  // Open already-read supergroup (teletty dev, chat 12): viewMessages still runs for visible messages so TDLib syncs reactions.
  await app.store.actions.selectChat(12)
  await s.waitForFrame((f) => f.includes("TDLib baseline is in."))
  await s.waitForFrame(() => viewedCalls.some((c) => c.chatId === 12 && c.ids.includes(221)))

  // Switch away and come back: history refreshes from backend (restoring TDLib's is_update_sent after cache unload) and viewMessages runs again.
  let historyCalls = 0
  const origHistory = app.demo.getHistory.bind(app.demo)
  app.demo.getHistory = async (chatId, from, limit, topicId) => {
    if (chatId === 12) historyCalls++
    return origHistory(chatId, from, limit, topicId)
  }
  await app.store.actions.selectChat(10)
  await s.waitForFrame((f) => f.includes("Note to self"))
  const beforeReopen = viewedCalls.filter((c) => c.chatId === 12).length
  await app.store.actions.selectChat(12)
  await s.waitForFrame(() => historyCalls >= 1 && viewedCalls.filter((c) => c.chatId === 12).length > beforeReopen)
})

test("reacting to any tile of an album targets the album lead message and shows the chip", async () => {
  const app = await renderApp({ width: 110, height: 70, prefs: { messageLayout: "bubbles", images: "cards" } })
  s = app.setup
  await app.store.actions.selectChat(15) // Photo club (supergroup)
  const frame = await s.waitForFrame((f) => f.includes("Three wallpaper ideas") && f.includes("Guess the colors."))
  // Find the second "Photo" card inside the album (message 302) and right-click it.
  const lines = frame.split("\n")
  const captionY = lines.findIndex((l) => l.includes("Three wallpaper ideas"))
  const photoYs = lines.map((l, y) => (y < captionY && l.indexOf("Photo", 35) >= 0 ? y : -1)).filter((y) => y >= 0)
  const secondTileY = photoYs.at(-2)!
  const secondTileX = lines[secondTileY]!.indexOf("Photo", 35)
  await s.mockMouse.click(secondTileX, secondTileY, 2)
  await s.waitForFrame((f) => f.includes("More…"))
  await click("👍")
  await s.waitForFrame((f) => f.includes("👍 1"))
  expect(app.store.tg.messages[15]?.find((m) => m.id === 301)?.reactions).toEqual([{ emoji: "👍", count: 1, chosen: true }])
  expect(app.store.tg.messages[15]?.find((m) => m.id === 302)?.reactions).toBeUndefined()
})
