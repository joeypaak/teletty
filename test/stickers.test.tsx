import { afterEach, expect, test } from "bun:test"
import { MouseButtons } from "@opentui/core/testing"
import { gridColumns, gridMove } from "../src/ui/sticker-picker"
import { locate, renderApp, type Setup } from "./helpers"

let setup: Setup | undefined
afterEach(async () => {
  await setup?.dispose()
  setup = undefined
})
const settle = async (s: Setup) => {
  for (let i = 0; i < 4; i++) {
    await Bun.sleep(20)
    await s.flush()
  }
}
const until = async (s: Setup, ok: (frame: string) => boolean, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    await s.flush()
    if (ok(s.captureCharFrame())) return
    await Bun.sleep(15)
  }
  throw new Error(`timed out; last frame:\n${s.captureCharFrame()}`)
}

async function photoClub() {
  const app = await renderApp({ height: 50, width: 110 })
  setup = app.setup
  await app.store.actions.selectChat(15)
  await setup.waitForFrame((f) => f.includes("Guess the colors."))
  await settle(setup)
  return app
}
const openPicker = async (s: Setup) => {
  s.mockInput.pressKey("t", { meta: true })
  await until(s, (f) => f.includes("Search stickers by emoji or word") && f.includes("RECENT"))
}
const stickers = (app: Awaited<ReturnType<typeof photoClub>>) => (app.store.tg.messages[15] ?? []).filter((m) => m.content.kind === "sticker")

test("grid keys wrap along the row and within a column", () => {
  expect(gridColumns(65)).toBe(6)
  expect(gridColumns(5)).toBe(1)
  expect(gridMove(0, 9, 4, -1, false)).toBe(8)
  expect(gridMove(3, 9, 4, 1, false)).toBe(4)
  expect(gridMove(1, 9, 4, 1, true)).toBe(5)
  expect(gridMove(5, 9, 4, 1, true)).toBe(1) // column 1 has rows 0 and 1
  expect(gridMove(0, 9, 4, -1, true)).toBe(8) // column 0 has three rows
  expect(gridMove(0, 0, 4, 1, true)).toBe(0)
})

test("Alt+T opens the panel on recent stickers; Enter sends the highlighted one and closes it", async () => {
  const app = await photoClub()
  const before = stickers(app).length
  await openPicker(setup!)
  expect(setup!.captureCharFrame()).toContain("❤️  Shapes") // the highlighted sticker and its set
  setup!.mockInput.pressEnter()
  await until(setup!, (f) => !f.includes("Search stickers"))
  const sent = stickers(app)
  expect(sent.length).toBe(before + 1)
  const last = sent.at(-1)!
  expect(last.outgoing).toBe(true)
  expect(last.content).toMatchObject({ kind: "sticker", emoji: "❤️", sticker: { file: { id: 912 }, setId: "1001" } })
})

test("the Sticker button and /sticker open the panel; Esc closes it", async () => {
  await photoClub()
  const at = locate(setup!.captureCharFrame(), "☺ Sticker")
  await setup!.mockMouse.click(at.x + 2, at.y, MouseButtons.LEFT)
  await until(setup!, (f) => f.includes("Search stickers"))
  setup!.mockInput.pressEscape()
  await until(setup!, (f) => !f.includes("Search stickers"))
  await setup!.mockInput.typeText("/stick")
  await until(setup!, (f) => f.includes("/sticker"))
  setup!.mockInput.pressEnter()
  await until(setup!, (f) => f.includes("Search stickers"))
})

test("Tab moves to the next set, which loads; clicking a sticker sends it as a reply", async () => {
  const app = await photoClub()
  setup!.mockInput.pressArrow("up", { ctrl: true })
  await settle(setup!)
  setup!.mockInput.pressKey("r", { meta: true }) // reply to the selected message
  await settle(setup!)
  await openPicker(setup!)
  setup!.mockInput.pressTab()
  await until(setup!, (f) => f.includes("SHAPES · 6 STICKERS"))
  for (let i = 0; i < 2; i++) setup!.mockInput.pressArrow("right")
  await settle(setup!)
  expect(setup!.captureCharFrame()).toContain("🌈  Shapes")
  setup!.mockInput.pressEnter()
  await until(setup!, (f) => !f.includes("Search stickers"))
  const last = stickers(app).at(-1)!
  expect(last.content).toMatchObject({ emoji: "🌈" })
  expect(last.replyTo?.messageId).toBe(309) // the last message, selected with Ctrl+↑
  expect(app.store.tg.messages[15]).toBeDefined()
})

test("searching by word or emoji shows matching stickers from every set", async () => {
  await photoClub()
  await openPicker(setup!)
  await setup!.mockInput.typeText("r")
  // Installed sets first: rainbow and ring (Shapes), then robot (Automata, not installed).
  await until(setup!, (f) => f.includes("STICKERS FOR “R”") && f.includes("🌈  Shapes"))
  for (let i = 0; i < 2; i++) setup!.mockInput.pressArrow("right")
  await until(setup!, (f) => /🤖\s+Enter send/.test(f))
  setup!.mockInput.pressBackspace()
  await until(setup!, (f) => f.includes("RECENT"))
})

test("the sticker menu adds favorites (a new tab) and Esc closes just the menu", async () => {
  await photoClub()
  await openPicker(setup!)
  setup!.mockInput.pressKey("m", { meta: true })
  await until(setup!, (f) => f.includes("Add to favorites") && f.includes("View sticker set"))
  setup!.mockInput.pressEscape()
  await until(setup!, (f) => !f.includes("Add to favorites"))
  expect(setup!.captureCharFrame()).toContain("Search stickers")
  setup!.mockInput.pressKey("m", { meta: true })
  await until(setup!, (f) => f.includes("Add to favorites"))
  setup!.mockInput.pressArrow("down")
  setup!.mockInput.pressEnter()
  await settle(setup!)
  setup!.mockInput.pressTab({ shift: true }) // Recent → Favorites (now first)
  await until(setup!, (f) => f.includes("FAVORITES"))
  setup!.mockInput.pressKey("m", { meta: true })
  await until(setup!, (f) => f.includes("Remove from favorites"))
})

test("a received sticker's set can be viewed and added from the message menu", async () => {
  const app = await photoClub()
  const bob = stickers(app).find((m) => m.content.kind === "sticker" && m.content.emoji === "🧩")!
  expect(bob).toBeDefined()
  const panel = await app.demo.stickerPanel()
  expect(panel.sets.map((s) => s.title)).toEqual(["Shapes"])
  // Select Bob's sticker, the oldest message: spoiler, heart, voice, file, video, GIF, album, photo, sticker.
  for (let i = 0; i < 9; i++) setup!.mockInput.pressArrow("up", { ctrl: true })
  await settle(setup!)
  setup!.mockInput.pressKey("m", { meta: true })
  await until(setup!, (f) => f.includes("View sticker set"))
  expect(setup!.captureCharFrame()).toContain("Add to favorites")
  const at = locate(setup!.captureCharFrame(), "View sticker set")
  await setup!.mockMouse.click(at.x, at.y, MouseButtons.LEFT)
  await until(setup!, (f) => f.includes("Automata · 3 stickers") && f.includes("Add 3 stickers (A)"))
  setup!.mockInput.pressKey("a")
  await until(setup!, (f) => f.includes("Remove from my stickers (A)"))
  expect((await app.demo.stickerPanel()).sets.map((s) => s.title)).toEqual(["Shapes", "Automata"])
  // Sending from the set closes it.
  setup!.mockInput.pressEnter()
  await until(setup!, (f) => !f.includes("Automata · 3 stickers"))
  expect(stickers(app).at(-1)!.content).toMatchObject({ emoji: "🤖" })
})

test("a scrollbar appears under the set tabs only when they overflow, and follows Tab", async () => {
  const app = await renderApp({ height: 40, width: 90 })
  setup = app.setup
  const scrollbar = (f: string) => {
    const lines = f.split("\n")
    const heading = lines.findIndex((l) => /RECENT|SET \d+ · /.test(l))
    return lines[heading - 2]!.match(/█{6,}/)
  }
  await app.store.actions.selectChat(15)
  await setup.waitForFrame((f) => f.includes("Guess the colors."))
  await openPicker(setup)
  expect(scrollbar(setup.captureCharFrame())).toBeNull() // one set fits
  setup.mockInput.pressEscape()
  await until(setup, (f) => !f.includes("Search stickers"))

  const panel = app.demo.stickerPanel.bind(app.demo)
  const set = app.demo.stickerSet.bind(app.demo)
  app.demo.stickerPanel = async () => {
    const p = await panel()
    p.sets = Array.from({ length: 12 }, (_, i) => ({ ...p.sets[0]!, id: `s${i}`, title: `Set ${i}` }))
    return p
  }
  app.demo.stickerSet = async (id) => ({ ...(await set("1001")), id, title: `Set ${id.slice(1)}` })
  await openPicker(setup)
  const start = scrollbar(setup.captureCharFrame())
  expect(start?.index).toBeDefined()
  setup.mockInput.pressTab({ shift: true }) // Recent → the last set, off to the right
  await until(setup, (f) => f.includes("SET 11 · 6 STICKERS"))
  expect(scrollbar(setup.captureCharFrame())!.index!).toBeGreaterThan(start!.index!)
})
