import { testRender } from "@opentui/solid"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Root } from "../src/app"
import { defaultConfig, type Config } from "../src/config/config"
import { nullLogger } from "../src/log"
import { createPrefsStore, prefsFromConfig, type Prefs } from "../src/state/prefs"
import { createAppStore } from "../src/state/store"
import { createUiStore } from "../src/state/ui"
import { createSyntax } from "../src/syntax/syntax"
import type { ExtendedGrammar } from "../src/syntax/catalog"
import { DemoService, type DemoOptions } from "../src/telegram/demo"
import type { ClipboardContent } from "../src/ui/image-clipboard"
import { resolveBindings } from "../src/ui/keys"

export type Setup = Awaited<ReturnType<typeof testRender>>

/** Render the whole app on demo data. Timers for toasts are captured, not run. */
export async function renderApp(
  opts: { kittyKeyboard?: boolean; config?: Config; prefs?: Partial<Prefs>; warnings?: string[]; width?: number; height?: number; demo?: DemoOptions; downloadsDir?: string; attachDir?: string; readImageClipboard?: () => Promise<Uint8Array | null>; readClipboard?: () => Promise<ClipboardContent | null>; fetch?: (url: string) => Promise<Response>; extended?: ExtendedGrammar[] } = {},
) {
  const config = opts.config ?? defaultConfig()
  const saved: Prefs[] = []
  const prefs = createPrefsStore({ ...prefsFromConfig(config), ...opts.prefs }, (p) => saved.push(p))
  const demo = new DemoService(opts.demo)
  const store = createAppStore(demo, nullLogger)
  const timers: (() => void)[] = []
  const ui = createUiStore({ setTimer: (fn) => timers.push(fn) })
  const quit = { called: 0 }
  const opened: string[] = []
  const copied: string[] = []
  const images: Uint8Array[] = []
  const fetched: string[] = []
  // Grammar downloads never reach the network: refused unless a test supplies a fake registry.
  const syntax = createSyntax({
    cacheDir: mkdtempSync(join(tmpdir(), "teletty-syntax-")),
    mode: () => prefs.prefs.syntax ?? config.chat.syntax,
    extended: opts.extended,
    fetch: async (url) => {
      fetched.push(url)
      if (opts.fetch) return opts.fetch(url)
      throw new Error("tests are offline")
    },
  })
  const setup = await testRender(
    () => (
      <Root
        store={store}
        ui={ui}
        config={config}
        prefs={prefs}
        keys={resolveBindings(config.keys).keys}
        warnings={opts.warnings ?? []}
        onQuit={() => quit.called++}
        onOpenUrl={(url) => opened.push(url) > 0}
        imageClipboard={async png => { images.push(png) }}
        readImageClipboard={opts.readImageClipboard}
        readClipboard={opts.readClipboard}
        attachDir={opts.attachDir}
        clipboard={(text) => copied.push(text) > 0}
        downloadsDir={opts.downloadsDir ?? "/nonexistent/teletty-test-downloads"}
        syntax={syntax}
      />
    ),
    { width: opts.width ?? 100, height: opts.height ?? 30, kittyKeyboard: opts.kittyKeyboard },
  )
  // Logged out: wait for the login screen instead of the chats.
  await setup.waitForFrame((f) => (opts.demo?.loggedOut ? f.includes("Telegram in your terminal") : f.includes("Note to self")))
  return { store, ui, prefs, saved, setup, timers, quit, demo, opened, copied, images, syntax, fetched }
}

/** Find the cell position of the first occurrence of `needle` in the frame, at or right of column `fromX`. */
export function locate(frame: string, needle: string, fromX = 0): { x: number; y: number } {
  const lines = frame.split("\n")
  for (let y = 0; y < lines.length; y++) {
    const x = lines[y]!.indexOf(needle, fromX)
    if (x >= 0) return { x, y }
  }
  throw new Error(`"${needle}" not on screen:\n${frame}`)
}