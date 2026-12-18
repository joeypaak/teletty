import { afterEach, expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { App } from "../src/app"
import { createAppStore } from "../src/state/store"
import { DemoSource } from "../src/telegram"

let setup: Awaited<ReturnType<typeof testRender>> | undefined
afterEach(async () => {
  await setup?.dispose()
  setup = undefined
})

async function renderApp() {
  const store = createAppStore(new DemoSource())
  setup = await testRender(() => <App store={store} onQuit={() => {}} />, { width: 100, height: 30 })
  await setup.waitForFrame((f) => f.includes("Note to self"))
  return { store, setup }
}

test("renders chat list and first chat's messages", async () => {
  const { setup } = await renderApp()
  const frame = setup.captureCharFrame()
  expect(frame).toContain("Saved Messages")
  expect(frame).toContain("Alice")
  expect(frame).toContain("teletty · demo")
})

test("j selects next chat and clears its unread count", async () => {
  const { store, setup } = await renderApp()
  setup.mockInput.pressKey("j")
  await setup.waitForFrame((f) => f.includes("Very 1870s of you."))
  expect(store.state.selectedChatId).toBe(2)
  expect(store.state.chats.find((c) => c.id === 2)?.unreadCount).toBe(0)
})

test("composer sends a message", async () => {
  const { store, setup } = await renderApp()
  setup.mockInput.pressKey("i")
  await setup.flush()
  await setup.mockInput.typeText("hello from tests")
  setup.mockInput.pressEnter()
  await setup.waitForFrame((f) => f.includes("hello from tests"))
  expect(store.state.messages[1]?.at(-1)?.outgoing).toBe(true)
})