import { testRender } from "@opentui/solid"
import { Root } from "../src/app"
import { defaultConfig, type Config } from "../src/config/config"
import { nullLogger } from "../src/log"
import { createPrefsStore, prefsFromConfig, type Prefs } from "../src/state/prefs"
import { createAppStore } from "../src/state/store"
import { createUiStore } from "../src/state/ui"
import { DemoService } from "../src/telegram/demo"
import { resolveBindings } from "../src/ui/keys"
import { builtinWallpapers } from "../src/ui/wallpapers"

export type Setup = Awaited<ReturnType<typeof testRender>>

/** Render the whole app on demo data. Timers for toasts are captured, not run. */
export async function renderApp(opts: { config?: Config; prefs?: Partial<Prefs>; warnings?: string[]; width?: number; height?: number } = {}) {
  const config = opts.config ?? defaultConfig()
  const saved: Prefs[] = []
  const prefs = createPrefsStore({ ...prefsFromConfig(config), ...opts.prefs }, (p) => saved.push(p))
  const store = createAppStore(new DemoService(), nullLogger)
  const timers: (() => void)[] = []
  const ui = createUiStore({ setTimer: (fn) => timers.push(fn) })
  const quit = { called: 0 }
  const setup = await testRender(
    () => (
      <Root
        store={store}
        ui={ui}
        config={config}
        prefs={prefs}
        wallpapers={builtinWallpapers}
        wallpaperDir="/tmp/teletty-test-wallpapers"
        keys={resolveBindings(config.keys).keys}
        warnings={opts.warnings ?? []}
        onQuit={() => quit.called++}
      />
    ),
    { width: opts.width ?? 100, height: opts.height ?? 30 },
  )
  await setup.waitForFrame((f) => f.includes("Note to self"))
  return { store, ui, prefs, saved, setup, timers, quit }
}

/** Find the cell position of the first occurrence of `needle` in the frame. */
export function locate(frame: string, needle: string): { x: number; y: number } {
  const lines = frame.split("\n")
  for (let y = 0; y < lines.length; y++) {
    const x = lines[y]!.indexOf(needle)
    if (x >= 0) return { x, y }
  }
  throw new Error(`"${needle}" not on screen:\n${frame}`)
}