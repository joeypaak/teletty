import { afterEach, expect, test } from "bun:test"
import { MouseButtons } from "@opentui/core/testing"
import { locate, renderApp, type Setup } from "./helpers"

let setup: Setup | undefined
afterEach(async () => {
  await setup?.dispose()
  setup = undefined
})

/** Columns right of the chat list (default width 34 + divider). */
const CHAT_X = 36
const inChat = (f: string, text: string) => f.split("\n").some((l) => l.indexOf(text, CHAT_X) >= 0)
const click = async (s: Setup, text: string, button: 0 | 2 = MouseButtons.LEFT, fromX = 0) => {
  const at = locate(s.captureCharFrame(), text, fromX)
  await s.mockMouse.click(at.x, at.y, button)
}
const esc = async (s: Setup) => {
  s.mockInput.pressEscape()
  await Bun.sleep(100) // a lone Esc is held briefly to tell it apart from escape sequences
}
const lastIn = (app: Awaited<ReturnType<typeof renderApp>>, chatId: number) => app.store.tg.messages[chatId]?.at(-1)

// --- Composer

test("Enter sends markdown; Alt+Enter starts a new line and the box grows", async () => {
  const app = await renderApp()
  setup = app.setup
  await setup.mockInput.typeText("**bold** first")
  setup.mockInput.pressKey("RETURN", { meta: true })
  await setup.mockInput.typeText("second")
  const frame = await setup.waitForFrame((f) => f.includes("second"))
  expect(locate(frame, "second").y).toBe(locate(frame, "**bold** first").y + 1)
  setup.mockInput.pressEnter()
  await setup.waitForFrame((f) => f.includes("Write a message"))
  const sent = lastIn(app, 10)!
  expect(sent.content).toEqual({ kind: "text", text: { text: "bold first\nsecond", entities: [{ offset: 0, length: 4, type: { kind: "bold" } }] } })
})

test("a message that fails to send says so", async () => {
  const app = await renderApp()
  setup = app.setup
  await setup.mockInput.typeText("/fail now")
  setup.mockInput.pressEnter()
  await setup.waitForFrame((f) => f.includes("failed to send"))
})

// --- Reply, edit, delete

test("in bubbles, the selection highlights a margin around the bubble, not the whole row", async () => {
  const app = await renderApp({ width: 110, height: 34, prefs: { messageLayout: "bubbles" } })
  setup = app.setup
  await app.store.actions.selectChat(11)
  await setup.waitForFrame((f) => inChat(f, "Very 1870s of you."))
  await click(setup, "Very 1870s of you.", MouseButtons.RIGHT, CHAT_X)
  await setup.waitForFrame((f) => f.includes("Copy text"))
  await esc(setup) // keep the selection: open the menu from the keyboard instead
  setup.mockInput.pressArrow("up", { ctrl: true })
  await Bun.sleep(50)
  await setup.flush()
  const frame = setup.captureCharFrame()
  const y = locate(frame, "Very 1870s of you.", CHAT_X).y
  const x = locate(frame, "Very 1870s of you.", CHAT_X).x
  /** Background of each cell on line `row`. */
  const cells = (row: number) => setup!.captureSpans().lines[row]!.spans.flatMap((s) => Array.from({ length: s.width }, () => s.bg.toInts().join(",")))
  const line = cells(y)
  const plain = cells(y + 2)[CHAT_X + 2] // the empty row under the last bubble
  // Away from the bubble the row keeps the plain background; the bubble (padding 2) sits in a 1-cell highlighted margin.
  expect(line[CHAT_X]).toBe(plain)
  expect(line[100]).toBe(plain)
  const bubble = line[x]
  expect(line[x - 3]).not.toBe(plain)
  expect(line[x - 3]).not.toBe(bubble)
  expect(line[x - 4]).toBe(plain)
})

test("right-click highlights a message only while its menu is open; a keyboard selection stays", async () => {
  const app = await renderApp()
  setup = app.setup
  await app.store.actions.selectChat(11)
  await setup.waitForFrame((f) => inChat(f, "Very 1870s of you."))
  await click(setup, "Very 1870s of you.", MouseButtons.RIGHT, CHAT_X)
  await setup.waitForFrame((f) => f.includes("Copy text"))
  await esc(setup)
  await setup.waitForFrame((f) => !f.includes("Copy text"))
  // Nothing is selected any more, so Alt+R has nothing to reply to.
  setup.mockInput.pressKey("r", { meta: true })
  await Bun.sleep(50)
  expect(setup.captureCharFrame()).not.toContain("Reply to")

  setup.mockInput.pressArrow("up", { ctrl: true })
  await Bun.sleep(50)
  setup.mockInput.pressKey("m", { meta: true })
  await setup.waitForFrame((f) => f.includes("Copy text"))
  await esc(setup)
  await setup.waitForFrame((f) => !f.includes("Copy text"))
  setup.mockInput.pressKey("r", { meta: true })
  await setup.waitForFrame((f) => f.includes("Reply to"))
})

test("right-click → Reply shows the reply bar; sending attaches it", async () => {
  const app = await renderApp()
  setup = app.setup
  await app.store.actions.selectChat(11)
  await setup.waitForFrame((f) => inChat(f, "Very 1870s of you."))
  await click(setup, "Very 1870s of you.", MouseButtons.RIGHT, CHAT_X)
  await setup.waitForFrame((f) => f.includes("Reply") && f.includes("Copy text"))
  await click(setup, "Reply")
  await setup.waitForFrame((f) => f.includes("Reply to Alice"))
  await setup.mockInput.typeText("Guilty.")
  setup.mockInput.pressEnter()
  await setup.waitForFrame((f) => !f.includes("Reply to Alice") && f.includes("Guilty."))
  expect(lastIn(app, 11)?.replyTo).toEqual({ chatId: 11, messageId: 3 })
  // The reply quotes the original above the text.
  const frame = setup.captureCharFrame()
  const quote = frame.split("\n").findLastIndex((l) => l.indexOf("Alice Morse", CHAT_X) >= 0 && l.includes("Very 1870s"))
  expect(quote).toBeGreaterThan(0)
  expect(locate(frame, "Guilty.", CHAT_X).y).toBe(quote + 1)
})

test("↑ in the empty box edits your last message; Esc cancels and restores what you had", async () => {
  const app = await renderApp()
  setup = app.setup
  setup.mockInput.pressArrow("up")
  await setup.waitForFrame((f) => f.includes("Edit message") && f.includes("Note to self: name it teletty."))
  await esc(setup)
  await setup.waitForFrame((f) => !f.includes("Edit message") && f.includes("Write a message"))

  setup.mockInput.pressArrow("up")
  await setup.waitForFrame((f) => f.includes("Edit message"))
  setup.mockInput.pressKey("u", { ctrl: true }) // clear the line
  await setup.mockInput.typeText("Name: __teletty__")
  setup.mockInput.pressEnter()
  await setup.waitForFrame((f) => f.includes("Name: teletty") && f.includes("edited"))
  expect(lastIn(app, 10)?.content).toEqual({ kind: "text", text: { text: "Name: teletty", entities: [{ offset: 6, length: 7, type: { kind: "italic" } }] } })
})

test("Ctrl+↑ selects messages; Alt+R replies, Delete asks before deleting", async () => {
  const app = await renderApp()
  setup = app.setup
  await setup.mockInput.typeText("throwaway")
  setup.mockInput.pressEnter()
  await setup.waitForFrame((f) => f.includes("throwaway") && f.includes("Write a message"))
  setup.mockInput.pressArrow("up", { ctrl: true })
  await setup.flush()
  expect(app.ui.hasOverlay()).toBe(false)
  setup.mockInput.pressKey("DELETE")
  await setup.waitForFrame((f) => f.includes("Delete message?") && f.includes("Delete for everyone"))
  setup.mockInput.pressEnter() // first choice
  await setup.waitForFrame((f) => !f.includes("throwaway") && !f.includes("Delete message?"))

  setup.mockInput.pressArrow("up", { ctrl: true })
  setup.mockInput.pressKey("r", { meta: true })
  await setup.waitForFrame((f) => f.includes("Reply to You"))
  await esc(setup)
  await setup.waitForFrame((f) => !f.includes("Reply to You"))
})

test("Esc cancels a reply before it goes back (narrow window)", async () => {
  const app = await renderApp({ width: 60 })
  setup = app.setup
  await click(setup, "Alice")
  await setup.waitForFrame((f) => f.includes("Write a message"))
  setup.mockInput.pressArrow("up", { ctrl: true })
  setup.mockInput.pressKey("r", { meta: true })
  await setup.waitForFrame((f) => f.includes("Reply to Alice"))
  await esc(setup)
  await setup.waitForFrame((f) => !f.includes("Reply to Alice") && f.includes("Write a message"))
  await esc(setup)
  await setup.waitForFrame((f) => !f.includes("Write a message"))
})

// --- Forward, copy

test("Forward picks a chat and sends it there, marked as forwarded", async () => {
  const app = await renderApp()
  setup = app.setup
  await app.store.actions.selectChat(11)
  await setup.waitForFrame((f) => inChat(f, "Very 1870s of you."))
  await click(setup, "Very 1870s of you.", MouseButtons.RIGHT, CHAT_X)
  await setup.waitForFrame((f) => f.includes("Forward"))
  await click(setup, "Forward")
  await setup.waitForFrame((f) => f.includes("Forward to…"))
  await setup.mockInput.typeText("dev")
  await setup.waitForFrame((f) => f.includes("TD  group"))
  setup.mockInput.pressEnter()
  await setup.waitForFrame((f) => f.includes("Forwarded to teletty dev"))
  expect(app.store.tg.chats[12]?.lastMessage).toMatchObject({ forwardedFrom: { kind: "user", userId: 2 } })
})

test("Alt+C copies the selected message (or explains why it can't)", async () => {
  const app = await renderApp()
  setup = app.setup
  setup.mockInput.pressArrow("up", { ctrl: true })
  setup.mockInput.pressKey("c", { meta: true })
  await setup.waitForFrame(() => app.ui.toasts().length > 0)
  expect(app.ui.toasts()[0]!.text).toBe("Copied")
  expect(app.copied).toEqual(["Note to self: name it teletty."])
})

test("the menu reveals spoilers from the keyboard", async () => {
  const app = await renderApp({ height: 40 })
  setup = app.setup
  await app.store.actions.selectChat(12)
  await setup.waitForFrame((f) => f.includes("Formatted text works"))
  setup.mockInput.pressArrow("up", { ctrl: true })
  setup.mockInput.pressArrow("up", { ctrl: true })
  setup.mockInput.pressKey("m", { meta: true })
  await setup.waitForFrame((f) => f.includes("Reveal spoilers"))
  for (let i = 0; i < 2; i++) setup.mockInput.pressArrow("down") // Reply → Copy text → Reveal spoilers
  setup.mockInput.pressEnter()
  await setup.waitForFrame((f) => f.includes("secret spoiler"))
})

// --- Drafts

test("unsent text becomes the chat's draft and comes back", async () => {
  const app = await renderApp()
  setup = app.setup
  await setup.mockInput.typeText("half a thought")
  await app.store.actions.selectChat(11)
  await setup.waitForFrame((f) => f.includes("Draft: half a thought"))
  expect(app.store.tg.chats[10]?.draft?.text.text).toBe("half a thought")
  await app.store.actions.selectChat(10)
  await setup.waitForFrame((f) => f.includes("half a thought") && !f.includes("Draft:"))
  setup.mockInput.pressEnter()
  await setup.waitForFrame(() => app.store.tg.chats[10]?.draft === undefined)
})

test("quitting keeps the draft", async () => {
  const app = await renderApp()
  setup = app.setup
  await setup.mockInput.typeText("for later")
  setup.mockInput.pressKey("q", { ctrl: true })
  await setup.waitForFrame(() => app.quit.called === 1)
  expect(app.store.tg.chats[10]?.draft?.text.text).toBe("for later")
})

// --- Search

/** The chat list column only. */
const list = (f: string) => f.split("\n").map((l) => l.slice(0, CHAT_X - 2)).join("\n")

test("the search box sits at the top of the list; typing filters it and finds public channels", async () => {
  const app = await renderApp()
  setup = app.setup
  const frame = setup.captureCharFrame()
  expect(frame).not.toMatch(/^\s*teletty\s*│/m) // no app title any more
  expect(list(frame)).toContain("Search")
  expect(list(frame)).toContain("Ctrl+K")
  setup.mockInput.pressKey("k", { ctrl: true })
  await setup.mockInput.typeText("@opentui")
  await setup.waitForFrame((f) => list(f).includes("OpenTUI") && !list(f).includes("Saved Messages"))
  setup.mockInput.pressEnter()
  await setup.waitForFrame((f) => f.includes("OpenTUI 0.9 is out.") && list(f).includes("Saved Messages"))
  expect(app.store.view.selectedChatId).toBe(20)
  // Public channels are read-only, so the message box is hidden; switching back to Saved Messages returns to it.
  expect(setup.captureCharFrame()).not.toContain("Write a message…")
  await click(setup, "Saved Messages")
  await setup.mockInput.typeText("hi")
  await setup.waitForFrame((f) => f.split("\n").some((l) => l.indexOf("┃ hi", CHAT_X - 2) >= 0))
})

test("clicking the search box focuses it; ↓ and Enter open a result; Esc clears", async () => {
  const app = await renderApp()
  setup = app.setup
  await click(setup, "Search")
  await setup.mockInput.typeText("e") // Saved Messages, Alice, teletty dev
  await setup.waitForFrame((f) => list(f).includes("teletty dev") && !list(f).includes("All chats"))
  setup.mockInput.pressArrow("down")
  setup.mockInput.pressEnter()
  await setup.waitForFrame((f) => f.includes("Very 1870s") && list(f).includes("All chats"))
  expect(app.store.view.selectedChatId).toBe(11)

  await click(setup, "Search")
  await setup.mockInput.typeText("zzz")
  await setup.waitForFrame((f) => list(f).includes("zzz") && !list(f).includes("All chats"))
  await esc(setup)
  await setup.waitForFrame((f) => !list(f).includes("zzz") && list(f).includes("All chats"))
})

test("clicking into the chat gives the keyboard back to the message box", async () => {
  const app = await renderApp()
  setup = app.setup
  setup.mockInput.pressKey("k", { ctrl: true })
  await setup.mockInput.typeText("ali")
  await setup.waitForFrame((f) => list(f).includes("ali"))
  await click(setup, "Write a message")
  await setup.mockInput.typeText("typed")
  await setup.waitForFrame((f) => f.split("\n").some((l) => l.indexOf("┃ typed", CHAT_X - 2) >= 0))
  expect(list(setup.captureCharFrame())).toContain("ali") // the search stays until cleared
})

test("with the chat list hidden, Ctrl+K opens the search dialog instead", async () => {
  const app = await renderApp({ prefs: { sidebarVisible: false } })
  setup = app.setup
  setup.mockInput.pressKey("k", { ctrl: true })
  await setup.waitForFrame((f) => f.includes("Chats, people, @usernames"))
  setup.mockInput.pressArrow("down")
  setup.mockInput.pressEnter()
  await setup.waitForFrame((f) => f.includes("Very 1870s"))
  expect(app.store.view.selectedChatId).toBe(11)
})

// --- Grouping and avatars

test("a sender's consecutive messages form one block, with their picture in groups", async () => {
  const app = await renderApp({ height: 40 })
  setup = app.setup
  await app.store.actions.selectChat(12)
  const frame = await setup.waitForFrame((f) => f.includes("#119 On it."))
  const lines = frame.split("\n")
  const y119 = locate(frame, "#119").y
  // #119 and #120 are both Alice's, a few minutes apart: no header or gap between them.
  expect(locate(frame, "#120").y).toBe(y119 + 1)
  expect(lines[y119 - 1]).toContain("Alice Morse")
  expect(lines[y119]).toContain("AM") // her initials beside the block
  expect(lines[y119 + 1]).not.toContain("AM")
})
// --- Clicks inside message text

test("clicking inline code or a code block copies it", async () => {
  const app = await renderApp({ height: 40 })
  setup = app.setup
  await app.store.actions.selectChat(12)
  await setup.waitForFrame((f) => inChat(f, "inline code") && inChat(f, "bun test"))
  await click(setup, "inline code", MouseButtons.LEFT, CHAT_X)
  await setup.waitForFrame(() => app.copied.length === 1)
  expect(app.copied).toEqual(["inline code"])
  expect(app.ui.toasts().at(-1)?.text).toBe("Code copied")
  await click(setup, "bun test", MouseButtons.LEFT, CHAT_X)
  await setup.waitForFrame(() => app.copied.length === 2)
  expect(app.copied[1]).toBe("bun check\nbun test")
  // Plain text around them does nothing.
  await click(setup, "Formatted text", MouseButtons.LEFT, CHAT_X)
  await setup.flush()
  expect(app.copied.length).toBe(2)
  // Dragging across code selects text instead: the selection is what gets copied.
  await Bun.sleep(400) // not a double-click
  const at = locate(setup.captureCharFrame(), "struck, inline", CHAT_X)
  await setup.mockMouse.drag(at.x, at.y, at.x + 12, at.y)
  await setup.waitForFrame(() => app.copied.length === 3)
  expect(app.copied[2]).toStartWith("struck, inl")
  expect(app.opened).toEqual([])
})

test("clicking a link opens the browser; a link whose text hides the address asks first", async () => {
  const app = await renderApp({ height: 40 })
  setup = app.setup
  await app.store.actions.selectChat(12)
  await setup.waitForFrame((f) => inChat(f, "a link"))
  await click(setup, "a link", MouseButtons.LEFT, CHAT_X)
  await setup.waitForFrame((f) => f.includes("Open this link?") && f.includes("https://github.com/anomalyco/opentui"))
  expect(app.opened).toEqual([])
  setup.mockInput.pressEnter() // Open
  await setup.waitForFrame((f) => !f.includes("Open this link?"))
  expect(app.opened).toEqual(["https://github.com/anomalyco/opentui"])

  await setup.mockInput.typeText("see example.com")
  setup.mockInput.pressEnter()
  await setup.waitForFrame((f) => inChat(f, "see example.com") && f.includes("Write a message"))
  await click(setup, "example.com", MouseButtons.LEFT, CHAT_X)
  await setup.waitForFrame(() => app.opened.length === 2)
  expect(app.opened[1]).toBe("https://example.com")
})
