import { createDefaultOpenTuiKeymap } from "@opentui/keymap/opentui"
import { KeymapProvider, useBindings } from "@opentui/keymap/solid"
import { CliRenderEvents, type TerminalCapabilities } from "@opentui/core"
import { useRenderer, useTerminalDimensions } from "@opentui/solid"
import { createEffect, createSignal, on, onCleanup, onMount, Show } from "solid-js"
import type { Config } from "./config/config"
import { sameList } from "./state/reducer"
import { displayName } from "./state/selectors"
import { SIDEBAR_MAX, SIDEBAR_MIN, type PrefsStore } from "./state/prefs"
import type { AppStore } from "./state/store"
import type { UiStore } from "./state/ui"
import { AuthScreen } from "./ui/auth-screen"
import { ChatView } from "./ui/chat-view"
import type { AvatarDisplay } from "./ui/avatar"
import { HelpOverlay } from "./ui/help"
import { folderTabs } from "./ui/folder-tabs"
import { bindingsFor, type CommandName } from "./ui/keys"
import { OverlayHost } from "./ui/overlay-host"
import { ResizeHandle } from "./ui/resize-handle"
import { Sidebar } from "./ui/sidebar"
import { ThemeProvider, useTheme } from "./ui/theme"
import { ToastHost } from "./ui/toast-host"
import { WallpaperPicker } from "./ui/wallpaper-picker"
import type { Wallpaper } from "./ui/wallpapers"

export interface AppProps {
  store: AppStore
  ui: UiStore
  config: Config
  prefs: PrefsStore
  /** Built-in plus user wallpapers. */
  wallpapers: Wallpaper[]
  wallpaperDir: string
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
  const prefs = props.prefs.prefs

  // Sidebar width: never squeeze the chat below 40 columns.
  const maxSidebar = () => Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, dims().width - 40))
  const clampWidth = (w: number) => Math.max(SIDEBAR_MIN, Math.min(maxSidebar(), Math.round(w)))
  const sidebarWidth = () => clampWidth(prefs.sidebarWidth)
  const resizeSidebar = (w: number, persist = true) => props.prefs.update({ sidebarWidth: clampWidth(w) }, persist)
  const toggleSidebar = () => props.prefs.update({ sidebarVisible: !prefs.sidebarVisible })

  // Real photos need an image-capable terminal (kitty graphics or sixel, outside tmux); otherwise initials.
  const [caps, setCaps] = createSignal<TerminalCapabilities | null>(renderer.capabilities)
  const onCaps = (c: TerminalCapabilities) => setCaps(c)
  renderer.on(CliRenderEvents.CAPABILITIES, onCaps)
  onCleanup(() => renderer.off(CliRenderEvents.CAPABILITIES, onCaps))
  const avatars = (): AvatarDisplay => {
    const mode = props.config.chat.avatars
    if (mode !== "auto") return mode
    const c = caps()
    return c && (c.kitty_graphics || c.sixel) && c.multiplexer === "none" ? "photos" : "initials"
  }

  // Read marking pauses while the terminal window is in the background.
  const [windowFocused, setWindowFocused] = createSignal(true)
  const onFocus = () => setWindowFocused(true)
  const onBlur = () => setWindowFocused(false)
  renderer.on(CliRenderEvents.FOCUS, onFocus)
  renderer.on(CliRenderEvents.BLUR, onBlur)
  onCleanup(() => {
    renderer.off(CliRenderEvents.FOCUS, onFocus)
    renderer.off(CliRenderEvents.BLUR, onBlur)
  })

  // Narrow windows show one screen at a time: the chat list, or an open chat with "←" back.
  const narrow = () => dims().width < props.config.layout.narrowBreakpoint
  const [chatOpen, setChatOpen] = createSignal(false)
  const openChat = (chatId: number) => {
    void actions.selectChat(chatId)
    if (narrow()) setChatOpen(true)
  }
  const showingChat = () => narrow() && chatOpen()
  /** Esc / "←": leave the open chat (narrow), else leave the archive. */
  const canGoBack = () => showingChat() || store.view.list.kind === "archive"
  const back = () => {
    if (showingChat()) setChatOpen(false)
    else if (store.view.list.kind === "archive") actions.selectList({ kind: "main" })
  }
  const cycleFolder = (delta: number) => {
    const tabs = folderTabs(tg.folders)
    const i = tabs.findIndex((t) => sameList(t.list, store.view.list))
    const next = tabs[(Math.max(0, i) + delta + tabs.length) % tabs.length]
    if (next) actions.selectList(next.list)
  }

  const pickWallpaper = () => {
    if (ui.hasOverlay()) return
    if (prefs.messageLayout !== "bubbles") props.prefs.update({ messageLayout: "bubbles" })
    let close = () => {}
    const original = prefs.wallpaper
    let picked = false
    close = ui.openOverlay({
      placement: "center",
      title: "Wallpaper",
      width: 52,
      render: () => (
        <WallpaperPicker
          wallpapers={props.wallpapers}
          prefs={props.prefs}
          wallpaperDir={props.wallpaperDir}
          onDone={() => {
            picked = true
            close()
          }}
        />
      ),
      // Esc or click outside: undo the live preview.
      onClose: () => {
        if (!picked) props.prefs.update({ wallpaper: original }, false)
      },
    })
  }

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
    const names: CommandName[] = overlay ? ["app.quit", "overlay.close"] : ["app.quit", "app.help"]
    if (!overlay && tg.auth.kind === "ready") {
      names.push("chat.next", "chat.prev", "folder.next", "folder.prev", "chats.archive", "chats.archiveRow", "view.layout", "view.wallpaper")
      if (!narrow()) names.push("sidebar.toggle", "sidebar.wider", "sidebar.narrower")
      if (canGoBack()) names.push("chat.back")
      if (narrow() && !chatOpen() && store.view.selectedChatId !== undefined) names.push("chat.open")
    }
    return {
      commands: [
        { name: "app.quit", run: quit },
        { name: "app.help", run: openHelp },
        { name: "overlay.close", run: () => ui.closeOverlay() },
        { name: "chat.next", run: () => actions.moveSelection(1) },
        { name: "chat.prev", run: () => actions.moveSelection(-1) },
        { name: "sidebar.toggle", run: toggleSidebar },
        { name: "sidebar.wider", run: () => resizeSidebar(sidebarWidth() + 2) },
        { name: "sidebar.narrower", run: () => resizeSidebar(sidebarWidth() - 2) },
        { name: "view.layout", run: () => props.prefs.update({ messageLayout: prefs.messageLayout === "bubbles" ? "list" : "bubbles" }) },
        { name: "view.wallpaper", run: pickWallpaper },
        { name: "chat.back", run: back },
        { name: "chat.open", run: () => setChatOpen(true) },
        { name: "folder.next", run: () => cycleFolder(1) },
        { name: "folder.prev", run: () => cycleFolder(-1) },
        { name: "chats.archive", run: () => actions.selectList(store.view.list.kind === "archive" ? { kind: "main" } : { kind: "archive" }) },
        { name: "chats.archiveRow", run: () => props.prefs.update({ archive: prefs.archive === "expanded" ? "collapsed" : "expanded" }) },
      ],
      bindings: bindingsFor(props.keys, names),
    }
  })

  const account = () => (tg.meId !== undefined && tg.users[tg.meId] ? displayName(tg, { kind: "user", id: tg.meId }) : undefined)

  return (
    <box width={dims().width} height={dims().height} flexDirection="row" backgroundColor={theme().bg}>
      <Show when={tg.auth.kind === "ready"} fallback={<AuthScreen store={store} focused={!ui.hasOverlay()} />}>
        <Show when={narrow() ? !chatOpen() : prefs.sidebarVisible}>
          <Sidebar store={store} prefs={props.prefs} width={narrow() ? dims().width : sidebarWidth()} account={account()} avatars={avatars()} onOpen={openChat} />
          <Show when={!narrow()}>
            <ResizeHandle onResize={(x) => resizeSidebar(x, false)} onDone={() => resizeSidebar(sidebarWidth())} />
          </Show>
        </Show>
        <Show when={!narrow() || chatOpen()}>
          <ChatView
          width={narrow() ? dims().width : dims().width - (prefs.sidebarVisible ? sidebarWidth() + 1 : 0)}
          windowFocused={windowFocused()}
          onBack={narrow() ? () => setChatOpen(false) : undefined}
          store={store}
          prefs={props.prefs}
          wallpapers={props.wallpapers}
          focused={!ui.hasOverlay()}
          keys={props.keys}
          avatars={avatars()}
          onToggleSidebar={toggleSidebar}
          onPickWallpaper={pickWallpaper}
          />
        </Show>
      </Show>
      <OverlayHost ui={ui} />
      <ToastHost ui={ui} />
    </box>
  )
}
