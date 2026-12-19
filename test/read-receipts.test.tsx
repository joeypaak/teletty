import { afterEach, expect, test } from "bun:test"
import { renderApp, type Setup } from "./helpers"

let setup: Setup | undefined
afterEach(async () => {
  await setup?.dispose()
  setup = undefined
})

const sidebarLines = (frame: string, width = 34) => frame.split("\n").map((l) => l.slice(0, width))
const chatLines = (frame: string, fromX = 35) => frame.split("\n").map((l) => l.slice(fromX))

test("list layout and sidebar show ✓ when sent and ✓✓ when read", async () => {
  const app = await renderApp({ width: 110, height: 34 })
  setup = app.setup

  // Saved Messages (chat 10) is a self-chat and never shows checkmarks.
  const initial = setup.captureCharFrame()
  expect(sidebarLines(initial).find((l) => l.includes("Saved Messages"))).not.toContain("✓")
  expect(chatLines(initial).join("\n")).not.toContain("✓")

  // Switch to Alice (chat 11) and send an outgoing message.
  await app.store.actions.selectChat(11)
  await app.store.actions.send("Hello Alice")
  const sentFrame = await setup.waitForFrame((f) => chatLines(f).some((l) => l.includes("Hello Alice")))

  const sentSidebarRow = sidebarLines(sentFrame).find((l) => l.includes("Alice"))!
  expect(sentSidebarRow).toMatch(/✓ \d\d:\d\d/)
  expect(sentSidebarRow).not.toContain("✓✓")

  const sentHeader = chatLines(sentFrame).find((l) => l.includes("You") && /\d\d:\d\d/.test(l))!
  expect(sentHeader).toMatch(/\d\d:\d\d ✓(?!✓)/)

  // Peer reads the message: both sidebar and message list update live to ✓✓.
  app.demo.markOutboxRead(11)
  const readFrame = await setup.waitForFrame((f) =>
    sidebarLines(f).some((l) => l.includes("Alice") && l.includes("✓✓")) &&
    chatLines(f).some((l) => l.includes("You") && l.includes("✓✓")),
  )
  expect(sidebarLines(readFrame).find((l) => l.includes("Alice"))).toMatch(/✓✓ \d\d:\d\d/)
  expect(chatLines(readFrame).find((l) => l.includes("You") && /\d\d:\d\d/.test(l))).toMatch(/\d\d:\d\d ✓✓/)
})

test("grouped outgoing messages in list layout show a ✓ boundary when newer messages are unread", async () => {
  const app = await renderApp({ width: 110, height: 34 })
  setup = app.setup

  await app.store.actions.selectChat(11)
  await app.store.actions.send("First message")
  await setup.waitForFrame((f) => chatLines(f).some((l) => l.includes("First message")))
  const firstId = app.store.actions.activeMessages().at(-1)!.id
  app.demo.markOutboxRead(11, firstId)
  await setup.waitForFrame((f) => chatLines(f).some((l) => l.includes("You") && l.includes("✓✓")))

  // Send a second consecutive message (unread): the group header stays ✓✓, and a ✓ boundary appears before the unread message.
  await app.store.actions.send("Second message")
  const mixedFrame = await setup.waitForFrame((f) => chatLines(f).some((l) => l.includes("Second message")))
  const lines = chatLines(mixedFrame)
  const firstY = lines.findIndex((l) => l.includes("First message"))
  const secondY = lines.findIndex((l) => l.includes("Second message"))
  const boundaryY = lines.findIndex((l, y) => y > firstY && y < secondY && /\d\d:\d\d ✓(?!✓)/.test(l))
  expect(boundaryY).toBeGreaterThan(firstY)
  expect(sidebarLines(mixedFrame).find((l) => l.includes("Alice"))).toMatch(/✓ \d\d:\d\d/)

  // Once the second message is also read, the boundary disappears and the whole block shares ✓✓.
  app.demo.markOutboxRead(11)
  const allReadFrame = await setup.waitForFrame((f) => sidebarLines(f).some((l) => l.includes("Alice") && l.includes("✓✓")))
  const readLines = chatLines(allReadFrame)
  expect(readLines.findIndex((l) => l.includes("Second message"))).toBe(readLines.findIndex((l) => l.includes("First message")) + 1)
})

test("bubble layout shows ✓ when sent and updates to ✓✓ when read", async () => {
  const app = await renderApp({ width: 110, height: 34, prefs: { messageLayout: "bubbles" } })
  setup = app.setup

  await app.store.actions.selectChat(11)
  await app.store.actions.send("bubble check")
  const sentFrame = await setup.waitForFrame((f) => chatLines(f).some((l) => /bubble check\s+\d\d:\d\d ✓(?!✓)/.test(l)))
  expect(sidebarLines(sentFrame).find((l) => l.includes("Alice"))).toMatch(/✓ \d\d:\d\d/)

  app.demo.markOutboxRead(11)
  const readFrame = await setup.waitForFrame((f) => chatLines(f).some((l) => /bubble check\s+\d\d:\d\d ✓✓/.test(l)))
  expect(sidebarLines(readFrame).find((l) => l.includes("Alice"))).toMatch(/✓✓ \d\d:\d\d/)
})

test("forum topics update checkmarks independently per topic", async () => {
  const app = await renderApp({ width: 110, height: 34 })
  setup = app.setup

  await app.store.actions.selectChat(16)
  await app.store.actions.selectTopic(1)
  await app.store.actions.send("In general")
  await setup.waitForFrame((f) => chatLines(f).some((l) => l.includes("In general")) && chatLines(f).some((l) => /You\s+\d\d:\d\d ✓(?!✓)/.test(l)))

  // Marking topic 2 read must not mark topic 1's message read.
  app.demo.markOutboxRead(16, 999999, 2)
  await setup.flush()
  expect(chatLines(setup.captureCharFrame()).some((l) => l.includes("You") && l.includes("✓✓"))).toBe(false)

  // Marking topic 1 read updates topic 1's message to ✓✓.
  app.demo.markOutboxRead(16, undefined, 1)
  await setup.waitForFrame((f) => chatLines(f).some((l) => l.includes("You") && l.includes("✓✓")))
})

test("incoming messages clear the sidebar checkmark while keeping history checkmarks", async () => {
  const app = await renderApp({ width: 110, height: 34 })
  setup = app.setup

  await app.store.actions.selectChat(11)
  await app.store.actions.send("Ping")
  await setup.waitForFrame((f) => chatLines(f).some((l) => l.includes("Ping")))
  app.demo.markOutboxRead(11)
  await setup.waitForFrame((f) => sidebarLines(f).some((l) => l.includes("Alice") && l.includes("✓✓")))

  // Incoming reply becomes the chat's last message: sidebar drops the checkmark, while our sent message keeps ✓✓.
  app.store.dispatch({
    type: "newMessage",
    message: {
      id: 9000,
      chatId: 11,
      sender: { kind: "user", id: 2 },
      date: Math.floor(Date.now() / 1000),
      outgoing: false,
      content: { kind: "text", text: { text: "Pong", entities: [] } },
    },
  })
  const replyFrame = await setup.waitForFrame((f) => chatLines(f).some((l) => l.includes("Pong")))
  expect(sidebarLines(replyFrame).find((l) => l.includes("Alice"))).not.toContain("✓")
  expect(chatLines(replyFrame).some((l) => l.includes("You") && l.includes("✓✓"))).toBe(true)
})

test("channels omit checkmarks and sidebar shows pending/failed markers before switching to ✓/✓✓", async () => {
  const app = await renderApp({ width: 110, height: 34 })
  setup = app.setup

  // Outgoing post in a channel (Old Channel, chat 13) gets no checkmarks.
  await app.store.actions.selectChat(13)
  app.store.dispatch({
    type: "newMessage",
    message: {
      id: 7000,
      chatId: 13,
      sender: { kind: "chat", id: 13 },
      date: Math.floor(Date.now() / 1000),
      outgoing: true,
      content: { kind: "text", text: { text: "Channel announcement", entities: [] } },
    },
  })
  app.store.dispatch({ type: "chatPatch", chatId: 13, patch: { lastReadOutboxId: 7000 } })
  const channelFrame = await setup.waitForFrame((f) => chatLines(f).some((l) => l.includes("Channel announcement")))
  expect(chatLines(channelFrame).join("\n")).not.toContain("✓")

  // Pending -> sent -> read lifecycle on a private chat (Alice, chat 11), including unselected sidebar accent color.
  app.store.dispatch({
    type: "newMessage",
    message: {
      id: 8000,
      chatId: 11,
      sender: { kind: "user", id: 1 },
      date: Math.floor(Date.now() / 1000),
      outgoing: true,
      pending: true,
      content: { kind: "text", text: { text: "Pending note", entities: [] } },
    },
  })
  const pendingFrame = await setup.waitForFrame((f) => sidebarLines(f).some((l) => l.includes("Alice") && /… \d\d:\d\d/.test(l)))
  expect(sidebarLines(pendingFrame).find((l) => l.includes("Alice"))).not.toContain("✓")

  app.store.dispatch({
    type: "messageSent",
    oldId: 8000,
    message: {
      id: 8001,
      chatId: 11,
      sender: { kind: "user", id: 1 },
      date: Math.floor(Date.now() / 1000),
      outgoing: true,
      content: { kind: "text", text: { text: "Pending note", entities: [] } },
    },
  })
  await setup.waitForFrame((f) => sidebarLines(f).some((l) => l.includes("Alice") && /✓ \d\d:\d\d/.test(l)))

  app.store.dispatch({ type: "chatPatch", chatId: 11, patch: { lastReadOutboxId: 8001 } })
  await setup.waitForFrame((f) => sidebarLines(f).some((l) => l.includes("Alice") && /✓✓ \d\d:\d\d/.test(l)))

  // Unselected Alice row renders ✓✓ in the theme's accent color (#6AB3F3 = rgb(106, 179, 243)).
  const aliceSpans = setup.captureSpans().lines.find((line) => line.spans.map((s) => s.text).join("").includes("Alice"))
  const checkSpan = aliceSpans?.spans.find((s) => s.text.includes("✓✓"))
  expect(checkSpan?.fg.toInts()).toEqual([106, 179, 243, 255])
})
