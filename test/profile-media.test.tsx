import { afterEach, expect, test } from "bun:test"
import type { Message } from "../src/telegram/types"
import { locate, renderApp, type Setup } from "./helpers"

let setup: Setup | undefined
afterEach(() => {
  setup?.renderer.destroy()
  setup = undefined
})

/** Photo club with a newest photo and enough newer text that its older photos aren't in the first loaded page. */
function longPhotoClub(history: Map<number, Message[]>) {
  const list = history.get(15)!
  const last = list[list.length - 1]!
  const photo = list.find((m) => m.id === 300)!
  for (let i = 0; i < 60; i++) {
    list.push({ ...last, id: 310 + i, date: last.date + i + 1, content: { kind: "text", text: { text: `Chatter ${i}`, entities: [] } } })
  }
  list.push({ ...photo, id: 400, date: last.date + 100, content: { ...(photo.content as Extract<Message["content"], { kind: "media" }>), caption: { text: "Latest photo.", entities: [] } } })
}

test("a Media tile in chat info opens that photo even when it isn't in the loaded history", async () => {
  const app = await renderApp({ width: 110, height: 38 })
  setup = app.setup
  longPhotoClub((app.demo as unknown as { history: Map<number, Message[]> }).history)

  await app.store.actions.selectChat(15)
  await setup.waitForFrame((f) => f.includes("Latest photo."))
  expect(app.store.tg.messages[15]?.some((m) => m.id === 309)).toBe(false)

  setup.mockInput.pressKey("i", { meta: true, shift: true })
  const info = await setup.waitForFrame((f) => f.includes("3 members"))
  const mediaTab = locate(info, "Media")
  await setup.mockMouse.click(mediaTab.x + 1, mediaTab.y)
  const gallery = await setup.waitForFrame((f) => f.includes("•••"))

  // The spoiler photo (309, "Guess the colors.") is second newest.
  const tile = locate(gallery, "•••")
  await setup.mockMouse.click(tile.x + 1, tile.y) // reveal
  await setup.flush()
  await setup.mockMouse.click(tile.x + 1, tile.y) // open
  const viewer = await setup.waitForFrame((f) => f.includes("Show in chat"))
  expect(viewer).toContain("Guess the colors.")
  expect(viewer).not.toContain("Latest photo.")
  // Shared media: 300–305 (6 photos/videos/GIFs), 309 and 400; oldest first, so 309 is 7 of 8.
  expect(viewer).toContain("7 of 8")

  // ← walks the chat's shared media, not just the loaded page.
  setup.mockInput.pressArrow("left")
  const prev = await setup.waitForFrame((f) => f.includes("6 of 8"))
  expect(prev).toContain("Zooming in.")

  // Show in chat loads history back to it and closes the viewer and info.
  setup.mockInput.pressEnter()
  const chat = await setup.waitForFrame((f) => !f.includes("Show in chat") && !f.includes("3 members") && f.includes("Zooming in."))
  expect(chat).toContain("Photo club")
  expect(app.store.tg.messages[15]?.some((m) => m.id === 305)).toBe(true)
})
