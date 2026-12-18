import { afterEach, expect, test } from "bun:test"
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { cleanFilePath, detectAttachmentKind, inspectAttachment, MAX_PHOTO_BYTES } from "../src/ui/attachments"
import { locate, renderApp, type Setup } from "./helpers"

const demoAssets = fileURLToPath(new URL("../assets/demo/", import.meta.url))
let setup: Setup | undefined
afterEach(async () => {
  await setup?.dispose()
  setup = undefined
})

/**
 * OpenTUI's `waitForFrame` stops as soon as the renderer goes idle, which races with async
 * file inspection (`Bun.Image.metadata()` / clipboard reads) on slower CI runners.
 */
async function waitForAsyncFrame(s: Setup, pred: (frame: string) => boolean, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs
  let frame = s.captureCharFrame()
  while (!pred(frame)) {
    if (Date.now() >= deadline) {
      throw new Error(`Timed out waiting for async frame after ${timeoutMs}ms:\n${frame}`)
    }
    await Bun.sleep(10)
    await s.flush()
    frame = s.captureCharFrame()
  }
  return frame
}

test("attachment helpers clean paths, detect kinds, and validate files", async () => {
  expect(cleanFilePath("'~/Pictures/my photo.png'")).toBe(join(homedir(), "Pictures/my photo.png"))
  expect(cleanFilePath("/tmp/hello\\ world.mp4")).toBe("/tmp/hello world.mp4")

  expect(detectAttachmentKind("a.jpg", 100)).toBe("photo")
  expect(detectAttachmentKind("a.PNG", MAX_PHOTO_BYTES + 1)).toBe("document")
  expect(detectAttachmentKind("clip.mp4", 100)).toBe("video")
  expect(detectAttachmentKind("anim.gif", 100)).toBe("animation")
  expect(detectAttachmentKind("notes.pdf", 100)).toBe("document")

  const dir = mkdtempSync(join(tmpdir(), "teletty-attach-"))
  writeFileSync(join(dir, "empty.txt"), "")
  expect(await inspectAttachment(join(dir, "missing.png"))).toEqual({ ok: false, error: "File not found: missing.png" })
  expect(await inspectAttachment(dir)).toEqual({ ok: false, error: "Can't attach a folder" })
  expect(await inspectAttachment(join(dir, "empty.txt"))).toEqual({ ok: false, error: "empty.txt is empty" })

  const photo = await inspectAttachment(join(demoAssets, "mandelbrot.jpg"))
  expect(photo.ok).toBe(true)
  if (photo.ok) {
    expect(photo.attachment.kind).toBe("photo")
    expect(photo.attachment.name).toBe("mandelbrot.jpg")
    expect(photo.attachment.width).toBeGreaterThan(0)
    expect(photo.attachment.height).toBeGreaterThan(0)
  }
})

test("Attach picker stages a photo, toggles file/spoiler, and sends with a caption", async () => {
  const dir = mkdtempSync(join(tmpdir(), "teletty-attach-ui-"))
  copyFileSync(join(demoAssets, "mandelbrot.jpg"), join(dir, "sunset.jpg"))
  writeFileSync(join(dir, "report.pdf"), "PDF bytes")

  const app = await renderApp({ width: 110, height: 34, attachDir: dir })
  setup = app.setup

  // Open via the clickable "+ Attach" button.
  const btn = locate(setup.captureCharFrame(), "+ Attach")
  await setup.mockMouse.click(btn.x + 1, btn.y)
  await setup.waitForFrame((f) => f.includes("Attach file") && f.includes("sunset.jpg"))

  // Click sunset.jpg to stage it.
  const row = locate(setup.captureCharFrame(), "sunset.jpg")
  await setup.mockMouse.click(row.x + 1, row.y)
  await waitForAsyncFrame(setup, (f) => !f.includes("Attach file") && f.includes("Add a caption…"))
  expect(setup.captureCharFrame()).toContain("[as file]")
  expect(setup.captureCharFrame()).toContain("[spoiler]")

  // Toggle spoiler on, then send with a caption.
  const sp = locate(setup.captureCharFrame(), "[spoiler]")
  await setup.mockMouse.click(sp.x + 1, sp.y)
  await setup.waitForFrame((f) => f.includes("[spoiler ✓]"))

  await setup.mockInput.typeText("Look at this!")
  setup.mockInput.pressEnter()
  await setup.waitForFrame((f) => f.includes("Look at this!") && f.includes("Write a message…"))

  const sent = app.store.actions.activeMessages().at(-1)!
  expect(sent.content.kind).toBe("media")
  if (sent.content.kind === "media") {
    expect(sent.content.media.kind).toBe("photo")
    if (sent.content.media.kind === "photo") expect(sent.content.media.spoiler).toBe(true)
    expect(sent.content.caption?.text).toBe("Look at this!")
  }
})

test("toggling [as file] sends an image as a document even with no caption", async () => {
  const dir = mkdtempSync(join(tmpdir(), "teletty-attach-doc-"))
  copyFileSync(join(demoAssets, "life.jpg"), join(dir, "raw.jpg"))

  const app = await renderApp({ width: 110, height: 34, attachDir: dir })
  setup = app.setup

  setup.mockInput.pressKey("u", { meta: true })
  await setup.waitForFrame((f) => f.includes("Attach file") && f.includes("raw.jpg"))
  const row = locate(setup.captureCharFrame(), "raw.jpg")
  await setup.mockMouse.click(row.x + 1, row.y)
  await waitForAsyncFrame(setup, (f) => f.includes("[as file]"))

  const toggle = locate(setup.captureCharFrame(), "[as file]")
  await setup.mockMouse.click(toggle.x + 1, toggle.y)
  await setup.waitForFrame((f) => f.includes("[as photo]"))

  // Enter with empty caption still sends the attachment.
  setup.mockInput.pressEnter()
  await setup.waitForFrame((f) => f.includes("raw.jpg") && f.includes("Write a message…"))

  const sent = app.store.actions.activeMessages().at(-1)!
  expect(sent.content.kind).toBe("media")
  if (sent.content.kind === "media") {
    expect(sent.content.media.kind).toBe("document")
    if (sent.content.media.kind === "document") expect(sent.content.media.fileName).toBe("raw.jpg")
  }
})

test("staging multiple photos sends them as a grouped album and pasting a path works", async () => {
  const dir = mkdtempSync(join(tmpdir(), "teletty-attach-album-"))
  mkdirSync(join(dir, "sub"))
  copyFileSync(join(demoAssets, "life.jpg"), join(dir, "one.jpg"))
  copyFileSync(join(demoAssets, "gradient.jpg"), join(dir, "sub", "two.jpg"))

  const app = await renderApp({ width: 110, height: 34, attachDir: dir })
  setup = app.setup

  // Attach first photo from picker list.
  setup.mockInput.pressKey("u", { meta: true })
  await setup.waitForFrame((f) => f.includes("one.jpg"))
  const first = locate(setup.captureCharFrame(), "one.jpg")
  await setup.mockMouse.click(first.x + 1, first.y)
  await waitForAsyncFrame(setup, (f) => f.includes("+ Add another"))

  // Attach second photo by pasting a quoted path.
  const more = locate(setup.captureCharFrame(), "+ Add another")
  await setup.mockMouse.click(more.x + 1, more.y)
  await setup.waitForFrame((f) => f.includes("Attach file"))
  await setup.mockInput.typeText(`"${join(dir, "sub", "two.jpg")}"`)
  setup.mockInput.pressEnter()
  await waitForAsyncFrame(setup, (f) => f.includes("2/10"))

  setup.mockInput.pressEnter()
  await setup.waitForFrame((f) => f.includes("Write a message…"))

  const msgs = app.store.actions.activeMessages()
  const [a, b] = msgs.slice(-2)
  expect(a?.albumId).toBeDefined()
  expect(a?.albumId).toBe(b?.albumId)
})

test("Alt+V pastes a clipboard image and warns when the clipboard has no image", async () => {
  const png = await new Bun.Image(Bun.file(join(demoAssets, "life.jpg"))).png().bytes()
  let next: Uint8Array | null = null
  const app = await renderApp({ width: 110, height: 34, readImageClipboard: async () => next })
  setup = app.setup

  setup.mockInput.pressKey("v", { meta: true })
  await setup.waitForFrame((f) => f.includes("No image on the clipboard"))

  next = png
  setup.mockInput.pressKey("v", { meta: true })
  await waitForAsyncFrame(setup, (f) => f.includes("teletty-paste-"))
  expect(setup.captureCharFrame()).toContain("Add a caption…")
  expect(setup.captureCharFrame()).toContain("teletty-paste-")

  // Esc clears staged attachments.
  setup.mockInput.pressEscape()
  await Bun.sleep(100)
  await setup.waitForFrame((f) => f.includes("Write a message…"))
})

test("Attach picker scrolls long directories with keyboard and mouse wheel", async () => {
  const dir = mkdtempSync(join(tmpdir(), "teletty-attach-scroll-"))
  for (let i = 1; i <= 25; i++) {
    writeFileSync(join(dir, `file-${String(i).padStart(2, "0")}.txt`), `body ${i}`)
  }

  const app = await renderApp({ width: 110, height: 28, attachDir: dir })
  setup = app.setup

  setup.mockInput.pressKey("u", { meta: true })
  await setup.waitForFrame((f) => f.includes("file-01.txt"))
  expect(setup.captureCharFrame()).not.toContain("file-25.txt")

  // Mouse wheel scrolls down to reveal later files.
  const first = locate(setup.captureCharFrame(), "file-01.txt")
  for (let i = 0; i < 12; i++) await setup.mockMouse.scroll(first.x + 2, first.y, "down")
  await setup.waitForFrame((f) => f.includes("file-20.txt"))

  // PageDown jumps down and Enter stages the highlighted file.
  setup.mockInput.pressKey("\x1b[6~")
  setup.mockInput.pressKey("\x1b[6~")
  await setup.waitForFrame((f) => f.includes("file-25.txt"))
  for (let i = 0; i < 5; i++) setup.mockInput.pressArrow("down")
  await setup.flush()
  setup.mockInput.pressEnter()
  await waitForAsyncFrame(setup, (f) => !f.includes("Attach file") && f.includes("Add a caption…"))
  expect(setup.captureCharFrame()).toContain("file-25.txt")
})
