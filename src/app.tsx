import { createDefaultOpenTuiKeymap } from "@opentui/keymap/opentui"
import { KeymapProvider, useBindings } from "@opentui/keymap/solid"
import { useRenderer, useTerminalDimensions } from "@opentui/solid"
import { createEffect, on, onMount, Show } from "solid-js"
import type { Config } from "./config/config"
import { displayName } from "./state/selectors"
import type { AppStore } from "./state/store"
import type { UiStore } from "./state/ui"
import { AuthScreen } from "./ui/auth-screen"
import { ChatView } from "./ui/chat-view"
import { HelpOverlay } from "./ui/help"
import { bindingsFor, type CommandName } from "./ui/keys"
import { OverlayHost } from "./ui/overlay-host"
import { Sidebar } from "./ui/sidebar"
import { ThemeProvider, useTheme } from "./ui/theme"
import { ToastHost } from "./ui/toast-host"

export interface AppProps {
  store: AppStore
  ui: UiStore
  config: Config
  keys: Record<CommandName, string[]>
  /** Startup problems (bad config, no keychain…) shown as toasts once the UI is up. */
  warnings: string[]
  /** Defaults to destroying the renderer. Tests pass a no-op. */
  onQuit?: () => void
}

/** Providers that need the renderer: keymap and theme. */
export function Root(props: AppProps) {
  const keymap = createDefaultOpenTuiKeymap(useRenderer())
  return (
    <KeymapProvider keymap={keymap}>
      <ThemeProvider config={props.config} onWarning={(w) => props.ui.toast("warning", w)}>
        <App {...props} />
      </ThemeProvider>
    </KeymapProvider>
  )
}

function App(props: AppProps) {
  const { store, ui } = props
  const { tg, actions } = store
  const renderer = useRenderer()
  const theme = useTheme()
  const dims = useTerminalDimensions()
  const quit = () => (props.onQuit ?? (() => renderer.destroy()))()

  onMount(() => {
    for (const w of props.warnings) ui.toast("warning", w)
    void actions.start()
  })

  // Errors from Telegram actions surface as toasts.
  createEffect(
    on(
      () => tg.errors.length,
      (n) => {
        if (n > 0) for (const e of actions.takeErrors()) ui.toast("error", e)
      },
    ),
  )

  const openHelp = () => {
    if (!ui.hasOverlay()) ui.openOverlay({ placement: "center", title: "Keyboard shortcuts", width: 56, render: () => <HelpOverlay keys={props.keys} /> })
  }

  // App-wide commands. Chat navigation is off while a dialog is open.
  useBindings(() => {
    const overlay = ui.hasOverlay()
    const names: CommandName[] = overlay ? ["app.quit", "overlay.close"] : ["app.quit", "app.help", "chat.next", "chat.prev"]
    return {
      commands: [
        { name: "app.quit", run: quit },
        { name: "app.help", run: openHelp },
        { name: "overlay.close", run: () => ui.closeOverlay() },
        { name: "chat.next", run: () => actions.moveSelection(1) },
        { name: "chat.prev", run: () => actions.moveSelection(-1) },
      ],
      bindings: bindingsFor(props.keys, names),
    }
  })

  const account = () => (tg.meId !== undefined && tg.users[tg.meId] ? displayName(tg, { kind: "user", id: tg.meId }) : undefined)

  return (
    <box width={dims().width} height={dims().height} flexDirection="row" backgroundColor={theme().bg}>
      <Show when={tg.auth.kind === "ready"} fallback={<AuthScreen state={tg.auth} connection={tg.connection} />}>
        <Sidebar store={store} width={Math.min(props.config.layout.chatListWidth, Math.floor(dims().width / 2))} account={account()} />
        <ChatView store={store} focused={!ui.hasOverlay()} keys={props.keys} />
      </Show>
      <OverlayHost ui={ui} />
      <ToastHost ui={ui} />
    </box>
  )
}
