import { statSync } from "node:fs"
import { homedir } from "node:os"
import { basename, extname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import type { PendingAttachment } from "../state/compose"
import type { OutgoingMediaKind } from "../telegram/types"

/** Telegram allows up to 10 items in an album. */
export const MAX_ATTACHMENTS = 10
/** Telegram rejects photos larger than 10 MB; larger images are sent as files. */
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024

const PHOTO_EXT = new Set([".jpg", ".jpeg", ".png", ".webp"])
const VIDEO_EXT = new Set([".mp4", ".mov", ".m4v", ".webm", ".mkv"])
const ANIMATION_EXT = new Set([".gif"])

export function detectAttachmentKind(path: string, size = 0): OutgoingMediaKind {
  const ext = extname(path).toLowerCase()
  if (PHOTO_EXT.has(ext)) return size > MAX_PHOTO_BYTES ? "document" : "photo"
  if (ANIMATION_EXT.has(ext)) return "animation"
  if (VIDEO_EXT.has(ext)) return "video"
  return "document"
}

export function kindLabel(kind: OutgoingMediaKind): string {
  switch (kind) {
    case "photo": return "Photo"
    case "video": return "Video"
    case "animation": return "GIF"
    case "document": return "File"
  }
}

/** Normalize a typed, pasted, or drag-and-dropped file path (handles quotes, `\ ` escapes, `file://`, and `~`). */
export function cleanFilePath(raw: string): string {
  let s = raw.trim()
  if ((s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"'))) {
    s = s.slice(1, -1)
  } else {
    // Dragging a file into a terminal shell-escapes spaces and punctuation (e.g. `my\ photo.png`).
    s = s.replace(/\\([ ()'"&;[\]{}$!#?*,])/g, "$1")
  }
  if (s.startsWith("file://")) {
    try {
      return resolve(fileURLToPath(s))
    } catch {
      // Fall through to resolve as-is.
    }
  }
  if (s === "~") return homedir()
  if (s.startsWith("~/")) return resolve(homedir(), s.slice(2))
  return resolve(s)
}

/** Split a single line of shell-quoted or backslash-escaped drag-and-drop paths. */
function splitShellTokens(line: string): string[] | null {
  const tokens: string[] = []
  let i = 0
  while (i < line.length) {
    while (i < line.length && (line[i] === " " || line[i] === "\t")) i++
    if (i >= line.length) break
    let tok = ""
    const quote = line[i]
    if (quote === "'" || quote === '"') {
      i++
      while (i < line.length && line[i] !== quote) {
        if (quote === '"' && line[i] === "\\" && i + 1 < line.length) {
          tok += line[i + 1]
          i += 2
        } else {
          tok += line[i++]
        }
      }
      if (i >= line.length) return null // Unclosed quote -> ordinary text.
      i++
    } else {
      while (i < line.length && line[i] !== " " && line[i] !== "\t") {
        if (line[i] === "\\" && i + 1 < line.length) {
          tok += line[i + 1]
          i += 2
        } else {
          tok += line[i++]
        }
      }
    }
    if (tok) tokens.push(tok)
  }
  return tokens
}

function resolveExistingFile(candidate: string): string | null {
  const s = candidate.trim()
  if (!s) return null
  const unquoted = (s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"')) ? s.slice(1, -1) : s
  // Require an explicit path or file:// URI so plain words/filenames in chat text are never hijacked.
  if (!unquoted.startsWith("/") && !unquoted.startsWith("~/") && !unquoted.startsWith("file://")) return null
  const path = cleanFilePath(s)
  try {
    return statSync(path).isFile() ? path : null
  } catch {
    return null
  }
}

/**
 * Detect whether pasted text is one or more local file paths (e.g. dragged into the terminal,
 * copied as a path, or a `file://` URI list). Returns the resolved paths only if every token
 * is an explicit path to an existing regular file; otherwise returns [].
 */
export function parsePastedFilePaths(raw: string): string[] {
  const trimmed = raw.trim()
  if (!trimmed) return []

  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  if (lines.length === 0) return []

  const resolved: string[] = []
  for (const line of lines) {
    // First try the whole line as a single path (handles unescaped spaces like `/Users/me/My Photo.png`).
    const whole = resolveExistingFile(line)
    if (whole) {
      resolved.push(whole)
      continue
    }
    // Otherwise try splitting shell-quoted / backslash-escaped tokens on the line (multi-file drag-and-drop).
    const tokens = splitShellTokens(line)
    if (!tokens || tokens.length === 0) return []
    for (const tok of tokens) {
      const file = resolveExistingFile(tok)
      if (!file) return []
      resolved.push(file)
    }
  }
  return resolved
}

export async function inspectAttachment(
  rawPath: string,
): Promise<{ ok: true; attachment: PendingAttachment } | { ok: false; error: string }> {
  const cleaned = rawPath.trim()
  if (!cleaned) return { ok: false, error: "Enter a file path" }
  const path = cleanFilePath(cleaned)
  let st
  try {
    st = statSync(path)
  } catch {
    return { ok: false, error: `File not found: ${basename(path)}` }
  }
  if (st.isDirectory()) return { ok: false, error: "Can't attach a folder" }
  if (!st.isFile()) return { ok: false, error: "Not a regular file" }
  if (st.size === 0) return { ok: false, error: `${basename(path)} is empty` }

  const detectedKind = detectAttachmentKind(path, st.size)
  let width: number | undefined
  let height: number | undefined
  if (detectedKind === "photo") {
    try {
      const meta = await new Bun.Image(Bun.file(path), { maxPixels: 40_000_000 }).metadata()
      if (meta.width > 0 && meta.height > 0) {
        width = meta.width
        height = meta.height
      }
    } catch {
      // TDLib will still read dimensions from the file if Bun.Image can't decode it.
    }
  }
  return {
    ok: true,
    attachment: {
      path,
      name: basename(path),
      size: st.size,
      kind: detectedKind,
      detectedKind,
      width,
      height,
    },
  }
}
