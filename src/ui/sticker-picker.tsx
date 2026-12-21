import type { InputRenderable, ScrollBoxRenderable } from "@opentui/core"
import { useBindings } from "@opentui/keymap/solid"
import { createEffect, createMemo, createSignal, For, on, onMount, Show } from "solid-js"
import type { AppStore } from "../state/store"
import type { Sticker, StickerItem, StickerPanel, StickerSet, StickerSetInfo } from "../telegram/types"
import { ellipsize } from "./format"
import { Menu, type MenuItem } from "./menu"
import { useTheme } from "./theme"

/** A sticker tile in cells (cells are about twice as tall as wide, so this is square). */
export const TILE = { cols: 10, rows: 5 } as const
const GAP = 1
/** Same background priority as message previews. */
const PRIORITY = 8

/** Tiles per row in `width` cells. */
export const gridColumns = (width: number) => Math.max(1, Math.floor((width + GAP) / (TILE.cols + GAP)))

/** ←/→ walk the tiles in order (wrapping); ↑/↓ change row in the same column (wrapping). */
export function gridMove(active: number, count: number, columns: number, delta: number, vertical: boolean): number {
  if (count === 0) return 0
  if (!vertical) return (active + delta + count) % count
  const col = active % columns
  const rows = Math.ceil((count - col) / columns)
  const row = Math.floor(active / columns)
  return ((row + delta + rows) % rows) * columns + col
}

/** What a tile draws: the small thumbnail when there is one, else the WebP sticker itself. */
const pictureId = (s: Sticker) => s.thumbnail?.file.id ?? (s.format === "webp" ? s.file.id : undefined)

const sameSticker = (a: Sticker, b: Sticker) => a.file.id === b.file.id

/** A sticker's picture, with its emoji until it downloads or when pictures are off. */
function StickerPicture(props: { store: AppStore; sticker: Sticker; emoji: string; images: boolean; cols: number; rows: number }) {
  const id = () => (props.images ? pictureId(props.sticker) : undefined)
  createEffect(() => {
    const i = id()
    if (i !== undefined) props.store.actions.downloadFile(i, PRIORITY)
  })
  const [failed, setFailed] = createSignal<string>()
  const path = () => {
    const i = id()
    const f = i === undefined ? undefined : props.store.tg.files[i]
    return f?.done && f.path && f.path !== failed() ? f.path : undefined
  }
  return (
    <Show when={path()} fallback={<text wrapMode="none">{props.emoji}</text>}>
      {(p: () => string) => <image source={p()} onError={() => setFailed(p())} fit="fit" width={props.cols} height={props.rows} />}
    </Show>
  )
}

/** A scrolling grid of stickers. Hover highlights, click picks, right-click asks for the sticker's actions. */
export function StickerGrid(props: {
  store: AppStore
  stickers: StickerItem[]
  images: boolean
  width: number
  height: number
  active: number
  setActive: (i: number) => void
  onPick: (i: number) => void
  onMenu?: (i: number) => void
  empty: string
}) {
  const theme = useTheme()
  let scroll: ScrollBoxRenderable | undefined
  const columns = () => gridColumns(props.width)
  const rows = createMemo(() => {
    const out: StickerItem[][] = []
    for (let k = 0; k < props.stickers.length; k += columns()) out.push(props.stickers.slice(k, k + columns()))
    return out
  })
  // Keep the highlighted tile on screen.
  createEffect(() => {
    const y = Math.floor(props.active / columns()) * TILE.rows
    if (!scroll || scroll.isDestroyed) return
    if (y < scroll.scrollTop) scroll.scrollTo(y)
    else if (y + TILE.rows > scroll.scrollTop + props.height) scroll.scrollTo(y + TILE.rows - props.height)
  })
  return (
    <Show
      when={props.stickers.length > 0}
      fallback={
        <box height={props.height} flexShrink={0} alignItems="center" justifyContent="center">
          <text fg={theme().faint}>{props.empty}</text>
        </box>
      }
    >
      <scrollbox ref={scroll} height={props.height} width={props.width} flexShrink={0} focusable={false} scrollbarOptions={{ visible: false }}>
        <For each={rows()}>
          {(row, r) => (
            <box flexDirection="row" gap={GAP} flexShrink={0}>
              <For each={row}>
                {(s, c) => {
                  const i = () => r() * columns() + c()
                  return (
                    <box
                      width={TILE.cols}
                      height={TILE.rows}
                      flexShrink={0}
                      alignItems="center"
                      justifyContent="center"
                      backgroundColor={props.active === i() ? theme().selectedBg : undefined}
                      onMouseMove={() => props.setActive(i())}
                      onMouseDown={(e) => {
                        e.stopPropagation()
                        if (e.button === 0) props.onPick(i())
                        else if (e.button === 2 && props.onMenu) props.onMenu(i())
                      }}
                    >
                      <StickerPicture store={props.store} sticker={s} emoji={s.emoji} images={props.images} cols={TILE.cols - 2} rows={TILE.rows - 1} />
                    </box>
                  )
                }}
              </For>
            </box>
          )}
        </For>
      </scrollbox>
    </Show>
  )
}

interface Tab {
  key: string
  title: string
  /** Shown when there's no picture to draw. */
  icon: string
  cover?: StickerItem
}

const TAB_ICON = { cols: 6, rows: 3 } as const
const tabWidth = (t: Tab, pictures: boolean) => (pictures ? TAB_ICON.cols + 2 : Bun.stringWidth(t.title) + 2)

/** Rows the picker needs besides the grid: search box and gap, tabs, heading with a gap above, footer. */
const chromeRows = (tabsHeight: number) => 1 + 1 + tabsHeight + 2 + 1

/**
 * The sticker panel (docs/PLAN.md, Stickers): a search box, a tab per section (favorites,
 * recently sent, each installed set) and the section's stickers. Click or Enter sends;
 * right-click (or the message menu key) shows a sticker's actions.
 */
export function StickerPicker(props: {
  store: AppStore
  images: boolean
  width: number
  height: number
  /** Keys that open the actions for the highlighted sticker (the message menu's). */
  menuKeys: string[]
  /** Keys that switch to the next and previous tab. */
  nextKeys: string[]
  prevKeys: string[]
  onSend: (sticker: StickerItem) => void
  /** Show a sticker set; `changed` reloads the panel when the set is added or removed. */
  onViewSet: (setId: string, changed: () => void) => void
}) {
  const theme = useTheme()
  const { actions } = props.store
  const [panel, setPanel] = createSignal<StickerPanel>()
  const [loaded, setLoaded] = createSignal<Record<string, StickerSet>>({})
  const [tab, setTab] = createSignal("recent")
  const [query, setQuery] = createSignal("")
  const [results, setResults] = createSignal<StickerItem[]>()
  const [active, setActive] = createSignal(0)
  const [menuFor, setMenuFor] = createSignal<StickerItem>()
  let input: InputRenderable | undefined
  let tabScroll: ScrollBoxRenderable | undefined

  const tabs = createMemo((): Tab[] => {
    const p = panel()
    if (!p) return []
    const out: Tab[] = []
    if (p.favorites.length) out.push({ key: "favorites", title: "Favorites", icon: "★" })
    out.push({ key: "recent", title: "Recent", icon: "◷" })
    for (const s of p.sets) out.push({ key: s.id, title: s.title, icon: s.cover?.emoji ?? "?", cover: s.cover })
    return out
  })
  const setInfo = (id: string): StickerSetInfo | undefined => panel()?.sets.find((s) => s.id === id)

  const reload = async (first = false) => {
    const p = await actions.stickerPanel()
    if (!p) return
    setPanel(p)
    if (first) setTab(p.recent.length ? "recent" : p.favorites.length ? "favorites" : (p.sets[0]?.id ?? "recent"))
    else if (!tabs().some((t) => t.key === tab())) setTab("recent")
  }
  onMount(() => void reload(true))

  // Load a set's stickers the first time its tab is shown.
  createEffect(() => {
    const key = tab()
    if (key === "favorites" || key === "recent" || loaded()[key]) return
    void actions.stickerSet(key).then((set) => set && setLoaded((l) => ({ ...l, [key]: set })))
  })

  let seq = 0
  createEffect(
    on(query, (q) => {
      const mine = ++seq
      if (!q.trim()) return setResults(undefined)
      void actions.searchStickers(q.trim()).then((found) => mine === seq && setResults(found))
    }),
  )

  const searching = () => query().trim().length > 0
  const stickers = createMemo((): StickerItem[] => {
    if (searching()) return results() ?? []
    const p = panel()
    if (!p) return []
    const key = tab()
    if (key === "favorites") return p.favorites
    if (key === "recent") return p.recent
    return loaded()[key]?.stickers ?? []
  })
  createEffect(on([tab, query], () => setActive(0)))

  const heading = () => {
    if (searching()) return results() ? `Stickers for “${query().trim()}”` : "Searching…"
    const set = setInfo(tab())
    if (set) return `${set.title} · ${set.count} stickers`
    return tabs().find((x) => x.key === tab())?.title ?? ""
  }
  const empty = () => {
    if (!panel()) return "Loading stickers…"
    if (searching()) return results() ? "No stickers found" : "Searching…"
    if (tab() === "recent") return "Stickers you send show up here"
    if (tab() === "favorites") return "No favorite stickers"
    return "Loading…"
  }

  const pictureTabs = () => props.images && tabs().length > 0
  const tabsHeight = () => (pictureTabs() ? TAB_ICON.rows : 1)
  /** The tabs overflow the dialog: show a scrollbar under them (one more row). */
  const tabsOverflow = () => tabs().reduce((n, t) => n + tabWidth(t, props.images) + 1, -1) > props.width
  const tabRowHeight = () => tabsHeight() + (tabsOverflow() ? 1 : 0)

  const selectTab = (key: string) => {
    setMenuFor(undefined)
    if (searching()) {
      if (input && !input.isDestroyed) input.value = ""
      setQuery("")
    }
    setTab(key)
    // Keep the tab in view.
    const list = tabs()
    const i = list.findIndex((t) => t.key === key)
    if (i < 0 || !tabScroll || tabScroll.isDestroyed) return
    const left = list.slice(0, i).reduce((n, t) => n + tabWidth(t, props.images) + 1, 0)
    const right = left + tabWidth(list[i]!, props.images)
    if (left < tabScroll.scrollLeft) tabScroll.scrollLeft = left
    else if (right > tabScroll.scrollLeft + tabScroll.width) tabScroll.scrollLeft = right - tabScroll.width
  }
  const cycleTab = (d: number) => {
    const list = tabs()
    if (!list.length) return
    const i = list.findIndex((t) => t.key === tab())
    selectTab(list[(i + d + list.length) % list.length]!.key)
  }

  const send = (i: number) => {
    const s = stickers()[i]
    if (s) props.onSend(s)
  }
  const isFavorite = (s: Sticker) => !!panel()?.favorites.some((f) => sameSticker(f, s))
  const menuItems = createMemo((): MenuItem[] => {
    const s = menuFor()
    if (!s) return []
    const items: MenuItem[] = [{ label: "Send", hint: s.emoji, run: () => props.onSend(s) }]
    const fav = isFavorite(s)
    items.push({ label: fav ? "Remove from favorites" : "Add to favorites", run: () => void actions.setFavoriteSticker(s, !fav).then((ok) => { if (ok) void reload() }) })
    if (!searching() && tab() === "recent") items.push({ label: "Remove from recent", run: () => void actions.removeRecentSticker(s).then((ok) => { if (ok) void reload() }) })
    if (s.setId) {
      const setId = s.setId
      items.push({ label: "View sticker set", run: () => props.onViewSet(setId, () => void reload()) })
    }
    items.push({ label: "Cancel", run: () => {} })
    return items
  })
  const openMenu = (i: number) => {
    const s = stickers()[i]
    if (!s) return
    setActive(i)
    setMenuFor(s)
  }
  // The menu replaces the footer and takes the rest of its rows from the grid.
  const gridHeight = () => Math.max(TILE.rows, props.height - chromeRows(tabRowHeight()) - (menuFor() ? menuItems().length - 1 : 0))

  const columns = () => gridColumns(props.width)
  useBindings(() => {
    const menu = menuFor() !== undefined
    return {
      priority: menu ? 10 : 0,
      commands: [
        { name: "stickers.left", run: () => setActive((a) => gridMove(a, stickers().length, columns(), -1, false)) },
        { name: "stickers.right", run: () => setActive((a) => gridMove(a, stickers().length, columns(), 1, false)) },
        { name: "stickers.up", run: () => setActive((a) => gridMove(a, stickers().length, columns(), -1, true)) },
        { name: "stickers.down", run: () => setActive((a) => gridMove(a, stickers().length, columns(), 1, true)) },
        { name: "stickers.send", run: () => send(active()) },
        { name: "stickers.menu", run: () => openMenu(active()) },
        { name: "stickers.nextTab", run: () => cycleTab(1) },
        { name: "stickers.prevTab", run: () => cycleTab(-1) },
        { name: "stickers.closeMenu", run: () => setMenuFor(undefined) },
      ],
      bindings: menu
        ? [{ key: "escape", cmd: "stickers.closeMenu" }]
        : [
            { key: "left", cmd: "stickers.left" },
            { key: "right", cmd: "stickers.right" },
            { key: "up", cmd: "stickers.up" },
            { key: "down", cmd: "stickers.down" },
            { key: "return", cmd: "stickers.send" },
            ...props.menuKeys.map((key) => ({ key, cmd: "stickers.menu" })),
            ...props.nextKeys.map((key) => ({ key, cmd: "stickers.nextTab" })),
            ...props.prevKeys.map((key) => ({ key, cmd: "stickers.prevTab" })),
          ],
    }
  })

  const footer = () => {
    const s = stickers()[active()]
    if (!s) return ""
    const set = s.setId ? (setInfo(s.setId)?.title ?? loaded()[s.setId]?.title) : undefined
    return set ? `${s.emoji}  ${set}` : s.emoji
  }

  return (
    <box flexDirection="column">
      <box backgroundColor={theme().input} paddingLeft={1} paddingRight={1} flexShrink={0}>
        <input
          ref={input}
          focused={menuFor() === undefined}
          placeholder="Search stickers by emoji or word"
          backgroundColor={theme().input}
          focusedBackgroundColor={theme().input}
          textColor={theme().text}
          focusedTextColor={theme().text}
          placeholderColor={theme().faint}
          cursorColor={theme().accent}
          onInput={setQuery}
        />
      </box>
      <box height={1} flexShrink={0} />
      <scrollbox
        ref={tabScroll}
        height={tabRowHeight()}
        flexShrink={0}
        scrollX
        scrollY={false}
        focusable={false}
        verticalScrollbarOptions={{ visible: false }}
        horizontalScrollbarOptions={{
          visible: tabsOverflow(),
          trackOptions: { foregroundColor: theme().divider, backgroundColor: theme().surfaceHigh },
        }}
        contentOptions={{ flexDirection: "row", gap: 1 }}
      >
        <For each={tabs()}>
          {(t) => {
            const [hover, setHover] = createSignal(false)
            const current = () => !searching() && t.key === tab()
            return (
              <box
                flexShrink={0}
                width={tabWidth(t, props.images)}
                height={tabsHeight()}
                alignItems="center"
                justifyContent="center"
                backgroundColor={current() ? theme().input : hover() ? theme().buttonHover : undefined}
                onMouseOver={() => setHover(true)}
                onMouseOut={() => setHover(false)}
                onMouseDown={(e) => {
                  if (e.button !== 0) return
                  e.stopPropagation()
                  selectTab(t.key)
                }}
              >
                <Show
                  when={props.images && t.cover}
                  fallback={
                    <text fg={current() ? theme().accent : theme().muted} wrapMode="none">
                      {props.images ? t.icon : current() ? <b>{t.title}</b> : t.title}
                    </text>
                  }
                >
                  {(cover: () => StickerItem) => <StickerPicture store={props.store} sticker={cover()} emoji={t.icon} images cols={TAB_ICON.cols} rows={TAB_ICON.rows} />}
                </Show>
              </box>
            )
          }}
        </For>
      </scrollbox>
      <box flexDirection="row" justifyContent="space-between" marginTop={1} height={1} flexShrink={0}>
        <text fg={theme().muted} wrapMode="none">
          {ellipsize(heading().toUpperCase(), Math.max(8, props.width - 12))}
        </text>
        <Show when={!searching() && setInfo(tab())}>
          <text
            fg={theme().accent}
            flexShrink={0}
            onMouseDown={(e) => {
              if (e.button !== 0) return
              e.stopPropagation()
              props.onViewSet(tab(), () => void reload())
            }}
          >
            View set
          </text>
        </Show>
      </box>
      <StickerGrid
        store={props.store}
        stickers={stickers()}
        images={props.images}
        width={props.width}
        height={gridHeight()}
        active={active()}
        setActive={(i) => {
          if (!menuFor()) setActive(i)
        }}
        onPick={(i) => {
          if (menuFor()) return setMenuFor(undefined)
          send(i)
        }}
        onMenu={openMenu}
        empty={empty()}
      />
      <Show
        when={menuFor()}
        fallback={
          <box flexDirection="row" justifyContent="space-between" height={1} flexShrink={0}>
            <text fg={theme().text} wrapMode="none">
              {ellipsize(footer(), Math.max(4, props.width - 30))}
            </text>
            <text fg={theme().faint} flexShrink={0}>
              {stickers().length ? "Enter send · Tab next set" : "Tab next set"}
            </text>
          </box>
        }
      >
        <box flexShrink={0}>
          <Menu scope="stickers-menu" items={menuItems()} onClose={() => setMenuFor(undefined)} />
        </box>
      </Show>
    </box>
  )
}

/**
 * One sticker set, opened from a sticker in a message or from the panel: its stickers and a
 * button to add or remove it. Clicking a sticker (or Enter) sends it where the chat allows.
 */
export function StickerSetSheet(props: {
  store: AppStore
  setId: string
  images: boolean
  width: number
  height: number
  canSend: boolean
  onSend: (sticker: StickerItem) => void
  onChanged?: () => void
}) {
  const theme = useTheme()
  const { actions } = props.store
  const [set, setSet] = createSignal<StickerSet>()
  const [active, setActive] = createSignal(0)
  const [busy, setBusy] = createSignal(false)
  onMount(() => void actions.stickerSet(props.setId).then((s) => s && setSet(s)))

  const toggle = async () => {
    const s = set()
    if (!s || busy()) return
    setBusy(true)
    const ok = await actions.installStickerSet(s.id, !s.installed)
    setBusy(false)
    if (!ok) return
    setSet({ ...s, installed: !s.installed })
    props.onChanged?.()
  }
  const send = (i: number) => {
    const s = set()?.stickers[i]
    if (s && props.canSend) props.onSend(s)
  }
  const move = (d: number, vertical: boolean) => setActive((a) => gridMove(a, set()?.stickers.length ?? 0, gridColumns(props.width), d, vertical))
  useBindings(() => ({
    commands: [
      { name: "stickerSet.left", run: () => move(-1, false) },
      { name: "stickerSet.right", run: () => move(1, false) },
      { name: "stickerSet.up", run: () => move(-1, true) },
      { name: "stickerSet.down", run: () => move(1, true) },
      { name: "stickerSet.send", run: () => send(active()) },
      { name: "stickerSet.toggle", run: () => void toggle() },
    ],
    bindings: [
      { key: "left", cmd: "stickerSet.left" },
      { key: "right", cmd: "stickerSet.right" },
      { key: "up", cmd: "stickerSet.up" },
      { key: "down", cmd: "stickerSet.down" },
      { key: "return", cmd: "stickerSet.send" },
      { key: "a", cmd: "stickerSet.toggle" },
    ],
  }))
  const button = () => {
    const s = set()
    if (!s) return ""
    return s.installed ? "Remove from my stickers" : `Add ${s.stickers.length} stickers`
  }
  return (
    <box flexDirection="column" gap={1}>
      <text fg={theme().text} wrapMode="none">
        {set() ? ellipsize(`${set()!.title} · ${set()!.stickers.length} stickers`, props.width) : "Loading…"}
      </text>
      <StickerGrid
        store={props.store}
        stickers={set()?.stickers ?? []}
        images={props.images}
        width={props.width}
        height={Math.max(TILE.rows, Math.min(props.height - 4, Math.ceil((set()?.stickers.length ?? 1) / gridColumns(props.width)) * TILE.rows))}
        active={active()}
        setActive={setActive}
        onPick={send}
        empty={set() ? "This set is empty" : "Loading stickers…"}
      />
      <box flexDirection="row" justifyContent="space-between" height={1}>
        <text
          fg={set()?.installed ? theme().error : theme().accent}
          onMouseDown={(e) => {
            if (e.button !== 0) return
            e.stopPropagation()
            void toggle()
          }}
        >
          {busy() ? "…" : button() && `${button()} (A)`}
        </text>
        <Show when={props.canSend && (set()?.stickers.length ?? 0) > 0}>
          <text fg={theme().faint}>Enter or click to send</text>
        </Show>
      </box>
    </box>
  )
}