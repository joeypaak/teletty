import { afterEach, expect, test } from "bun:test"
import { locate, renderApp, type Setup } from "./helpers"

let setup: Setup | undefined
afterEach(async () => {
  await setup?.dispose()
  setup = undefined
})

test("renders chats in Telegram order and opens the first one", async () => {
  const app = await renderApp()
  setup = app.setup
  const frame = setup.captureCharFrame()
  expect(frame.indexOf("Saved Messages")).toBeLessThan(frame.indexOf("Alice"))
  expect(frame).toContain("teletty dev")
  expect(frame).not.toContain("Old Channel") // archived
  expect(frame).toContain("●")
  expect(frame).toContain("Settings")
  expect(app.store.view.selectedChatId).toBe(10)
})

test("Alt+Down moves to the next chat", async () => {
  const app = await renderApp()
  setup = app.setup
  setup.mockInput.pressKey("ARROW_DOWN", { meta: true })
  await setup.waitForFrame((f) => f.includes("Very 1870s of you."))
  expect(app.store.view.selectedChatId).toBe(11)
})

test("clicking a chat opens it", async () => {
  const app = await renderApp()
  setup = app.setup
  const at = locate(setup.captureCharFrame(), "teletty dev")
  await setup.mockMouse.click(at.x, at.y)
  await setup.waitForFrame((f) => f.includes("TDLib baseline is in."))
  expect(app.store.view.selectedChatId).toBe(12)
})

test("typing and Enter sends a message", async () => {
  const app = await renderApp()
  setup = app.setup
  await setup.mockInput.typeText("hello from tests")
  setup.mockInput.pressEnter()
  await setup.waitForFrame((f) => f.includes("hello from tests") && f.includes("Write a message"))
  expect(app.store.tg.messages[10]?.at(-1)?.outgoing).toBe(true)
})

test("F1 opens the shortcuts dialog; Esc closes it", async () => {
  const app = await renderApp()
  setup = app.setup
  setup.mockInput.pressKey("F1")
  await setup.waitForFrame((f) => f.includes("Keyboard shortcuts") && f.includes("Ctrl+Q"))
  // Taller than the screen here: ↓ scrolls to the rest.
  for (let i = 0; i < 40 && !setup.captureCharFrame().includes("Alt+↓"); i++) {
    setup.mockInput.pressArrow("down")
    await setup.flush()
  }
  expect(setup.captureCharFrame()).toContain("Alt+↓")
  setup.mockInput.pressEscape()
  await Bun.sleep(100) // a lone Esc is held briefly to tell it apart from escape sequences
  await setup.waitForFrame((f) => !f.includes("Keyboard shortcuts"))
  expect(app.ui.hasOverlay()).toBe(false)
})

test("clicking outside a dialog closes it", async () => {
  const app = await renderApp()
  setup = app.setup
  setup.mockInput.pressKey("F1")
  await setup.waitForFrame((f) => f.includes("Keyboard shortcuts"))
  await setup.mockMouse.click(0, 0)
  await setup.waitForFrame((f) => !f.includes("Keyboard shortcuts"))
})

test("chat navigation is disabled while a dialog is open", async () => {
  const app = await renderApp()
  setup = app.setup
  setup.mockInput.pressKey("F1")
  await setup.waitForFrame((f) => f.includes("Keyboard shortcuts"))
  setup.mockInput.pressKey("ARROW_DOWN", { meta: true })
  await setup.flush()
  expect(app.store.view.selectedChatId).toBe(10)
})

test("startup warnings show as toasts and can be dismissed by clicking", async () => {
  const app = await renderApp({ warnings: ["config: layout.foo is not a known setting"] })
  setup = app.setup
  await setup.waitForFrame((f) => f.includes("layout.foo"))
  const at = locate(setup.captureCharFrame(), "layout.foo")
  await setup.mockMouse.click(at.x, at.y)
  await setup.waitForFrame((f) => !f.includes("layout.foo"))
})

test("user key overrides apply", async () => {
  const { defaultConfig } = await import("../src/config/config")
  const config = defaultConfig()
  config.keys["chat.next"] = ["ctrl+n"]
  const app = await renderApp({ config })
  setup = app.setup
  setup.mockInput.pressKey("n", { ctrl: true })
  await setup.waitForFrame((f) => f.includes("Very 1870s of you."))
})

test("Ctrl+Q quits", async () => {
  const app = await renderApp()
  setup = app.setup
  setup.mockInput.pressKey("q", { ctrl: true })
  await setup.flush()
  expect(app.quit.called).toBe(1)
})
test("wide windows show the shortcuts in two columns, all at once", async () => {
  const app = await renderApp({ width: 140, height: 40 })
  setup = app.setup
  setup.mockInput.pressKey("F1")
  const frame = await setup.waitForFrame((f) => f.includes("Keyboard shortcuts"))
  for (const key of ["Ctrl+Q", "Alt+↓", "Ctrl+K", "Alt+R"]) expect(frame).toContain(key)
})
