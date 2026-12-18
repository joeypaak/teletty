import { statSync } from "node:fs"
import { homedir } from "node:os"
import { basename, extname, resolve } from "node:path"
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

/** Normalize a typed, pasted, or drag-and-dropped file path (handles quotes, `\ ` escapes, and `~`). */
export function cleanFilePath(raw: string): string {
  let s = raw.trim()
  if ((s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"'))) {
    s = s.slice(1, -1)
  } else {
    // Dragging a file into a terminal shell-escapes spaces and punctuation (e.g. `my\ photo.png`).
    s = s.replace(/\\([ ()'"&;[\]{}$!#?*,])/g, "$1")
  }
  if (s === "~") return homedir()
  if (s.startsWith("~/")) return resolve(homedir(), s.slice(2))
  return resolve(s)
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
