import { render } from "@opentui/solid"
import { App } from "./app"
import { createAppStore } from "./state/store"
import { createSource } from "./telegram"

const source = createSource({ demo: process.argv.includes("--demo") })
const store = createAppStore(source)

await render(() => <App store={store} />, {
  exitOnCtrlC: false, // handled in App so we can close the Telegram connection cleanly
  onDestroy: () => {
    void source.close().finally(() => process.exit(0))
  },
})