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
const click = async (s: Setup, text: string, button: 0 | 2 = MouseButtons.LEFT, fromX = CHAT_X) => {
  const at = locate(s.captureCharFrame(), text, fromX)
  await s.mockMouse.click(at.x, at.y, button)
}
const settle = async (s: Setup) => {
  for (let i = 0; i < 4; i++) {
    await Bun.sleep(20)
    await s.flush()
  }
}
const esc = async (s: Setup) => {
  s.mockInput.pressEscape()
  await Bun.sleep(100) // a lone Esc is held briefly to tell it apart from escape sequences
}

async function alice(opts: Parameters<typeof renderApp>[0] = {}) {
  const app = await renderApp(opts)
  setup = app.setup
  await app.store.actions.selectChat(11)
  await setup.waitForFrame((f) => inChat(f, "Very 1870s of you."))
  await settle(setup)
  return app
}

for (const layout of ["list", "bubbles"] as const) {
  test(`${layout}: Select from the menu, click to add and remove, Esc leaves selection mode`, async () => {
    await alice({ prefs: { messageLayout: layout } })
    await click(setup!, "Very 1870s of you.", MouseButtons.RIGHT)
    await setup!.waitForFrame((f) => inChat(f, "Select"))
    await click(setup!, "Select")
    await setup!.waitForFrame((f) => f.includes("1 selected") && f.includes("Forward") && f.includes("Delete"))
    expect(setup!.captureCharFrame()).not.toContain("Write a message")
    expect(setup!.captureCharFrame()).toContain("◉")
    // Clicks pick and unpick instead of doing anything else.
    await click(setup!, "terminal")
    await setup!.waitForFrame((f) => f.includes("2 selected"))
    await click(setup!, "Very 1870s of you.")
    await setup!.waitForFrame((f) => f.includes("1 selected"))
    await esc(setup!)
    await setup!.waitForFrame((f) => !f.includes("selected") && f.includes("Write a message") && !f.includes("◉"))
  })
}

test("Ctrl+Shift+↑ extends the selection; Alt+C copies the texts, oldest first", async () => {
  const app = await alice()
  setup!.mockInput.pressArrow("up", { ctrl: true, shift: true })
  await setup!.waitForFrame((f) => f.includes("1 selected"))
  setup!.mockInput.pressArrow("up", { ctrl: true, shift: true })
  await setup!.waitForFrame((f) => f.includes("2 selected"))
  setup!.mockInput.pressKey("c", { meta: true })
  await setup!.waitForFrame((f) => f.includes("Copied 2 messages") && f.includes("Write a message"))
  expect(app.copied.at(-1)).toBe("Is it true you're reading Telegram in a terminal now?\n\nVery 1870s of you.")
})

test("Alt+X does nothing when no message is selected", async () => {
  await alice()
  setup!.mockInput.pressKey("x", { meta: true })
  await settle(setup!)
  expect(setup!.captureCharFrame()).not.toContain("selected")
  expect(setup!.captureCharFrame()).toContain("Write a message")
})

test("shortcuts work while a message's menu is open, on that message", async () => {
  const app = await alice()
  // Alt+X picks the right-clicked message and closes the menu.
  await click(setup!, "Very 1870s of you.", MouseButtons.RIGHT)
  await setup!.waitForFrame((f) => inChat(f, "Copy text"))
  setup!.mockInput.pressKey("x", { meta: true })
  await setup!.waitForFrame((f) => f.includes("1 selected") && !inChat(f, "Copy text"))
  await esc(setup!)
  await setup!.waitForFrame((f) => f.includes("Write a message"))
  // Alt+C copies it, even though nothing was selected before the right-click.
  await click(setup!, "terminal", MouseButtons.RIGHT)
  await setup!.waitForFrame((f) => inChat(f, "Copy text"))
  setup!.mockInput.pressKey("c", { meta: true })
  await setup!.waitForFrame((f) => f.includes("Copied") && !inChat(f, "Copy text"))
  expect(app.copied.at(-1)).toBe("Is it true you're reading Telegram in a terminal now?")
  // Alt+R replies to it; the right-click highlight is gone.
  await click(setup!, "Very 1870s of you.", MouseButtons.RIGHT)
  await setup!.waitForFrame((f) => inChat(f, "Copy text"))
  setup!.mockInput.pressKey("r", { meta: true })
  await setup!.waitForFrame((f) => f.includes("Reply to Alice") && !inChat(f, "Copy text"))
  expect(app.ui.hasOverlay()).toBe(false)
  // Del asks about deleting it.
  await click(setup!, "Very 1870s of you.", MouseButtons.RIGHT)
  await setup!.waitForFrame((f) => inChat(f, "Copy text"))
  setup!.mockInput.pressKey("DELETE")
  await setup!.waitForFrame((f) => f.includes("Delete message?"))
})

test("Alt+X picks the keyboard-selected message", async () => {
  await alice()
  setup!.mockInput.pressArrow("up", { ctrl: true })
  await settle(setup!)
  setup!.mockInput.pressKey("x", { meta: true })
  await setup!.waitForFrame((f) => f.includes("1 selected"))
  setup!.mockInput.pressKey("x", { meta: true })
  await setup!.waitForFrame((f) => !f.includes("selected") && f.includes("Write a message"))
})

test("Forward sends every picked message to the chosen chat", async () => {
  const app = await alice()
  setup!.mockInput.pressArrow("up", { ctrl: true, shift: true })
  setup!.mockInput.pressArrow("up", { ctrl: true, shift: true })
  await setup!.waitForFrame((f) => f.includes("2 selected"))
  await click(setup!, "Forward")
  await setup!.waitForFrame((f) => f.includes("Forward to…"))
  await setup!.mockInput.typeText("dev")
  await setup!.waitForFrame((f) => f.includes("TD  group"))
  setup!.mockInput.pressEnter()
  await setup!.waitForFrame((f) => f.includes("Forwarded 2 messages to teletty dev") && !f.includes("2 selected"))
  const dev = await app.demo.getHistory(12, 0, 2)
  expect(dev.every((m) => m.forwardedFrom?.kind === "user")).toBe(true)
  expect(dev.map((m) => m.content.kind === "text" && m.content.text.text)).toEqual(["Is it true you're reading Telegram in a terminal now?", "Very 1870s of you."])
})

test("Delete removes every picked message after asking how", async () => {
  const app = await alice()
  setup!.mockInput.pressArrow("up", { ctrl: true, shift: true })
  setup!.mockInput.pressArrow("up", { ctrl: true, shift: true })
  await setup!.waitForFrame((f) => f.includes("2 selected"))
  setup!.mockInput.pressKey("DELETE")
  await setup!.waitForFrame((f) => f.includes("Delete 2 messages?"))
  // Alice's messages in a private chat: only "for me".
  expect(setup!.captureCharFrame()).not.toContain("Delete for everyone")
  await click(setup!, "Delete for me", MouseButtons.LEFT, 0)
  await setup!.waitForFrame((f) => !inChat(f, "Very 1870s of you.") && f.includes("Write a message"))
  expect(app.store.tg.messages[11]?.map((m) => m.id)).not.toContain(3)
})

test("an album is picked as a whole, and clicking its photos picks instead of opening", async () => {
  const app = await renderApp({ height: 60, width: 110 })
  setup = app.setup
  await app.store.actions.selectChat(15)
  await setup.waitForFrame((f) => inChat(f, "Guess the colors."))
  await settle(setup)
  // Pick the spoiler photo, then click the album's caption.
  await click(setup, "Guess the colors.", MouseButtons.RIGHT)
  await setup.waitForFrame((f) => inChat(f, "Select"))
  await click(setup, "Select")
  await setup.waitForFrame((f) => f.includes("1 selected"))
  for (let i = 0; i < 60; i++) setup.mockMouse.scroll(60, 20, "up")
  await setup.waitForFrame((f) => inChat(f, "Three wallpaper ideas"))
  await settle(setup)
  await click(setup, "Three wallpaper ideas")
  await setup.waitForFrame((f) => f.includes("4 selected"))
  // The photo above the caption: picking it again unpicks the whole album, and no viewer opens.
  const at = locate(setup.captureCharFrame(), "Three wallpaper ideas", CHAT_X)
  await setup.mockMouse.click(at.x + 2, at.y - 3, MouseButtons.LEFT)
  await setup.waitForFrame((f) => f.includes("1 selected"))
  await settle(setup)
  expect(setup.captureCharFrame()).not.toContain("Show in chat")
})