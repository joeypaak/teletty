import type { InputRenderable, ScrollBoxRenderable } from "@opentui/core"
import { useBindings } from "@opentui/keymap/solid"
import { useTerminalDimensions } from "@opentui/solid"
import { readdirSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { createEffect, createMemo, createSignal, For, on, Show } from "solid-js"
import { cleanFilePath, detectAttachmentKind, kindLabel } from "./attachments"
import { ellipsize, fileSize } from "./format"
import { useTheme } from "./theme"

const MAX_ROWS = 14

interface DirEntry {
  name: string
  path: string
  isDir: boolean
  size: number
  hint: string
}

function readDirectory(dir: string, showHidden: boolean): DirEntry[] {
  const entries: DirEntry[] = []
  const parent = dirname(dir)
  if (parent !== dir) entries.push({ name: "..", path: parent, isDir: true, size: 0, hint: "Up" })
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return entries
  }
  const dirs: DirEntry[] = []
  const files: DirEntry[] = []
  for (const name of names) {
    if (!showHidden && name.startsWith(".")) continue
    const path = join(dir, name)
    let st
    try {
      st = statSync(path)
    } catch {
      continue
    }
    if (st.isDirectory()) {
      dirs.push({ name: `${name}/`, path, isDir: true, size: 0, hint: "Folder" })
    } else if (st.isFile()) {
      const kind = detectAttachmentKind(path, st.size)
      files.push({ name, path, isDir: false, size: st.size, hint: `${kindLabel(kind)} · ${fileSize(st.size)}` })
    }
  }
  dirs.sort((a, b) => a.name.localeCompare(b.name))
  files.sort((a, b) => a.name.localeCompare(b.name))
  return [...entries, ...dirs, ...files]
}

function looksLikePath(s: string): boolean {
  const t = s.trim()
  return t.startsWith("/") || t.startsWith("~") || t.startsWith("./") || t.startsWith("../") || t.startsWith("'") || t.startsWith('"')
}

function shortDir(dir: string): string {
  const home = homedir()
  return dir === home ? "~" : dir.startsWith(home + "/") ? "~" + dir.slice(home.length) : dir
}

/**
 * Pick a file to attach: browse folders, filter by name, paste/drag a file path,
 * or paste an image from the clipboard.
 */
export function AttachPicker(props: {
  initialDir: string
  width: number
  onPick: (path: string, dir: string) => void
  onPasteImage: () => void
}) {
  const theme = useTheme()
  const dims = useTerminalDimensions()
  const [dir, setDir] = createSignal(props.initialDir)
  const [query, setQuery] = createSignal("")
  const [active, setActive] = createSignal(0)
  const [error, setError] = createSignal("")
  let inputRef: InputRenderable | undefined
  let scroll: ScrollBoxRenderable | undefined

  const maxRows = () => Math.max(4, Math.min(MAX_ROWS, dims().height - 14))

  const entries = createMemo(() => {
    const q = query().trim()
    if (looksLikePath(q)) return []
    const all = readDirectory(dir(), q.startsWith("."))
    if (!q) return all
    const lower = q.toLowerCase()
    return all.filter((e) => e.name === ".." || e.name.toLowerCase().includes(lower))
  })

  createEffect(on([dir, query], () => {
    setActive(0)
    setError("")
    if (scroll && !scroll.isDestroyed) scroll.scrollTo(0)
  }))

  const ensureVisible = (i: number) => {
    if (!scroll || scroll.isDestroyed) return
    const h = Math.max(1, scroll.height || maxRows())
    if (i < scroll.scrollTop) scroll.scrollTo(i)
    else if (i >= scroll.scrollTop + h) scroll.scrollTo(i - h + 1)
  }

  const navigate = (nextDir: string) => {
    setDir(nextDir)
    setQuery("")
    if (inputRef && !inputRef.isDestroyed) inputRef.value = ""
  }

  const pickEntry = (entry: DirEntry) => {
    if (entry.isDir) {
      navigate(entry.path)
      return
    }
    props.onPick(entry.path, dir())
  }

  const submit = () => {
    const q = query().trim()
    if (looksLikePath(q)) {
      const resolved = cleanFilePath(q)
      try {
        const st = statSync(resolved)
        if (st.isDirectory()) {
          navigate(resolved)
          return
        }
        if (st.isFile()) {
          props.onPick(resolved, dirname(resolved))
          return
        }
      } catch {
        setError("File not found")
        return
      }
      setError("Not a regular file")
      return
    }
    const item = entries()[active()]
    if (item) pickEntry(item)
  }

  const move = (d: number) => {
    const n = entries().length
    if (!n) return
    const next = Math.max(0, Math.min(n - 1, active() + d))
    setActive(next)
    ensureVisible(next)
  }

  useBindings(() => ({
    commands: [
      { name: "attach.up", run: () => move(-1) },
      { name: "attach.down", run: () => move(1) },
      { name: "attach.pageUp", run: () => move(-maxRows()) },
      { name: "attach.pageDown", run: () => move(maxRows()) },
    ],
    bindings: [
      { key: "up", cmd: "attach.up" },
      { key: "down", cmd: "attach.down" },
      { key: "pageup", cmd: "attach.pageUp" },
      { key: "pagedown", cmd: "attach.pageDown" },
    ],
  }))

  return (
    <box flexDirection="column" gap={1}>
      <box flexDirection="row" justifyContent="space-between" gap={1}>
        <text fg={theme().muted} wrapMode="none">
          {ellipsize(shortDir(dir()), Math.max(10, props.width - 28))}
        </text>
        <text
          fg={theme().accent}
          flexShrink={0}
          onMouseDown={(e) => {
            if (e.button === 0) {
              e.stopPropagation()
              props.onPasteImage()
            }
          }}
        >
          Paste clipboard image
        </text>
      </box>
      <box backgroundColor={theme().input} paddingLeft={1} paddingRight={1}>
        <input
          ref={(el: InputRenderable) => { inputRef = el }}
          focused
          placeholder="Filter files or paste/drop a path…"
          backgroundColor={theme().input}
          focusedBackgroundColor={theme().input}
          textColor={theme().text}
          focusedTextColor={theme().text}
          placeholderColor={theme().faint}
          cursorColor={theme().accent}
          onInput={setQuery}
          onSubmit={submit}
        />
      </box>
      <Show when={error()}>
        <text fg={theme().error}>{error()}</text>
      </Show>
      <Show
        when={!looksLikePath(query())}
        fallback={<text fg={theme().muted}>Press Enter to attach this path.</text>}
      >
        <Show when={entries().length > 0} fallback={<text fg={theme().faint}>No matching files</text>}>
          <scrollbox
            ref={(el: ScrollBoxRenderable) => { scroll = el }}
            focusable={false}
            scrollX={false}
            height={Math.min(entries().length, maxRows())}
            verticalScrollbarOptions={{
              visible: entries().length > maxRows(),
              trackOptions: { foregroundColor: theme().divider, backgroundColor: theme().surfaceHigh },
            }}
            horizontalScrollbarOptions={{ visible: false }}
          >
            <For each={entries()}>
              {(entry, idx) => {
                const selected = () => active() === idx()
                return (
                  <box
                    flexDirection="row"
                    gap={2}
                    height={1}
                    flexShrink={0}
                    paddingLeft={1}
                    paddingRight={1}
                    backgroundColor={selected() ? theme().selectedBg : undefined}
                    onMouseMove={() => setActive(idx())}
                    onMouseDown={(e) => {
                      if (e.button === 0) {
                        e.stopPropagation()
                        pickEntry(entry)
                      }
                    }}
                  >
                    <text
                      fg={selected() ? theme().selectedText : entry.isDir ? theme().accent : theme().text}
                      flexGrow={1}
                      wrapMode="none"
                    >
                      {ellipsize(entry.name, Math.max(10, props.width - entry.hint.length - 8))}
                    </text>
                    <text fg={selected() ? theme().selectedMuted : theme().faint} flexShrink={0}>
                      {entry.hint}
                    </text>
                  </box>
                )
              }}
            </For>
          </scrollbox>
        </Show>
      </Show>
    </box>
  )
}
