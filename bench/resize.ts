// bun bench/resize.ts — offline, fixed input trace through OpenTUI's test renderer.
// Frames are driven manually. Times measure work, not terminal output or vsync.
import { batch } from "solid-js"
import { renderApp } from "../test/helpers"

async function measure(layout: "list" | "bubbles", burst: number) {
  const app = await renderApp({ width: 140, height: 45, prefs: { messageLayout: layout } })
  const { setup, store, prefs } = app
  const { mockMouse: mouse } = setup
  try {
    const chatId = store.view.selectedChatId!
    const chat = store.tg.chats[chatId]!
    const message = store.tg.messages[chatId]![0]!
    const text = "A longer message with emoji 👋 and enough words to wrap as the sidebar moves."
    const messages = Array.from({ length: 300 }, (_, i) => ({
      ...message, id: 1000 + i,
      content: { kind: "text" as const, text: { text: text.slice(0, 30 + i % 45), entities: [] } },
    }))
    batch(() => {
      for (let i = 0; i < 100; i++) {
        store.dispatch({ type: "chat", chat: {
          ...chat, id: 1000 + i, title: `Team discussion number ${i}`,
          positions: [{ list: { kind: "main" }, order: String(i + 1), isPinned: false }],
          lastMessage: { ...messages[i]!, chatId: 1000 + i },
        } })
      }
      store.dispatch({ type: "history", chatId, messages })
    })
    await setup.flush()
    let updates = 0
    const update = prefs.update
    prefs.update = (patch, persist) => {
      if (patch.sidebarWidth !== undefined && patch.sidebarWidth !== prefs.prefs.sidebarWidth) updates++
      update(patch, persist)
    }
    let x = prefs.prefs.sidebarWidth
    await mouse.pressDown(x, 10)
    const frame = async (direction: number) => {
      const start = performance.now()
      for (let j = 0; j < burst; j++) await mouse.moveTo(x += direction, 10)
      const afterInput = performance.now()
      await setup.renderOnce()
      const end = performance.now()
      if (setup.captureCharFrame().indexOf("│") !== x) throw new Error("Divider missed the frame")
      if (prefs.prefs.sidebarWidth !== x) throw new Error(`Expected ${x} after one frame, got ${prefs.prefs.sidebarWidth}`)
      return { input: afterInput - start, total: end - start }
    }
    // Warm up, then repeat identical 32-column sweeps.
    for (let i = 0; i < 16; i++) await frame(i < 8 ? 1 : -1)
    Bun.gc(true)
    const heap = process.memoryUsage().heapUsed
    updates = 0
    const frames = []
    const cpu = process.cpuUsage()
    for (let i = 0; i < 96; i++) frames.push(await frame(Math.floor(i * burst / 32) % 2 ? -1 : 1))
    const { user, system } = process.cpuUsage(cpu)
    const changes = updates
    await mouse.moveTo(++x, 10)
    await mouse.release(x, 10)
    await setup.flush()
    if (prefs.prefs.sidebarWidth !== x || app.saved.length !== 1 || app.saved[0]?.sidebarWidth !== x) throw new Error("Incorrect release")
    const quantile = (values: number[], p: number) => +values.sort((a, b) => a - b)[Math.floor(p * values.length)]!.toFixed(2)
    return {
      layout, burst, changes, inputMs: quantile(frames.map(f => f.input), .5),
      medianMs: quantile(frames.map(f => f.total), .5), p95Ms: quantile(frames.map(f => f.total), .95),
      cpuMs: Math.round((user + system) / 1000), heapMiB: +(heap / 1048576).toFixed(2),
    }
  } finally {
    await setup.dispose()
  }
}

for (const layout of ["list", "bubbles"] as const) {
  for (const burst of [1, 4]) console.log(JSON.stringify(await measure(layout, burst)))
}