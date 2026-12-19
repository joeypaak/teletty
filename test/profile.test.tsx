import { afterEach, expect, test } from "bun:test"
import { stripWindow } from "../src/ui/media-viewer"
import { locate, renderApp, type Setup } from "./helpers"

let setup: Setup | undefined
afterEach(async () => {
  await setup?.dispose()
  setup = undefined
})

test("clicking the chat header name opens a private chat profile with bio, phone, and share link", async () => {
  const app = await renderApp({ width: 110, height: 38 })
  setup = app.setup

  await app.store.actions.selectChat(11)
  await setup.waitForFrame((f) => f.split("\n").slice(0, 4).join("\n").includes("Alice"))

  // Click Alice's name in the chat header (right of the sidebar).
  const headerName = locate(setup.captureCharFrame(), "Alice", 36)
  await setup.mockMouse.click(headerName.x + 1, headerName.y)
  const frame = await setup.waitForFrame((f) => f.includes("@alice") && f.includes("+1 555 010 1870"))
  expect(frame).toContain("online")
  expect(frame).toContain("Mute")
  expect(frame).toContain("Search")

  // Clicking @alice copies the share link.
  const handle = locate(frame, "@alice")
  await setup.mockMouse.click(handle.x + 1, handle.y)
  await setup.waitForFrame((f) => f.includes("Link copied"))
  expect(app.copied.at(-1)).toBe("https://t.me/alice")
})

test("group profile shows Members tab with roles, switches to Media, and clicking a member opens their profile", async () => {
  const app = await renderApp({ width: 110, height: 38 })
  setup = app.setup

  await app.store.actions.selectChat(15)
  await setup.waitForFrame((f) => f.includes("Guess the colors."))

  // Open via Alt+Shift+I.
  setup.mockInput.pressKey("i", { meta: true, shift: true })
  const frame = await setup.waitForFrame((f) => f.includes("3 members") && f.includes("owner") && f.includes("Alice Morse"))
  expect(frame).toContain("Members")
  expect(frame).toContain("Media")
  expect(frame).toContain("Links")
  expect(frame).toContain("Files")

  // Switch to Media tab via click: shows square media previews with no caption text.
  const mediaTab = locate(frame, "Media")
  await setup.mockMouse.click(mediaTab.x + 1, mediaTab.y)
  const mediaFrame = await setup.waitForFrame((f) => f.includes("•••") && !f.includes("Alice Morse ·"))
  expect(mediaFrame).not.toContain("Zooming in.")

  // Clicking a media tile opens the viewer on top; pressing Esc returns to the profile (not the chat).
  const spoilerTile = locate(mediaFrame, "•••")
  await setup.mockMouse.click(spoilerTile.x + 1, spoilerTile.y) // reveal spoiler
  await setup.flush()
  await setup.mockMouse.click(spoilerTile.x + 1, spoilerTile.y) // open viewer
  await setup.waitForFrame((f) => f.includes("Show in chat"))
  setup.mockInput.pressEscape()
  await Bun.sleep(100)
  const backToProfile = await setup.waitForFrame((f) => !f.includes("Show in chat") && f.includes("3 members"))
  expect(backToProfile).toContain("Photo club")

  // Switch back to Members and click Bob to open his user profile.
  const membersTab = locate(setup.captureCharFrame(), "Members")
  await setup.mockMouse.click(membersTab.x + 1, membersTab.y)
  await setup.waitForFrame((f) => f.includes("Alice Morse"))
  const bob = locate(setup.captureCharFrame(), "Bob", 36)
  await setup.mockMouse.click(bob.x + 1, bob.y)
  await setup.waitForFrame((f) => f.includes("@bob") && f.includes("Generative art"))
})

test("channel profile shows subscribers and Leave confirmation, and clicking a message sender opens their profile", async () => {
  const app = await renderApp({ width: 110, height: 38 })
  setup = app.setup

  // Open Old Channel and click its header title.
  await app.store.actions.selectChat(13)
  await setup.waitForFrame((f) => f.includes("Old Channel"))
  const title = locate(setup.captureCharFrame(), "Old Channel", 36)
  await setup.mockMouse.click(title.x + 1, title.y)
  const frame = await setup.waitForFrame((f) => f.includes("158 subscribers") && f.includes("@oldchannel"))

  // Click Leave → shows confirmation → confirm leaves the channel.
  const leave = locate(frame, "Leave")
  await setup.mockMouse.click(leave.x + 1, leave.y)
  await setup.waitForFrame((f) => f.includes("Leave this channel?"))
  const confirm = locate(setup.captureCharFrame(), "Leave", 36)
  await setup.mockMouse.click(confirm.x + 1, confirm.y)
  await setup.waitForFrame((f) => !f.includes("158 subscribers"))
  expect(app.store.tg.chats[13]?.positions).toEqual([])

  // Click a sender's name inside a group message (Photo club → Alice Morse).
  await app.store.actions.selectChat(15)
  await setup.waitForFrame((f) => f.includes("Alice Morse"))
  const sender = locate(setup.captureCharFrame(), "Alice Morse", 36)
  await setup.mockMouse.click(sender.x + 1, sender.y)
  await setup.waitForFrame((f) => f.includes("@alice") && f.includes("Telegraph enthusiast"))
})

test("clicking the big profile picture opens the image viewer with full profile photo history", async () => {
  const app = await renderApp({ width: 110, height: 38 })
  setup = app.setup

  await app.store.actions.selectChat(11)
  await setup.waitForFrame((f) => f.split("\n").slice(0, 4).join("\n").includes("Alice"))

  // Open Alice's profile sheet.
  const headerName = locate(setup.captureCharFrame(), "Alice", 36)
  await setup.mockMouse.click(headerName.x + 1, headerName.y)
  const profileFrame = await setup.waitForFrame((f) => f.includes("@alice") && f.includes("Telegraph enthusiast"))

  // Click the large hero profile picture inside the profile overlay (between "Info" and "online").
  const lines = profileFrame.split("\n")
  const infoY = locate(profileFrame, "Info").y
  const onlineY = locate(profileFrame, "online").y
  const avatarY = lines.findIndex((l, y) => y > infoY && y < onlineY && l.slice(40, 70).includes(" A "))
  expect(avatarY).toBeGreaterThan(infoY)
  const avatarX = lines[avatarY]!.indexOf(" A ", 40) + 1
  await setup.mockMouse.click(avatarX, avatarY)

  // Viewer opens stacked on top showing 1 of 3 profile photos without "Show in chat",
  // with a horizontal thumbnail filmstrip underneath (active tile underlined with ━━━━━━).
  const viewer1 = await setup.waitForFrame((f) => f.includes("1 of 3") && f.includes("━━━━━━"))
  expect(viewer1).toContain("Alice")
  expect(viewer1).not.toContain("Show in chat")

  // Clicking the third thumbnail in the filmstrip jumps directly to 3 of 3.
  const activeBar = locate(viewer1, "━━━━━━")
  // Tile 1 = 6 cols, gap = 1, tile 2 = 4 cols, gap = 1, tile 3 starts at +12 cols (row above activeBar).
  await setup.mockMouse.click(activeBar.x + 13, activeBar.y - 1)
  await setup.waitForFrame((f) => f.includes("3 of 3"))

  // Browse profile photo history with ← and →.
  setup.mockInput.pressArrow("left")
  await setup.waitForFrame((f) => f.includes("2 of 3"))
  setup.mockInput.pressArrow("right")
  await setup.waitForFrame((f) => f.includes("3 of 3"))
  setup.mockInput.pressArrow("left")
  await setup.waitForFrame((f) => f.includes("2 of 3"))

  // Esc closes the viewer and returns to the profile sheet.
  setup.mockInput.pressEscape()
  await Bun.sleep(100)
  const back = await setup.waitForFrame((f) => !f.includes("2 of 3") && f.includes("@alice"))
  expect(back).toContain("Telegraph enthusiast")
})

test("stripWindow centers visible thumbnails around the active item", () => {
  expect(stripWindow(3, 0, 7)).toEqual({ start: 0, end: 3 })
  expect(stripWindow(20, 0, 5)).toEqual({ start: 0, end: 5 })
  expect(stripWindow(20, 10, 5)).toEqual({ start: 8, end: 13 })
  expect(stripWindow(20, 19, 5)).toEqual({ start: 15, end: 20 })
})
