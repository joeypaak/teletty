import { ReactionPicker } from "./ui/reaction-picker"
import { canVote, InteractionContext, PollChoices, QuickReactions, type Interactions } from "./ui/interactions"
import { MessageSearch } from "./ui/message-search"
import { StickerPicker, StickerSetSheet } from "./ui/sticker-picker"
import { layoutTable, registerLayoutFallbacks } from "./ui/key-layouts"
import { writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { basename, extname, join } from "node:path"
import { createDefaultOpenTuiKeymap } from "@opentui/keymap/opentui"
import { KeymapProvider, useBindings } from "@opentui/keymap/solid"
import { CliRenderEvents, type TerminalCapabilities } from "@opentui/core"
import { useRenderer, useTerminalDimensions } from "@opentui/solid"
import { createEffect, createMemo, createSignal, on, onCleanup, onMount, Show } from "solid-js"
import type { Config } from "./config/config"
import { createComposeStore } from "./state/compose"
import { findMessage, sameList } from "./state/reducer"
import { albumAt, canSendInChat, contentText, displayName, isSelfChat } from "./state/selectors"
import { SIDEBAR_COMPACT_WIDTH, SIDEBAR_MAX, SIDEBAR_MIN, SIDEBAR_SNAP, type PrefsStore } from "./state/prefs"
import type { AppStore } from "./state/store"
import type { UiStore } from "./state/ui"
import { AttachPicker } from "./ui/attach-picker"
import { inspectAttachment, MAX_ATTACHMENTS, parsePastedFilePaths } from "./ui/attachments"
import { AuthScreen } from "./ui/auth-screen"
import { ChatView } from "./ui/chat-view"
import type { AvatarDisplay } from "./ui/avatar"
import { helpWidth, HelpOverlay } from "./ui/help"
import { ChatPicker } from "./ui/chat-picker"
import { ChatPreview } from "./ui/chat-preview"
import { ProfileSheet } from "./ui/profile-sheet"
import { folderTabs } from "./ui/folder-tabs"
import { Menu, type MenuItem } from "./ui/menu"
import { RichTextActionsContext, SyntaxContext, type RichTextActions } from "./ui/rich-text"
import type { Syntax } from "./syntax/syntax"
import { copyPng, pastePng, readClipboard, type ClipboardContent } from "./ui/image-clipboard"
import { freeName, openExternal } from "./ui/open"
import { MediaViewer, viewable, viewerItems, type ViewerItem } from "./ui/media-viewer"
import { links, plainText } from "./telegram/text"
import type { BotCommand, Chat, ChatId, ChatProfile, Media, Message, MessageActions, StickerItem, UserId } from "./telegram/types"
import { bindingsFor, formatKey, type CommandName } from "./ui/keys"
import { OverlayHost } from "./ui/overlay-host"
import { ResizeHandle } from "./ui/resize-handle"
import { Settings } from "./ui/settings"
import { Sidebar } from "./ui/sidebar"
import { ThemeProvider, useTheme } from "./ui/theme"
import { ToastHost } from "./ui/toast-host"

export interface AppProps {
  store: AppStore
  ui: UiStore
  config: Config
  prefs: PrefsStore
  keys: Record<CommandName, string[]>
  /** Startup problems (bad config, no keychain…) shown as toasts once the UI is up. */
  warnings: string[]
  /** Defaults to destroying the renderer. Tests pass a no-op. */
  onQuit?: () => void
  /** Opens a URL in the browser; false if that failed. Defaults to the system opener. Tests record instead. */
  onOpenUrl?: (url: string) => boolean
  imageClipboard?: (png: Uint8Array) => Promise<void>
  readImageClipboard?: () => Promise<Uint8Array | null>
  readClipboard?: () => Promise<ClipboardContent | null>
  /** Initial folder for the Attach file picker. Defaults to the home directory. */
  attachDir?: string
  /** Puts text on the clipboard; false if the terminal refused. Defaults to OSC 52. */
  clipboard?: (text: string) => boolean
  /** Where "Save to Downloads" puts files. Defaults to ~/Downloads. */
  downloadsDir?: string
  /** Code-block highlighting (grammars and Extended downloads). */
  syntax: Syntax
}

/** Providers that need the renderer: keymap and theme. */
export function Root(props: AppProps) {
  const keymap = createDefaultOpenTuiKeymap(useRenderer())
  // Shortcuts keep working on Korean, Russian… layouts (physical key, else a character table).
  onCleanup(registerLayoutFallbacks(keymap, layoutTable(props.config.keyboard.layouts, props.config.keyboard.map)))
  return (
    <KeymapProvider keymap={keymap}>
      <ThemeProvider config={{ theme: props.prefs.prefs.theme ?? props.config.theme, themes: props.config.themes }} onWarning={(w) => props.ui.toast("warning", w)}>
        <SyntaxContext.Provider value={props.syntax}>
          <App {...props} />
        </SyntaxContext.Provider>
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
  const compose = createComposeStore()
  // Keep what's in the message box as a draft before leaving.
  const quit = () => {
    const chatId = store.view.selectedChatId
    const done = () => (props.onQuit ?? (() => renderer.destroy()))()
    if (chatId === undefined || compose.state.editing !== undefined) return done()
    void actions.saveDraft(chatId, compose.state.text, compose.state.replyTo, store.view.topicId).finally(done)
  }
  const prefs = props.prefs.prefs

  // Sidebar width: normal range 24..80 (never squeezing the chat below 40), snapping to 8 (avatars only) past the midpoint.
  const maxSidebar = () => Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, dims().width - 40))
  const clampWidth = (w: number) => {
    const rounded = Math.round(w)
    if (rounded <= SIDEBAR_SNAP) return SIDEBAR_COMPACT_WIDTH
    return Math.max(SIDEBAR_MIN, Math.min(maxSidebar(), rounded))
  }
  const sidebarWidth = () => clampWidth(prefs.sidebarWidth)
  const resizeSidebar = (w: number, persist = true) => props.prefs.update({ sidebarWidth: clampWidth(w) }, persist)
  const toggleSidebar = () => props.prefs.update({ sidebarVisible: !prefs.sidebarVisible })

  // Real photos need an image-capable terminal (kitty graphics or sixel, outside tmux); otherwise initials.
  const [caps, setCaps] = createSignal<TerminalCapabilities | null>(renderer.capabilities)
  const onCaps = (c: TerminalCapabilities) => setCaps(c)
  renderer.on(CliRenderEvents.CAPABILITIES, onCaps)
  onCleanup(() => renderer.off(CliRenderEvents.CAPABILITIES, onCaps))
  const inlineImages = () => (prefs.images ?? props.config.media.images) === "inline"
  const avatars = (): AvatarDisplay => {
    const mode = prefs.avatars ?? props.config.chat.avatars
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
  const jumpToLatest = () => {
    compose.select(undefined)
    void actions.jumpToLatest()
  }
  const openChat = (chatId: number) => {
    if (store.view.selectedChatId === chatId) {
      if (narrow() && !chatOpen()) setChatOpen(true)
      else jumpToLatest()
      return
    }
    void actions.selectChat(chatId)
    if (narrow()) setChatOpen(true)
  }
  const showingChat = () => narrow() && chatOpen()
  /** Esc / "←": leave the open chat (narrow), else leave the archive. */
  const canGoBack = () => store.view.topicId !== undefined || showingChat() || store.view.list.kind === "archive"
  const back = () => {
    if (store.view.topicId !== undefined) void actions.selectTopic()
    else if (showingChat()) setChatOpen(false)
    else if (store.view.list.kind === "archive") actions.selectList({ kind: "main" })
  }
  const cycleFolder = (delta: number) => {
    const tabs = folderTabs(tg.folders)
    const i = tabs.findIndex((t) => sameList(t.list, store.view.list))
    const next = tabs[(Math.max(0, i) + delta + tabs.length) % tabs.length]
    if (next) actions.selectList(next.list)
  }

  // --- Clipboard (OSC 52, so it works over SSH). Selecting text with the mouse copies it.
  const copy = (text: string, what = "Copied") => {
    let ok = false
    try {
      ok = props.clipboard ? props.clipboard(text) : renderer.copyToClipboardOSC52(text)
    } catch {
      ok = false
    }
    if (ok) ui.toast("success", what)
    else ui.toast("warning", "This terminal doesn't allow copying (OSC 52)")
  }
  const onSelection = (sel: { isDragging: boolean; getSelectedText(): string } | null) => {
    const text = sel && !sel.isDragging ? sel.getSelectedText() : ""
    if (text.trim()) copy(text)
  }
  renderer.on(CliRenderEvents.SELECTION, onSelection)
  onCleanup(() => renderer.off(CliRenderEvents.SELECTION, onSelection))

  // --- Messages: selection, actions, menus
  const openMessages = actions.activeMessages
  const selectedMessage = () => {
    const chatId = store.view.selectedChatId
    const id = compose.state.selected
    return chatId === undefined || id === undefined ? undefined : findMessage(tg, chatId, id)
  }
  /** Ctrl+↑ from nothing picks the newest message; Ctrl+↓ past the newest drops the selection. */
  const moveMessageSelection = (delta: number) => {
    const all = openMessages()
    const list = all.filter((_, i) => albumAt(all, i)?.length !== 0) // an album is one stop
    if (list.length === 0) return
    const i = list.findIndex((m) => m.id === compose.state.selected)
    const next = i < 0 ? (delta < 0 ? list.length - 1 : -1) : i + delta
    compose.select(next >= 0 && next < list.length ? list[next]!.id : undefined)
  }

  // --- Multi-select: picked messages, acted on together from the selection bar.
  /** A message and the rest of its album, which are picked together. */
  const albumIdsOf = (m: Message) => (m.albumId ? openMessages().filter((x) => x.albumId === m.albumId).map((x) => x.id) : [m.id])
  const togglePick = (m: Message) => {
    compose.pick(albumIdsOf(m))
    compose.select(m.albumId ? albumHead(m) : m.id)
  }
  /** Picked messages still in the chat, oldest first. */
  const pickedMessages = (): Message[] => {
    const chatId = store.view.selectedChatId
    if (chatId === undefined) return []
    return compose.pickedIds().flatMap((id) => findMessage(tg, chatId, id) ?? [])
  }
  /** Ctrl+Shift+↑/↓: pick the current message and the next one along. */
  const extendPick = (delta: number) => {
    const current = selectedMessage()
    if (current) compose.pick(albumIdsOf(current), true)
    moveMessageSelection(delta)
    const next = selectedMessage()
    if (next) compose.pick(albumIdsOf(next), true)
  }
  /** Run a bulk action only if every picked message allows it. */
  const allowed = async (ms: Message[], ok: (can: MessageActions) => boolean, what: string) => {
    const all = await Promise.all(ms.map((m) => actions.messageActions(m.chatId, m.id)))
    if (all.every((c) => c && ok(c))) return all as MessageActions[]
    ui.toast("warning", `Some of the selected messages can't be ${what}`)
    return undefined
  }
  const selection = {
    toggle: togglePick,
    cancel: () => compose.cancel(),
    async forward() {
      const ms = pickedMessages()
      if (ms.length && (await allowed(ms, (c) => c.canForward, "forwarded"))) forward(ms, () => compose.clearPicked())
    },
    copy() {
      const texts = pickedMessages().flatMap((m) => textOf(m)?.text || [])
      if (!texts.length) return void ui.toast("warning", "The selected messages have no text")
      copy(texts.join("\n\n"), texts.length > 1 ? `Copied ${texts.length} messages` : "Copied")
      compose.clearPicked()
    },
    async delete() {
      const ms = pickedMessages()
      if (!ms.length) return
      const all = await allowed(ms, (c) => c.canDeleteForAll || c.canDeleteForSelf, "deleted")
      if (!all) return
      const can = { canDeleteForAll: all.every((c) => c.canDeleteForAll), canDeleteForSelf: all.every((c) => c.canDeleteForSelf) }
      confirmDelete(ms, can, () => compose.clearPicked())
    },
  }

  const textOf = (m: Message) => contentText(m.content)
  const mediaOf = (m: Message): Media | undefined => (m.content.kind === "media" ? m.content.media : undefined)

  // --- Media: photos and videos in the pop-up viewer; files with the system's app; saving a copy
  const openExternally = async (media: Media) => {
    const file = await actions.fetchFile(media.file.id)
    if (file?.path) open(file.path)
  }
  type OpenMediaOpts = {
    stack?: boolean
    onShowInChat?: () => void
    /** What ←/→ go through, oldest first; defaults to the open chat's loaded history. */
    items?: () => ViewerItem[]
  }
  const openViewer = (m: Message, media: Media, opts?: OpenMediaOpts) => {
    if (!opts?.stack && ui.hasOverlay()) return
    let close = () => {}
    close = ui.openOverlay({
      placement: "center",
      width: dims().width - 4,
      render: () => (
        <MediaViewer
          store={store}
          items={opts?.items ?? (() => viewerItems(openMessages()))}
          start={{ message: m, media }}
          width={dims().width - 10}
          height={dims().height - 4}
          keys={props.keys}
          onExternal={(i) => void openExternally(i.media)}
          onCopy={(i) => { if (i.message) void copyImage(i.message) }}
          onSave={(i) => void saveMedia(i.message?.date ?? i.date ?? Math.floor(Date.now() / 1000), i.media)}
          onShow={(i) => {
            close()
            opts?.onShowInChat?.()
            const msg = i.message
            if (!msg) return
            if (findMessage(tg, msg.chatId, msg.id)) compose.select(albumHead(msg))
            else void (async () => {
              if (msg.chatId !== store.view.selectedChatId) await actions.selectChat(msg.chatId)
              await jumpTo(msg.chatId, msg.id)
            })()
          }}
          onClose={() => close()}
        />
      ),
    })
  }
  /** Go to a replied-to message: load older history until it's there, then select it (which scrolls to it). */
  const jumpTo = async (chatId: number, messageId: number) => {
    if (chatId !== store.view.selectedChatId) return ui.toast("info", "The original message is in another chat")
    if (await actions.loadUntil(chatId, messageId)) {
      const m = findMessage(tg, chatId, messageId)
      compose.select(m ? albumHead(m) : messageId)
    } else ui.toast("info", "The original message was deleted or is too far back")
  }

  /** The message an album is drawn (and selected) at: its first. Others are themselves. */
  const albumHead = (m: Message) => {
    const list = tg.messages[m.chatId] ?? []
    let i = list.findIndex((x) => x.id === m.id)
    while (i > 0 && m.albumId && list[i - 1]!.albumId === m.albumId) i--
    return list[i]?.id ?? m.id
  }

  /** Click or Alt+O: photos and videos in the viewer (when pictures are on), anything else in its app. */
  const openMedia = (m: Message, media: Media, opts?: OpenMediaOpts) => {
    if (inlineImages() && viewable(media)) openViewer(m, media, opts)
    else void openExternally(media)
  }
  const imageFile = (m: Message) => {
    const c = m.content
    if (c.kind === "sticker" && c.sticker?.format === "webp") return c.sticker.file
    if (c.kind !== "media") return
    const media = c.media
    if (media.kind === "photo" || (media.kind === "document" && /^image\/(png|jpeg|webp|avif|heic)$/i.test(media.mimeType ?? ""))) return media.file
  }

  const copyImageFile = async (fileId: number) => {
    const file = await actions.fetchFile(fileId)
    if (!file?.path) return
    try {
      const png = await new Bun.Image(Bun.file(file.path), { maxPixels: 40_000_000 }).png().bytes()
      await (props.imageClipboard ?? copyPng)(png)
      ui.toast("success", "Image copied")
    } catch (error) {
      ui.toast("error", error instanceof Error ? error.message : "Couldn't copy image")
    }
  }

  const copyImage = async (m: Message, can?: MessageActions) => {
    const image = imageFile(m)
    if (!image) return
    const permissions = can ?? await actions.messageActions(m.chatId, m.id)
    if (!permissions?.canSave) {
      ui.toast("error", permissions ? "This image is protected" : "Couldn't check image permissions")
      return
    }
    await copyImageFile(image.id)
  }

  const saveMedia = async (date: number, media: Media) => {
    const file = await actions.fetchFile(media.file.id)
    if (!file?.path) return
    const dir = props.downloadsDir ?? join(homedir(), "Downloads")
    const stamp = new Date(date * 1000).toISOString().slice(0, 19).replace("T", "_").replaceAll(":", "-")
    const name = media.fileName || `${media.kind === "voice" ? "voice" : media.kind}_${stamp}${extname(file.path)}`
    try {
      const dest = freeName(dir, name)
      await Bun.write(dest, Bun.file(file.path))
      ui.toast("success", `Saved to ${basename(dir)} as ${basename(dest)}`)
    } catch (e) {
      ui.toast("error", `Couldn't save: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const openProfilePhotos = (profile: ChatProfile, startIndex = 0) => {
    const photos = profile.photos
    if (!photos?.length) return
    const list: ViewerItem[] = photos.map((p) => ({
      key: `profile:${p.id}`,
      media: p.media,
      title: profile.title,
      date: p.addedDate || undefined,
    }))
    const start = list[startIndex] ?? list[0]!
    if (!inlineImages()) {
      void openExternally(start.media)
      return
    }
    let close = () => {}
    close = ui.openOverlay({
      placement: "center",
      width: dims().width - 4,
      render: () => (
        <MediaViewer
          store={store}
          items={() => list}
          start={start}
          width={dims().width - 10}
          height={dims().height - 4}
          keys={props.keys}
          onExternal={(i) => void openExternally(i.media)}
          onCopy={(i) => void copyImageFile(i.media.file.id)}
          onSave={(i) => void saveMedia(i.date ?? Math.floor(Date.now() / 1000), i.media)}
          onClose={() => close()}
        />
      ),
    })
  }

  const startEdit = (m: Message) => {
    const t = textOf(m)
    if (t) compose.edit(m.id, actions.toMarkdown(t))
  }
  const editLast = async () => {
    const mine = [...openMessages()].reverse().find((m) => m.outgoing && !m.pending && !m.failed && m.content.kind === "text")
    if (!mine) return
    const can = await actions.messageActions(mine.chatId, mine.id)
    if (can?.canEdit) startEdit(mine)
  }

  /** Ask how to delete one message or several (from the same chat); `done` runs once they're deleted. */
  const confirmDelete = (target: Message | Message[], can: Pick<MessageActions, "canDeleteForAll" | "canDeleteForSelf">, done?: () => void) => {
    const ms = Array.isArray(target) ? target : [target]
    const chatId = ms[0]!.chatId
    const ids = ms.map((m) => m.id)
    const remove = (forEveryone: boolean) => {
      void actions.deleteMessages(chatId, ids, forEveryone)
      done?.()
    }
    const items: MenuItem[] = []
    if (can.canDeleteForAll) items.push({ label: "Delete for everyone", danger: true, run: () => remove(true) })
    if (can.canDeleteForSelf) items.push({ label: can.canDeleteForAll ? "Delete just for me" : "Delete for me", danger: !can.canDeleteForAll, run: () => remove(false) })
    items.push({ label: "Cancel", run: () => {} })
    let close = () => {}
    close = ui.openOverlay({ placement: "center", title: ms.length > 1 ? `Delete ${ms.length} messages?` : "Delete message?", width: 40, render: () => <Menu items={items} onClose={() => close()} /> })
  }

  /** Forward one message or several (from the same chat, oldest first); `done` runs once a chat is picked. */
  const forward = (target: Message | Message[], done?: () => void) => {
    const ms = Array.isArray(target) ? target : [target]
    const from = ms[0]!.chatId
    let close = () => {}
    close = ui.openOverlay({
      placement: "center",
      title: "Forward to…",
      width: 50,
      render: () => (
        <ChatPicker
          store={store}
          avatars={avatars()}
          width={44}
          placeholder="Search for a chat"
          onPick={(to) => {
            close()
            done?.()
            void actions.forwardMessages(from, ms.map((m) => m.id), to).then(() => ui.toast("success", `Forwarded ${ms.length > 1 ? `${ms.length} messages ` : ""}to ${tg.chats[to]?.title ?? "chat"}`))
          }}
        />
      ),
    })
  }

  const interactions: Interactions = {
    react: actions.react,
    vote: actions.vote,
    async button(m, button) {
      const link = (url: string) => {
        if (/^https?:\/\/[^\s]+$/i.test(url)) textActions.openLink(url, true)
        else ui.toast("info", "This type of bot link isn't supported")
      }
      if (button.kind === "url") return link(button.url)
      if (button.kind !== "callback") return ui.toast("info", "This bot action isn't supported")
      const answer = await actions.callback(m, button.data)
      if (!answer || store.view.selectedChatId !== m.chatId) return
      if (answer.url) link(answer.url)
      else if (answer.alert && answer.text) ui.openOverlay({
        title: "Bot reply", placement: "center", render: () => <text fg={theme().text}>{answer.text}</text>,
      })
      else ui.toast("info", answer.text || "Sent to bot")
    },
  }

  const findMessages = (global: boolean) => {
    const chatId = global ? undefined : store.view.selectedChatId
    let close = () => {}
    close = ui.openOverlay({
      title: "Search messages",
      placement: "center", width: 78,
      render: () => <MessageSearch keys={props.keys} store={store} chatId={chatId} pick={async m => {
        close()
        if (narrow()) setChatOpen(true)
        await actions.selectChat(m.chatId)
        if (store.view.selectedChatId !== m.chatId) return
        if (tg.chats[m.chatId]?.isForum && m.topicId !== store.view.topicId) await actions.selectTopic(m.topicId)
        await jumpTo(m.chatId, m.id)
      }} />,
    })
  }

  const pickReaction = (m: Message, emojis: string[]) => {
    let close = () => {}
    close = ui.openOverlay({
      placement: "center", title: "Reactions", width: 45,
      render: () => (
        <ReactionPicker
          emojis={emojis}
          chosen={m.reactions?.filter(r => r.chosen).map(r => r.emoji) ?? []}
          choose={emoji => { close(); void actions.react(m, emoji) }}
        />
      ),
    })
  }
  const messageItems = (m: Message, can: MessageActions | undefined): MenuItem[] => {
    const t = textOf(m)
    const url = t ? links(t)[0] : undefined
    const media = mediaOf(m)
    const items: MenuItem[] = []
    if (can?.canSave && imageFile(m)) items.push({ label: "Copy image", run: () => void copyImage(m, can) })
    if (media) {
      const f = tg.files[media.file.id]
      if (f?.downloading) items.push({ label: "Cancel download", run: () => void actions.cancelDownload(media.file.id) })
      else {
        const inViewer = inlineImages() && viewable(media)
        items.push({ label: inViewer ? "View" : "Open", hint: "Alt+O", run: () => openMedia(m, media) })
        if (inViewer) items.push({ label: "Open in another app", run: () => void openExternally(media) })
      }
      items.push({ label: "Save to Downloads", run: () => void saveMedia(m.date, media) })
    }
    if (can?.canReply ?? true) items.push({ label: "Reply", hint: "Alt+R", run: () => compose.reply(m.id) })
    if (can?.canEdit) items.push({ label: "Edit", hint: "Alt+E", run: () => startEdit(m) })
    if (m.replyTo) {
      const r = m.replyTo
      items.push({ label: "Go to the original", run: () => void jumpTo(r.chatId, r.messageId) })
    }
    if (t?.text) items.push({ label: "Copy text", hint: "Alt+C", run: () => copy(plainText({ ...t, entities: [] })) })
    const spoilers = (t && t.entities.some((e) => e.type.kind === "spoiler")) || media?.spoiler
    if (spoilers && !compose.state.revealed[m.id]) items.push({ label: "Reveal spoilers", run: () => compose.reveal(m.id) })
    if (url) {
      items.push({ label: "Open link", run: () => open(url) })
      items.push({ label: "Copy link", run: () => copy(url, "Link copied") })
    }
    const content = m.content
    if (content.kind === "poll" && canVote(content.poll)) items.push({
      label: "Vote…", run: () => {
        let close = () => {}
        close = ui.openOverlay({ placement: "center", title: "Vote", render: () =>
          <PollChoices poll={content.poll} submit={ids => void actions.vote(m, ids)} close={() => close()} /> })
      },
    })
    for (const button of m.buttons?.flat() ?? []) if (button.kind !== "unsupported") {
      items.push({ label: `Bot: ${button.text}`, run: () => interactions.button(m, button) })
    }
    if (can?.canGetLink)
      items.push({
        label: "Copy link to message",
        run: () =>
          void actions.messageLink(m.chatId, m.id).then((link) => {
            if (link) copy(link, "Link copied")
          }),
      })
    if (can?.canForward) items.push({ label: "Forward", hint: "Alt+F", run: () => forward(m) })
    const picked = !!compose.state.picked[m.id]
    items.push({ label: picked ? "Unselect" : "Select", hint: props.keys["message.pick"][0] && formatKey(props.keys["message.pick"][0]), run: () => togglePick(m) })
    if (can && (can.canDeleteForAll || can.canDeleteForSelf)) items.push({ label: "Delete", hint: "Del", danger: true, run: () => confirmDelete(m, can) })
    return items
  }

  /** TDLib attaches album reactions to the album's first message; tiles 2+ render no separate chip row. */
  const reactionTarget = (m: Message): Message => {
    if (!m.albumId) return m
    return tg.messages[m.chatId]?.find((x) => x.albumId === m.albumId) ?? m
  }

  /** The message menu, at the mouse (right-click) or centered (keyboard). */
  /** The open message menu: its message, and how deep it sits in the overlay stack. Its shortcuts act on that message. */
  const [messageMenu, setMessageMenu] = createSignal<{ m: Message; close: () => void; depth: number }>()
  /** The message menu is the dialog on top (not covered by a picker it opened). */
  const messageMenuOnTop = () => {
    const menu = messageMenu()
    return menu && ui.overlays().length === menu.depth ? menu : undefined
  }
  /** Close the message menu and return its message, if a shortcut was pressed in it. */
  const takeMenuMessage = (): Message | undefined => {
    const menu = messageMenuOnTop()
    if (!menu) return undefined
    menu.close()
    return menu.m
  }

  const openMessageMenu = async (m: Message, at?: { x: number; y: number }) => {
    if (ui.hasOverlay()) return
    // Right-click highlights the message only while its menu is open; a keyboard selection stays.
    const wasSelected = compose.state.selected === m.id
    const release = () => {
      if (!wasSelected && compose.state.selected === m.id) compose.select(undefined)
    }
    compose.select(m.id)
    const target = reactionTarget(m)
    const [can, available] = await Promise.all([actions.messageActions(m.chatId, m.id), actions.reactions(target)])
    if (ui.hasOverlay() || store.view.selectedChatId !== m.chatId || compose.state.selected !== m.id) return release()
    const emojis = [...new Set([...available, ...(target.reactions ?? []).filter(r => r.chosen).map(r => r.emoji)])]
    const items = messageItems(m, can)
    if (m.content.kind === "sticker" && m.content.sticker) {
      const sticker = m.content.sticker
      const favorite = (await actions.stickerPanel())?.favorites.some((f) => f.file.id === sticker.file.id)
      if (ui.hasOverlay() || compose.state.selected !== m.id) return release()
      if (favorite !== undefined) items.push({ label: favorite ? "Remove from favorites" : "Add to favorites", run: () => void actions.setFavoriteSticker(sticker, !favorite).then((ok) => { if (ok) ui.toast("success", favorite ? "Removed from favorites" : "Added to favorites") }) })
      if (sticker.setId) {
        const setId = sticker.setId
        items.push({ label: "View sticker set", run: () => openStickerSet(setId) })
      }
    }
    if (emojis.length) items.push({ label: "React…", run: () => pickReaction(target, emojis) })
    let close = () => {}
    close = ui.openOverlay({
      placement: at ?? "center",
      title: at ? undefined : "Message",
      width: 34,
      onClose: () => {
        setMessageMenu(undefined)
        release()
      },
      render: () => (
        <box>
          <QuickReactions emojis={emojis} choose={emoji => { close(); void actions.react(target, emoji) }} more={() => { close(); pickReaction(target, emojis) }} />
          <Menu items={items} width={at ? 30 : undefined} onClose={() => close()} />
        </box>
      ),
    })
    setMessageMenu({ m, close, depth: ui.overlays().length })
  }

  /** Run on the message whose menu is open (closing it), else the selected message. */
  const withSelected = (fn: (m: Message, can: MessageActions | undefined) => void) => async () => {
    const m = takeMenuMessage() ?? selectedMessage()
    if (m) fn(m, await actions.messageActions(m.chatId, m.id))
  }

  // --- Search box at the top of the chat list. Focus moves between it and the message box.
  const [searchFocused, setSearchFocused] = createSignal(false)
  const [searchQuery, setSearchQuery] = createSignal("")
  const sidebarShown = () => (narrow() ? !chatOpen() : prefs.sidebarVisible)
  const sidebarCompact = () => !narrow() && sidebarWidth() < SIDEBAR_MIN
  const endSearch = () => {
    setSearchQuery("")
    setSearchFocused(false)
  }
  createEffect(() => {
    if (sidebarCompact() && searchFocused()) endSearch()
  })
  /** Ctrl+K: the search box when the chat list is on screen, else the search dialog. */
  const focusSearch = () => {
    if (narrow() && chatOpen()) setChatOpen(false)
    if (!sidebarShown() || sidebarCompact()) return openSearch()
    setSearchFocused(true)
  }

  // --- Clicks inside message text
  const open = (url: string) => {
    if (!(props.onOpenUrl ?? openExternal)(url)) ui.toast("warning", "Couldn't open the link")
  }
  const textActions: RichTextActions = {
    copyCode: (code) => copy(code, "Code copied"),
    openLink(url, hidden) {
      if (!hidden) return open(url)
      // The text doesn't show where the link goes: show the address first (like Telegram).
      if (ui.hasOverlay()) return
      let close = () => {}
      close = ui.openOverlay({
        placement: "center",
        title: "Open this link?",
        width: Math.min(70, Math.max(40, url.length + 8)),
        render: () => (
          <box flexDirection="column" gap={1}>
            <text fg={theme().link} wrapMode="char">
              {url}
            </text>
            <Menu
              items={[
                { label: "Open", run: () => open(url) },
                { label: "Copy link", run: () => copy(url, "Link copied") },
                { label: "Cancel", run: () => {} },
              ]}
              onClose={() => close()}
            />
          </box>
        ),
      })
    },
  }

  const openSearch = () => {
    if (ui.hasOverlay()) return
    let close = () => {}
    close = ui.openOverlay({
      placement: "center",
      title: "Search",
      width: 56,
      render: () => (
        <ChatPicker
          store={store}
          avatars={avatars()}
          width={50}
          placeholder="Chats, people, @usernames"
          onPick={(chatId) => {
            close()
            openChat(chatId)
          }}
        />
      ),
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

  // Leaving the logged-in state clears transient composer/search/overlay UI.
  createEffect(
    on(
      () => tg.auth.kind === "ready",
      (ready, wasReady) => {
        if (wasReady && !ready) {
          compose.reset("")
          endSearch()
          setChatOpen(false)
          while (ui.hasOverlay()) ui.closeOverlay()
        }
      },
    ),
  )

  const openSettings = () => {
    if (ui.hasOverlay()) return
    let close = () => {}
    close = ui.openOverlay({
      title: "Settings", placement: "center", width: 54,
      onClose: () => { if (!sidebarShown()) endSearch() },
      render: () => (
        <Settings
          config={props.config}
          store={props.prefs}
          ui={ui}
          onLogOut={() => { close(); void actions.logOut() }}
          shortcuts={{ open: () => openHelp({ fromSettings: true }), hint: props.keys["app.help"][0] && formatKey(props.keys["app.help"][0]) }}
        />
      ),
    })
  }

  /** The keyboard shortcuts list: F1 or /help, or stacked over Settings (Esc or "← Settings" goes back). */
  const openHelp = (opts?: { fromSettings?: boolean }) => {
    if (ui.hasOverlay() && !opts?.fromSettings) return
    let close = () => {}
    close = ui.openOverlay({
      placement: "center",
      title: "Keyboard shortcuts",
      width: helpWidth(dims().width),
      render: () => (
        <box gap={1}>
          <Show when={opts?.fromSettings}>
            <text fg={theme().accent} onMouseDown={() => close()}>
              ← Settings
            </text>
          </Show>
          <HelpOverlay keys={props.keys} reserve={opts?.fromSettings ? 2 : 0} />
        </box>
      ),
    })
  }

  // Only complete the first word of a new message. Esc restores literal input.
  const [dismissedSlash, setDismissedSlash] = createSignal(false)
  const slashQuery = () => compose.state.editing === undefined && /^\/[\w@]*$/.test(compose.state.text)
    ? compose.state.text.toLowerCase() : ""
  const slashChat = createMemo(() => slashQuery() ? store.view.selectedChatId : undefined)
  const [bots, setBots] = createSignal<BotCommand[]>([])
  createEffect(on(slashChat, id => {
    setDismissedSlash(false)
    setBots([])
    if (id === undefined) return
    let active = true
    onCleanup(() => { active = false })
    void actions.botCommands(id).then(commands => { if (active) setBots(commands) })
  }))
  const toggleLayout = () => props.prefs.update({ messageLayout: prefs.messageLayout === "bubbles" ? "list" : "bubbles" })
  const [lastAttachDir, setLastAttachDir] = createSignal(props.attachDir ?? homedir())

  const stageFile = async (path: string): Promise<boolean> => {
    if (compose.state.attachments.length >= MAX_ATTACHMENTS) {
      ui.toast("warning", `At most ${MAX_ATTACHMENTS} attachments per message`)
      return false
    }
    const res = await inspectAttachment(path)
    if (!res.ok) {
      ui.toast("warning", res.error)
      return false
    }
    compose.attach(res.attachment)
    return true
  }

  const stageFiles = async (paths: string[]) => {
    for (const path of paths) {
      if (compose.state.attachments.length >= MAX_ATTACHMENTS) {
        ui.toast("warning", `At most ${MAX_ATTACHMENTS} attachments per message`)
        return
      }
      await stageFile(path)
    }
  }

  const stageClipboardPng = async (png: Uint8Array) => {
    if (compose.state.attachments.length >= MAX_ATTACHMENTS) {
      ui.toast("warning", `At most ${MAX_ATTACHMENTS} attachments per message`)
      return
    }
    const path = join(tmpdir(), `teletty-paste-${Date.now()}.png`)
    writeFileSync(path, png)
    await stageFile(path)
  }

  const canSendCurrent = () => {
    const chatId = store.view.selectedChatId
    if (chatId === undefined) return false
    const chat = tg.chats[chatId]
    if (!canSendInChat(tg, chat)) return false
    if (chat?.isForum && (!store.view.topicId || tg.topics[chatId]?.find((t) => t.id === store.view.topicId)?.closed)) return false
    return true
  }

  const pasteClipboardImage = async () => {
    if (!canSendCurrent()) return
    if (compose.state.attachments.length >= MAX_ATTACHMENTS) {
      ui.toast("warning", `At most ${MAX_ATTACHMENTS} attachments per message`)
      return
    }
    try {
      const png = await (props.readImageClipboard ?? pastePng)()
      if (!png || png.length === 0) {
        ui.toast("warning", "No image on the clipboard")
        return
      }
      await stageClipboardPng(png)
    } catch (e) {
      ui.toast("error", e instanceof Error ? e.message : "Couldn't read image from clipboard")
    }
  }

  const readSystemClipboard = async (): Promise<ClipboardContent | null> => {
    if (props.readClipboard) return props.readClipboard()
    if (props.readImageClipboard) {
      const png = await props.readImageClipboard()
      return png && png.length > 0 ? { kind: "image", png } : null
    }
    return readClipboard()
  }

  const pasteFromClipboard = async (opts?: { attachmentOnly?: boolean }) => {
    if (!canSendCurrent()) return
    try {
      const item = await readSystemClipboard()
      if (!item) {
        if (!opts?.attachmentOnly) ui.toast("warning", "Clipboard is empty")
        return
      }
      if (item.kind === "files") {
        await stageFiles(item.paths)
        return
      }
      if (item.kind === "image") {
        await stageClipboardPng(item.png)
        return
      }
      const paths = parsePastedFilePaths(item.text)
      if (paths.length > 0) {
        await stageFiles(paths)
      } else if (!opts?.attachmentOnly && item.text) {
        compose.insertText(item.text)
      }
    } catch (e) {
      ui.toast("error", e instanceof Error ? e.message : "Couldn't read from clipboard")
    }
  }

  const openComposerMenu = (at: { x: number; y: number }) => {
    if (ui.hasOverlay() || !canSendCurrent()) return
    const pasteKey = props.keys["message.paste"][0]
    const attachKey = props.keys["message.attach"][0]
    const items: MenuItem[] = [
      { label: "Paste", hint: pasteKey ? formatKey(pasteKey) : undefined, run: () => void pasteFromClipboard() },
      { label: "Attach file…", hint: attachKey ? formatKey(attachKey) : undefined, run: openAttach },
    ]
    if (compose.state.attachments.length > 0) {
      items.push({ label: "Clear attachments", run: () => compose.clearAttachments() })
    }
    let close = () => {}
    close = ui.openOverlay({
      placement: at,
      width: 28,
      render: () => <Menu items={items} width={24} onClose={() => close()} />,
    })
  }

  const openProfile = (opts: { chatId?: ChatId; userId?: UserId }) => {
    let close = () => {}
    const width = Math.min(54, dims().width - 4)
    close = ui.openOverlay({
      placement: "center",
      title: "Info",
      width,
      render: () => (
        <ProfileSheet
          chatId={opts.chatId}
          userId={opts.userId}
          store={store}
          ui={ui}
          avatars={avatars()}
          images={inlineImages()}
          width={width - 4}
          onSearch={
            opts.chatId !== undefined
              ? () => {
                  close()
                  findMessages(false)
                }
              : undefined
          }
          onCopy={(text, label) => copy(text, label)}
          onOpenUser={(uid) => {
            close()
            openProfile({ userId: uid })
          }}
          onOpenMedia={(m, media, shared) => {
            // ←/→ go through the chat's shared media (newest first from Telegram), not just the loaded page.
            const items = shared ? viewerItems([...shared].reverse()) : undefined
            openMedia(m, media, { stack: true, onShowInChat: close, items: items && (() => items) })
          }}
          onOpenProfilePhotos={(profile, startIndex) => openProfilePhotos(profile, startIndex)}
          onOpenLink={(url) => open(url)}
          onJump={(cid, id) => {
            close()
            void jumpTo(cid, id)
          }}
          onLeave={
            opts.chatId !== undefined
              ? () => {
                  close()
                  void actions.leaveChat(opts.chatId!)
                }
              : undefined
          }
        />
      ),
    })
  }

  const openChatPreview = (chat: Chat) => {
    if (ui.hasOverlay()) return
    let close = () => {}
    const width = Math.min(84, dims().width - 4)
    close = ui.openOverlay({
      placement: "center",
      title: "Preview",
      width,
      render: () => (
        <ChatPreview
          chat={chat}
          store={store}
          avatars={avatars()}
          bubbles={prefs.messageLayout === "bubbles"}
          images={inlineImages()}
          width={width - 4}
          onOpen={() => {
            close()
            setSearchFocused(false)
            openChat(chat.id)
          }}
          onMarkRead={() => void actions.markChatRead(chat.id, true)}
        />
      ),
    })
  }

  const openChatMenu = (chat: Chat, at?: { x: number; y: number }) => {
    if (ui.hasOverlay()) return
    const list = store.view.list
    const pos = chat.positions.find((p) => sameList(p.list, list))
    const isPinned = !!pos?.isPinned
    const isArchived = chat.positions.some((p) => p.list.kind === "archive")
    const isUnread = chat.unreadCount > 0 || !!chat.markedUnread
    const isSelf = isSelfChat(tg, chat)

    const items: MenuItem[] = [
      { label: "Preview", run: () => openChatPreview(chat) },
      { label: "Info", run: () => openProfile({ chatId: chat.id }) },
    ]
    if (chat.id !== store.view.selectedChatId) {
      items.push({
        label: "Open chat",
        run: () => {
          setSearchFocused(false)
          openChat(chat.id)
        },
      })
    }
    items.push({ label: isPinned ? "Unpin" : "Pin", run: () => void actions.pinChat(chat.id, list, !isPinned) })
    items.push({ label: isUnread ? "Mark as read" : "Mark as unread", run: () => void actions.markChatRead(chat.id, isUnread) })
    if (!isSelf) {
      items.push({ label: chat.muted ? "Unmute" : "Mute", run: () => void actions.muteChat(chat.id, !chat.muted) })
      items.push({ label: isArchived ? "Unarchive" : "Archive", run: () => void actions.archiveChat(chat.id, !isArchived) })
    }

    let close = () => {}
    close = ui.openOverlay({
      placement: at ?? "center",
      title: at ? undefined : chat.title,
      width: 30,
      render: () => <Menu items={items} onClose={() => close()} />,
    })
  }

  const openAttach = () => {
    if (ui.hasOverlay() || !canSendCurrent()) return
    let close = () => {}
    const width = Math.min(60, dims().width - 4)
    close = ui.openOverlay({
      placement: "center",
      title: "Attach file",
      width,
      render: () => (
        <AttachPicker
          initialDir={lastAttachDir()}
          width={width - 4}
          onPick={(path, dir) => {
            setLastAttachDir(dir)
            close()
            void stageFile(path)
          }}
          onPasteImage={() => {
            close()
            void pasteClipboardImage()
          }}
        />
      ),
    })
  }

  // --- Stickers: the panel (Alt+T, "☺ Sticker", /sticker) and a single set's sheet.
  const stickerOverlays: (() => void)[] = []
  const closeStickerOverlays = () => {
    for (const close of stickerOverlays.splice(0).reverse()) close()
  }
  /** A dialog as large as the screen allows, up to 76 × 34. Returns its content size. */
  const stickerDialog = () => {
    const width = Math.min(76, dims().width - 4)
    return { width, content: { width: width - 6, height: Math.min(34, dims().height - 6) } }
  }
  const sendSticker = (sticker: StickerItem) => {
    closeStickerOverlays()
    if (!canSendCurrent()) return
    const replyTo = compose.state.editing === undefined ? compose.state.replyTo : undefined
    if (replyTo !== undefined) compose.clearReply()
    void actions.sendSticker(sticker, replyTo)
  }
  const openStickerSet = (setId: string, changed?: () => void) => {
    const { width, content } = stickerDialog()
    let close = () => {}
    close = ui.openOverlay({
      placement: "center",
      title: "Sticker set",
      width,
      onClose: () => {
        const i = stickerOverlays.indexOf(close)
        if (i >= 0) stickerOverlays.splice(i, 1)
      },
      render: () => (
        <StickerSetSheet store={store} setId={setId} images={inlineImages()} width={content.width} height={content.height} canSend={canSendCurrent()} onSend={sendSticker} onChanged={changed} />
      ),
    })
    stickerOverlays.push(close)
  }
  const openStickers = () => {
    if (ui.hasOverlay() || !canSendCurrent()) return
    const { width, content } = stickerDialog()
    let close = () => {}
    close = ui.openOverlay({
      placement: "center",
      title: "Stickers",
      width,
      onClose: () => {
        const i = stickerOverlays.indexOf(close)
        if (i >= 0) stickerOverlays.splice(i, 1)
      },
      render: () => (
        <StickerPicker
          store={store}
          images={inlineImages()}
          width={content.width}
          height={content.height}
          menuKeys={props.keys["message.menu"]}
          nextKeys={props.keys["stickers.nextSet"]}
          prevKeys={props.keys["stickers.prevSet"]}
          onSend={sendSticker}
          onViewSet={openStickerSet}
        />
      ),
    })
    stickerOverlays.push(close)
  }

  const localCommands: MenuItem[] = [
    { label: "/settings", hint: "Settings", run: openSettings },
    { label: "/help", hint: "Keyboard shortcuts", run: () => openHelp() },
    { label: "/find", hint: "Find in chat", run: () => findMessages(false) },
    { label: "/search", hint: "Search all messages", run: () => findMessages(true) },
    { label: "/attach", hint: "Attach photo, video or file", run: openAttach },
    { label: "/sticker", hint: "Send a sticker", run: openStickers },
    { label: "/paste", hint: "Paste clipboard image", run: () => void pasteClipboardImage() },
    { label: "/info", hint: "Chat info / profile", run: () => { if (store.view.selectedChatId !== undefined) openProfile({ chatId: store.view.selectedChatId }) } },
    { label: "/layout", hint: "Toggle bubbles", run: toggleLayout },
  ]
  const slashItems = createMemo((): MenuItem[] => {
    const query = slashQuery()
    if (!query || dismissedSlash() || ui.hasOverlay() || searchFocused()) return []
    const local = localCommands.map(item => ({
      ...item, run: () => { compose.setText(""); item.run() },
    }))
    const remote = bots().map(({ command, description }) => ({
      label: command, hint: description, run: () => compose.setText(command + " "),
    }))
    const matches = [...remote, ...local].filter(item => item.label.toLowerCase().startsWith(query))
    return matches.sort((a, b) => Number(b.label.toLowerCase() === query) - Number(a.label.toLowerCase() === query))
  })

  // App-wide commands. Chat navigation is off while a dialog is open.
  useBindings(() => {
    const overlay = ui.hasOverlay()
    const names: CommandName[] = overlay ? ["app.quit", "overlay.close"] : ["app.quit", "app.help"]
    // In a message's menu, its shortcuts work on that message (and close the menu).
    if (messageMenuOnTop()) {
      names.push("message.edit", "message.forward", "message.copy", "message.open", "message.delete", "message.pick")
      if (canSendCurrent()) names.push("message.reply")
    }
    if (!overlay && tg.auth.kind === "ready") names.push("app.settings")
    if (!overlay && tg.auth.kind === "ready" && searchFocused()) {
      // Typing goes to the search box; ↑/↓/Enter are the results' (bound in the sidebar).
      names.push("search.cancel")
    } else if (!overlay && tg.auth.kind === "ready") {
      names.push("chat.next", "chat.prev", "folder.next", "folder.prev", "chats.archive", "chats.archiveRow", "view.layout", "search.open", "search.all")
      if (store.view.selectedChatId !== undefined) names.push("chat.preview", "chat.info", "chat.menu")
      if (!narrow()) names.push("sidebar.toggle", "sidebar.wider", "sidebar.narrower")
      const chatShown = store.view.selectedChatId !== undefined && (!narrow() || chatOpen())
      if (chatShown) names.push("search.chat")
      if (chatShown && (!tg.chats[store.view.selectedChatId!]?.isForum || store.view.topicId)) {
        const writable = canSendCurrent()
        names.push("chat.latest", "message.selectPrev", "message.selectNext", "message.pickPrev", "message.pickNext")
        if (compose.picking()) {
          // The selection bar replaces the message box: its actions work on every picked message.
          names.push("message.forward", "message.copy", "message.delete")
          if (compose.state.selected !== undefined) names.push("message.pick", "message.menu", "message.open")
        } else {
        if (writable) names.push("message.attach", "message.sticker", "message.paste", "message.pasteImage")
        if (compose.state.selected !== undefined) {
          names.push("message.pick", "message.menu", "message.edit", "message.forward", "message.copy", "message.open", "message.delete")
          if (writable) names.push("message.reply")
        } else if (writable && !compose.state.text && compose.state.editing === undefined) names.push("message.editLast")
        }
      }
      // Esc: cancel the selection, edit or reply first; then clear a search; then go back.
      if (chatShown && slashItems().length) names.push("composer.dismiss")
      else if (chatShown && compose.canCancel()) names.push("message.cancel")
      else if (searchQuery()) names.push("search.cancel")
      else if (canGoBack()) names.push("chat.back")
      if (narrow() && !chatOpen() && store.view.selectedChatId !== undefined) names.push("chat.open")
    }
    return {
      commands: [
        { name: "app.quit", run: quit },
        { name: "app.settings", run: openSettings },
        { name: "app.help", run: () => openHelp() },
        { name: "overlay.close", run: () => ui.closeOverlay() },
        { name: "chat.next", run: () => actions.moveSelection(1) },
        { name: "chat.prev", run: () => actions.moveSelection(-1) },
        { name: "sidebar.toggle", run: toggleSidebar },
        { name: "sidebar.wider", run: () => resizeSidebar(sidebarWidth() < SIDEBAR_MIN ? SIDEBAR_MIN : sidebarWidth() + 2) },
        { name: "sidebar.narrower", run: () => resizeSidebar(sidebarWidth() <= SIDEBAR_MIN ? SIDEBAR_COMPACT_WIDTH : Math.max(SIDEBAR_MIN, sidebarWidth() - 2)) },
        { name: "view.layout", run: toggleLayout },
        { name: "composer.dismiss", run: () => setDismissedSlash(true) },
        { name: "chat.back", run: back },
        { name: "search.chat", run: () => findMessages(false) },
        { name: "search.all", run: () => findMessages(true) },
        { name: "search.open", run: focusSearch },
        { name: "search.cancel", run: endSearch },
        { name: "message.selectPrev", run: () => moveMessageSelection(-1) },
        { name: "message.selectNext", run: () => moveMessageSelection(1) },
        { name: "message.cancel", run: () => compose.cancel() },
        { name: "message.editLast", run: () => void editLast() },
        {
          name: "message.menu",
          run: () => {
            const m = selectedMessage()
            if (m) void openMessageMenu(m)
          },
        },
        { name: "message.reply", run: withSelected((m, can) => (can?.canReply ?? true) && compose.reply(m.id)) },
        { name: "message.edit", run: withSelected((m, can) => can?.canEdit && startEdit(m)) },
        { name: "message.forward", run: () => (compose.picking() && !messageMenuOnTop() ? void selection.forward() : void withSelected((m, can) => can?.canForward && forward(m))()) },
        { name: "message.copy", run: () => (compose.picking() && !messageMenuOnTop() ? selection.copy() : void withSelected((m) => textOf(m)?.text && copy(textOf(m)!.text))()) },
        {
          name: "message.pick",
          run: () => {
            const m = takeMenuMessage() ?? selectedMessage()
            if (m) togglePick(m)
          },
        },
        { name: "message.pickPrev", run: () => extendPick(-1) },
        { name: "message.pickNext", run: () => extendPick(1) },
        {
          name: "message.open",
          run: () => {
            const m = takeMenuMessage() ?? selectedMessage()
            const media = m && mediaOf(m)
            if (m && media) openMedia(m, media)
          },
        },
        { name: "message.delete", run: () => (compose.picking() && !messageMenuOnTop() ? void selection.delete() : void withSelected((m, can) => can && (can.canDeleteForAll || can.canDeleteForSelf) && confirmDelete(m, can))()) },
        { name: "message.attach", run: openAttach },
        { name: "message.sticker", run: openStickers },
        { name: "message.paste", run: () => void pasteFromClipboard() },
        { name: "message.pasteImage", run: () => void pasteClipboardImage() },
        { name: "chat.open", run: () => setChatOpen(true) },
        { name: "chat.latest", run: jumpToLatest },
        { name: "chat.preview", run: () => { const c = store.view.selectedChatId !== undefined ? tg.chats[store.view.selectedChatId] : undefined; if (c) openChatPreview(c) } },
        { name: "chat.info", run: () => { if (store.view.selectedChatId !== undefined) openProfile({ chatId: store.view.selectedChatId }) } },
        { name: "chat.menu", run: () => { const c = store.view.selectedChatId !== undefined ? tg.chats[store.view.selectedChatId] : undefined; if (c) openChatMenu(c) } },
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
          <Sidebar
            store={store}
            prefs={props.prefs}
            width={narrow() ? dims().width : sidebarWidth()}
            account={account()}
            onSettings={openSettings}
            avatars={avatars()}
            onOpen={(id) => {
              setSearchFocused(false)
              openChat(id)
            }}
            onChatMenu={(chat, x, y) => openChatMenu(chat, { x, y })}
            search={{
              focused: searchFocused() && !ui.hasOverlay(),
              query: searchQuery(),
              setQuery: setSearchQuery,
              onFocus: focusSearch,
              onPick: (id) => {
                endSearch()
                openChat(id)
              },
              hint: props.keys["search.open"][0] && formatKey(props.keys["search.open"][0]),
            }}
          />
          <Show when={!narrow()}>
            <ResizeHandle onResize={(x) => resizeSidebar(x, false)} onDone={(x) => resizeSidebar(x)} />
          </Show>
        </Show>
        <Show when={!narrow() || chatOpen()}>
          <InteractionContext.Provider value={interactions}>
          <RichTextActionsContext.Provider value={textActions}>
          <ChatView
          width={narrow() ? dims().width : dims().width - (prefs.sidebarVisible ? sidebarWidth() + 1 : 0)}
          windowFocused={windowFocused()}
          compose={compose}
          slashItems={slashItems()}
          onMessageMenu={(m, x, y) => void openMessageMenu(m, { x, y })}
          selection={selection}
          onBack={narrow() || store.view.topicId ? back : undefined}
          onFind={findMessages}
          store={store}
          prefs={props.prefs}
          focused={!ui.hasOverlay() && !searchFocused()}
          onActivate={() => setSearchFocused(false)}
          keys={props.keys}
          avatars={avatars()}
          onToggleSidebar={toggleSidebar}
          images={inlineImages()}
          onOpenMedia={openMedia}
          onAttach={openAttach}
          onStickers={openStickers}
          onPasteFiles={(paths) => void stageFiles(paths)}
          onPasteEmpty={() => void pasteFromClipboard({ attachmentOnly: true })}
          onComposerMenu={(x, y) => openComposerMenu({ x, y })}
          onOpenProfile={(chat) => openProfile({ chatId: chat.id })}
          onOpenSender={(s) => openProfile(s.kind === "user" ? { userId: s.id } : { chatId: s.id })}
          onJump={(chatId, id) => void jumpTo(chatId, id)}
          />
          </RichTextActionsContext.Provider>
          </InteractionContext.Provider>
        </Show>
      </Show>
      <OverlayHost ui={ui} />
      <ToastHost ui={ui} />
    </box>
  )
}
