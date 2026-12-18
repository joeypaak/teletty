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
  for (const s of ["▶ 0:04 · 131 KB", "Zooming in.", "teletty-roadmap.md", "Voice message", "0:03", "🎉", "Spoiler · click to show"]) expect(inChat(frame, s)).toBe(true)
  // Previews were downloaded for what's on screen; the video itself waits for a click.
  expect(app.store.tg.files[908]?.done).toBe(true)
  expect(app.store.tg.files[909]).toBeUndefined()
  expect(frame).toContain("Photo, Guess the colors.") // chat list
})

test("clicking a photo opens the full-size file in the system viewer", async () => {
  const app = await photoClub()
  // Scroll to the top, where Bob's Mandelbrot photo is.
  for (let i = 0; i < 60; i++) setup!.mockMouse.scroll(60, 20, "up")
  await setup!.waitForFrame((f) => inChat(f, "Seahorse valley"))
  await settle(setup!)
  await click(setup!, "Seahorse valley", MouseButtons.LEFT, -3)
  await setup!.waitForFrame(() => app.opened.length === 1)
  expect(app.opened[0]).toEndWith("assets/demo/mandelbrot.jpg")
})

test("clicking a video downloads it with progress, then plays it; a second click cancels", async () => {
  const app = await photoClub()
  await click(setup!, "▶ 0:04")
  await until(setup!, (f) => inChat(f, "↓ ") && inChat(f, "click to cancel"))
  await until(setup!, () => app.opened.length === 1)
  expect(app.opened[0]).toEndWith("zoom.mp4")
  await until(setup!, (f) => inChat(f, "▶ 0:04 · 131 KB"))

  // Again, but cancel halfway: nothing opens.
  app.store.dispatch({ type: "file", file: { id: 909, done: false, size: 131 * 1024 } }) // forget the finished download
  await click(setup!, "▶ 0:04")
  await until(setup!, (f) => inChat(f, "click to cancel"))
  await click(setup!, "click to cancel")
  await until(setup!, (f) => inChat(f, "▶ 0:04 · 131 KB"))
  await Bun.sleep(700)
  expect(app.opened.length).toBe(1)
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

test("Ctrl+↑ treats an album as one message; Alt+O opens the selected media", async () => {
  const app = await photoClub()
  for (let i = 0; i < 5; i++) setup!.mockInput.pressArrow("up", { ctrl: true }) // spoiler, sticker, voice, file, video
  setup!.mockInput.pressKey("o", { meta: true })
  await until(setup!, () => app.opened.length === 1)
  expect(app.opened[0]).toEndWith("zoom.mp4")
  for (let i = 0; i < 2; i++) setup!.mockInput.pressArrow("up", { ctrl: true }) // GIF, album
  await settle(setup!)
  expect(app.store.tg.messages[15]?.find((m) => m.id === 301)).toBeDefined()
  setup!.mockInput.pressKey("o", { meta: true })
  await until(setup!, () => app.opened.length === 2)
  expect(app.opened[1]).toEndWith("life.jpg") // the album's first photo
})

test('media.images = "cards" shows every kind as a card', async () => {
  const config = defaultConfig()
  config.media.images = "cards"
  await photoClub({ config })
  const frame = setup!.captureCharFrame()
  expect(inChat(frame, "IMG")).toBe(true)
  expect(inChat(frame, "▀▀▀▀")).toBe(false) // no pictures drawn
})