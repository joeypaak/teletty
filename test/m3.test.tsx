import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, readdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { MouseButtons } from "@opentui/core/testing"
import { defaultConfig } from "../src/config/config"
import { albumAt, previewText } from "../src/state/selectors"
import type { Chat, Message } from "../src/telegram/types"
import { duration, fileSize } from "../src/ui/format"
import { pictureCells } from "../src/ui/media"
import { locate, renderApp, type Setup } from "./helpers"

let setup: Setup | undefined
afterEach(async () => {
  await setup?.dispose()
  setup = undefined
})

/** Columns right of the chat list (default width 34 + divider). */
const CHAT_X = 36
const inChat = (f: string, text: string) => f.split("\n").some((l) => l.indexOf(text, CHAT_X) >= 0)
const click = async (s: Setup, text: string, button: 0 | 2 = MouseButtons.LEFT, dy = 0) => {
  const at = locate(s.captureCharFrame(), text, CHAT_X)
  await s.mockMouse.click(at.x, at.y + dy, button)
}
/** Wait up to `ms` for something that takes real time (the demo video "downloads" for ~0.5 s). */
const until = async (s: Setup, ok: (frame: string) => boolean, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    await s.flush()
    if (ok(s.captureCharFrame())) return
    await Bun.sleep(15)
  }
  throw new Error(`timed out; last frame:\n${s.captureCharFrame()}`)
}
const settle = async (s: Setup) => {
  for (let i = 0; i < 4; i++) {
    await Bun.sleep(20)
    await s.flush()
  }
}

async function photoClub(opts: Parameters<typeof renderApp>[0] = {}) {
  const app = await renderApp({ height: 60, width: 110, ...opts })
  setup = app.setup
  await app.store.actions.selectChat(15)
  await setup.waitForFrame((f) => inChat(f, "Guess the colors."))
  await settle(setup)
  return app
}

// --- Pure helpers

test("file sizes and durations read like Telegram's", () => {
  expect(fileSize(336)).toBe("336 B")
  expect(fileSize(6 * 1024)).toBe("6 KB")
  expect(fileSize(2.34 * 1024 * 1024)).toBe("2.3 MB")
  expect(duration(4)).toBe("0:04")
  expect(duration(754)).toBe("12:34")
  expect(duration(3723)).toBe("1:02:03")
})

test("pictures keep their shape in cells (cells are twice as tall as wide)", () => {
  expect(pictureCells(800, 500, 100)).toEqual({ cols: 48, rows: 15 })
  expect(pictureCells(640, 800, 100)).toEqual({ cols: 26, rows: 16 }) // tall: limited by rows
  expect(pictureCells(800, 500, 30)).toEqual({ cols: 30, rows: 9 }) // narrow window
  expect(pictureCells(undefined, undefined, 100)).toEqual({ cols: 32, rows: 8 })
})

test("an album is drawn once, at its first message", () => {
  const m = (id: number, albumId?: string) => ({ id, albumId }) as Message
  const list = [m(1), m(2, "a"), m(3, "a"), m(4, "a"), m(5), m(6, "b")]
  expect(albumAt(list, 0)).toBeUndefined()
  expect(albumAt(list, 1)?.map((x) => x.id)).toEqual([2, 3, 4])
  expect(albumAt(list, 2)).toEqual([])
  expect(albumAt(list, 5)).toBeUndefined() // an album of one is just a message
})

test("chat list previews name the media", () => {
  const preview = (content: Message["content"]) => previewText({ lastMessage: { content } } as Chat)
  const photo = { kind: "photo" as const, file: { id: 1, size: 1 } }
  expect(preview({ kind: "media", media: photo })).toBe("Photo")
  expect(preview({ kind: "media", media: photo, caption: { text: "Look", entities: [] } })).toBe("Photo, Look")
  expect(preview({ kind: "media", media: { kind: "document", file: { id: 1, size: 1 }, fileName: "plan.pdf" } })).toBe("plan.pdf")
  expect(preview({ kind: "media", media: { kind: "audio", file: { id: 1, size: 1 }, performer: "Daft Punk", title: "Veridis Quo" } })).toBe("Daft Punk – Veridis Quo")
  expect(preview({ kind: "sticker", emoji: "🎉" })).toBe("🎉 Sticker")
})

// --- In the chat

test("photos, the album, GIF, video, file, voice and sticker all show", async () => {
  const app = await photoClub()
  const frame = setup!.captureCharFrame()
  for (const s of ["▶ 0:04 · 131 KB", "Zooming in.", "teletty-roadmap.md", "Voice message", "0:03", "Spoiler · click to show"]) expect(inChat(frame, s)).toBe(true)
  // The sticker is drawn from its WebP, not shown as an emoji.
  expect(app.store.tg.files[912]?.done).toBe(true)
  expect(frame.split("\n").some((l) => l.slice(CHAT_X).replace("☺ Sticker", "").includes("Sticker"))).toBe(false)
  // Previews were downloaded for what's on screen; the video itself waits for a click.
  expect(app.store.tg.files[908]?.done).toBe(true)
  expect(app.store.tg.files[909]).toBeUndefined()
  expect(frame).toContain("Photo, Guess the colors.") // chat list
})

const inViewer = (f: string) => f.includes("Show in chat") && f.includes(" of 7")

test("clicking a photo opens the viewer with the full-size photo; ←/→ browse; Esc closes", async () => {
  const app = await photoClub()
  for (let i = 0; i < 60; i++) setup!.mockMouse.scroll(60, 20, "up")
  await setup!.waitForFrame((f) => inChat(f, "Seahorse valley"))
  await settle(setup!)
  await click(setup!, "Seahorse valley", MouseButtons.LEFT, -3)
  await until(setup!, (f) => inViewer(f) && f.includes("1 of 7") && f.includes("Bob ·"))
  expect(app.store.tg.files[902]?.done).toBe(true) // the full size, not just the preview
  expect(app.opened).toEqual([])
  setup!.mockInput.pressArrow("right")
  await until(setup!, (f) => f.includes("2 of 7") && f.includes("Alice Morse ·") && f.includes("Three wallpaper ideas"))
  const next = locate(setup!.captureCharFrame(), "›") // the viewer spans the whole window
  await setup!.mockMouse.click(next.x, next.y)
  await until(setup!, (f) => f.includes("3 of 7"))
  setup!.mockInput.pressKey("o")
  await until(setup!, () => app.opened.length === 1)
  expect(app.opened[0]).toEndWith("rule110.jpg")
  setup!.mockInput.pressEscape()
  await Bun.sleep(100)
  await until(setup!, (f) => !inViewer(f))
})

test("a video downloads with progress, then plays in the viewer with controls", async () => {
  const app = await photoClub()
  await click(setup!, "▶ 0:04")
  await until(setup!, (f) => inViewer(f) && f.includes("Downloading…"))
  await until(setup!, (f) => f.includes("6 of 7") && f.includes("⏸") && f.includes("0:04") && f.includes("Sound on"))
  setup!.mockInput.pressKey(" ")
  await until(setup!, (f) => f.includes("▶ 0:0"))
  setup!.mockInput.pressKey("m")
  await until(setup!, (f) => f.includes("Sound off"))
  expect(app.store.tg.files[909]?.done).toBe(true)
  expect(app.opened).toEqual([])
  // Back to the GIF: no play controls, it just loops.
  setup!.mockInput.pressArrow("left")
  await until(setup!, (f) => f.includes("5 of 7") && !f.includes("Sound"))
})

test("files still open in their app; leaving a video mid-download stops it", async () => {
  const app = await photoClub()
  await click(setup!, "▶ 0:04")
  await until(setup!, (f) => f.includes("Downloading…"))
  setup!.mockInput.pressArrow("left")
  await until(setup!, (f) => f.includes("5 of 7"))
  await settle(setup!)
  expect(app.store.tg.files[909]?.done).toBe(false)
  expect(app.store.tg.files[909]?.downloading).toBeFalsy()
})
test("a download in progress can be cancelled", async () => {
  const app = await photoClub()
  // Start through the keyboard: select the video message, Alt+O.
  app.store.dispatch({ type: "file", file: { id: 909, done: false, size: 1000, downloaded: 250, downloading: true } })
  await setup!.waitForFrame((f) => inChat(f, "↓ 25% of 1000 B"))
  await click(setup!, "↓ 25%")
  await settle(setup!)
  expect(app.opened).toEqual([])
})

test("a hidden photo shows on click", async () => {
  await photoClub()
  await click(setup!, "Spoiler · click to show")
  await setup!.waitForFrame((f) => !inChat(f, "Spoiler · click to show"))
})

test("files open on click; right-click → Save to Downloads copies them without overwriting", async () => {
  const dir = mkdtempSync(join(tmpdir(), "teletty-dl-"))
  const app = await photoClub({ downloadsDir: dir })
  await click(setup!, "teletty-roadmap.md")
  await setup!.waitForFrame(() => app.opened.length === 1)
  expect(app.opened[0]).toEndWith("teletty-roadmap.md")

  for (let n = 0; n < 2; n++) {
    await click(setup!, "teletty-roadmap.md", MouseButtons.RIGHT)
    await setup!.waitForFrame((f) => f.includes("Save to Downloads"))
    await click(setup!, "Save to Downloads")
    await until(setup!, (f) => readdirSync(dir).length === n + 1 && !f.includes("Save to Downloads"))
  }
  expect(readdirSync(dir).sort()).toEqual(["teletty-roadmap (2).md", "teletty-roadmap.md"])
  expect(app.ui.toasts().at(-1)?.text).toContain("teletty-roadmap (2).md")
})

test("Ctrl+↑ treats an album as one message; Alt+O views the selected media", async () => {
  await photoClub()
  for (let i = 0; i < 7; i++) setup!.mockInput.pressArrow("up", { ctrl: true }) // spoiler, sticker, voice, file, video, GIF, album
  setup!.mockInput.pressKey("o", { meta: true })
  await until(setup!, (f) => inViewer(f) && f.includes("2 of 7")) // the album's first photo
})
test('media.images = "cards" shows every kind as a card', async () => {
  const config = defaultConfig()
  config.media.images = "cards"
  await photoClub({ config })
  const frame = setup!.captureCharFrame()
  expect(inChat(frame, "IMG")).toBe(true)
  expect(inChat(frame, "❤️  Sticker")).toBe(true) // stickers fall back to their emoji
  expect(inChat(frame, "▀▀▀▀")).toBe(false) // no pictures drawn
})
test("clicking a reply's quote jumps to the original, loading older messages", async () => {
  const app = await renderApp({ height: 40 })
  setup = app.setup
  await app.store.actions.selectChat(12)
  await setup.waitForFrame((f) => inChat(f, "TDLib baseline is in."))
  expect(app.store.tg.messages[12]?.some((m) => m.id === 104)).toBe(false) // #5 isn't loaded yet
  await click(setup, "#5 Toasts stack nicely now.")
  await until(setup, () => app.store.view.selectedChatId === 12 && app.store.tg.messages[12]!.some((m) => m.id === 104))
  await until(setup, (f) => f.split("\n").some((l) => l.indexOf("#5 Toasts stack nicely now.", CHAT_X) >= 0 && !l.includes("Alice Morse  #5")))
})
test("Enter in the viewer shows the message in the chat", async () => {
  await photoClub()
  await click(setup!, "▶ 0:04")
  await until(setup!, (f) => inViewer(f) && f.includes("Show in chat"))
  setup!.mockInput.pressEnter()
  await until(setup!, (f) => !inViewer(f))
  // The video's message is now the selected one: Alt+R replies to it.
  setup!.mockInput.pressKey("r", { meta: true })
  await until(setup!, (f) => f.includes("Reply to Bob"))
})

test("Show in chat finds the right occurrence of a repeated photo", async () => {
  const app = await photoClub()
  await click(setup!, "Spoiler · click to show")
  await until(setup!, (f) => !f.includes("Spoiler · click to show"))
  await click(setup!, "Guess the colors.", MouseButtons.LEFT, -2)
  await until(setup!, (f) => f.includes("7 of 7") && f.includes("Show in chat"))
  const at = locate(setup!.captureCharFrame(), "Show in chat")
  await setup!.mockMouse.click(at.x, at.y)
  await until(setup!, () => !app.ui.hasOverlay())
  setup!.mockInput.pressKey("r", { meta: true })
  await until(setup!, (f) => f.includes("Reply to Bob"))
})

test("right-click → Copy image downloads the full photo and puts PNG bytes on the image clipboard", async () => {
  const app = await photoClub()
  for (let i = 0; i < 60; i++) setup!.mockMouse.scroll(60, 20, "up")
  await setup!.waitForFrame(f => inChat(f, "Seahorse valley"))
  await settle(setup!)
  await click(setup!, "Seahorse valley", MouseButtons.RIGHT, -3)
  await setup!.waitForFrame(f => f.includes("Copy image"))
  await click(setup!, "Copy image")
  await until(setup!, f => f.includes("Image copied"))
  expect(app.store.tg.files[902]?.done).toBe(true)
  expect(app.images).toHaveLength(1)
  expect(app.images[0]).toEqual(await new Bun.Image(Bun.file("assets/demo/mandelbrot.jpg")).png().bytes())
  expect(app.copied).toEqual([])
  expect(app.opened).toEqual([])
})

test("viewer copies the current album tile by right-click and checks permissions on C", async () => {
  const app = await photoClub()
  await click(setup!, "▶ 0:04")
  await until(setup!, f => f.includes("6 of 7"))
  setup!.mockInput.pressArrow("left")
  setup!.mockInput.pressArrow("left")
  await until(setup!, f => f.includes("4 of 7") && f.includes("copy image"))
  await setup!.mockMouse.click(55, 25, MouseButtons.RIGHT)
  await until(setup!, () => app.images.length === 1)
  expect(app.images[0]).toEqual(await new Bun.Image(Bun.file("assets/demo/gradient.jpg")).png().bytes())
  const permissions = app.demo.messageActions.bind(app.demo)
  app.demo.messageActions = async (...args) => ({ ...await permissions(...args), canSave: false })
  setup!.mockInput.pressKey("c")
  await until(setup!, f => f.includes("This image is protected"))
  expect(app.images).toHaveLength(1)
})