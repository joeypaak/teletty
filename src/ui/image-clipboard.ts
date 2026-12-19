import { fileURLToPath } from "node:url"

export type ClipboardContent =
  | { kind: "files"; paths: string[] }
  | { kind: "image"; png: Uint8Array }
  | { kind: "text"; text: string }

/** Parse an RFC 2483 text/uri-list payload into local file paths. */
export function parseUriList(raw: string): string[] {
  const paths: string[] = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("#")) continue
    if (!trimmed.startsWith("file://")) continue
    try {
      paths.push(fileURLToPath(trimmed))
    } catch {
      // Ignore malformed URIs.
    }
  }
  return paths
}

/** OSC 52 only carries text. Send PNG bytes to the local desktop without a temporary file. */
const macCopy = `
ObjC.import("AppKit")
const data = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile
const board = $.NSPasteboard.generalPasteboard
board.clearContents
if (!board.setDataForType(data, $.NSPasteboardTypePNG)) throw Error("Clipboard unavailable")
`

export async function copyPng(png: Uint8Array) {
  let command: string[]
  if (process.platform === "darwin") {
    command = ["/usr/bin/osascript", "-l", "JavaScript", "-e", macCopy]
  } else if (process.env.WAYLAND_DISPLAY && Bun.which("wl-copy")) {
    command = ["wl-copy", "--type", "image/png"]
  } else if (process.env.DISPLAY && Bun.which("xclip")) {
    command = ["xclip", "-selection", "clipboard", "-t", "image/png", "-in"]
  } else {
    throw new Error("Image copying needs a local desktop (wl-copy or xclip on Linux)")
  }
  const proc = Bun.spawn(command, { stdin: png, stdout: "ignore", stderr: "ignore" })
  if (await proc.exited !== 0) throw new Error("Couldn't write to the desktop clipboard")
}

const macPaste = `
ObjC.import("AppKit")
const board = $.NSPasteboard.generalPasteboard
let data = board.dataForType($.NSPasteboardTypePNG)
if (!data || data.isNil()) {
  const tiff = board.dataForType($.NSPasteboardTypeTIFF)
  if (tiff && !tiff.isNil()) {
    const rep = $.NSBitmapImageRep.imageRepWithData(tiff)
    if (rep && !rep.isNil()) data = rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $({}))
  }
}
if (data && !data.isNil()) $.NSFileHandle.fileHandleWithStandardOutput.writeData(data)
`

/** Read a PNG image from the local desktop clipboard, or null if there isn't one. */
export async function pastePng(): Promise<Uint8Array | null> {
  let command: string[]
  if (process.platform === "darwin") {
    command = ["/usr/bin/osascript", "-l", "JavaScript", "-e", macPaste]
  } else if (process.env.WAYLAND_DISPLAY && Bun.which("wl-paste")) {
    command = ["wl-paste", "--type", "image/png"]
  } else if (process.env.DISPLAY && Bun.which("xclip")) {
    command = ["xclip", "-selection", "clipboard", "-t", "image/png", "-o"]
  } else {
    throw new Error("Image pasting needs a local desktop (wl-paste or xclip on Linux)")
  }
  const proc = Bun.spawn(command, { stdin: "ignore", stdout: "pipe", stderr: "ignore" })
  const bytes = new Uint8Array(await new Response(proc.stdout).arrayBuffer())
  if ((await proc.exited) !== 0 || bytes.length === 0) return null
  return bytes
}

const macReadClipboard = `
ObjC.import("AppKit")
const board = $.NSPasteboard.generalPasteboard
const out = $.NSFileHandle.fileHandleWithStandardOutput
function writeStr(s) {
  const d = $.NSString.alloc.initWithUTF8String(s).dataUsingEncoding($.NSUTF8StringEncoding)
  if (d && !d.isNil()) out.writeData(d)
}
const paths = []
const items = board.pasteboardItems
if (items && !items.isNil()) {
  const n = items.count
  for (let i = 0; i < n; i++) {
    const urlStr = items.objectAtIndex(i).stringForType($.NSPasteboardTypeFileURL)
    if (urlStr && !urlStr.isNil()) {
      const u = $.NSURL.URLWithString(urlStr)
      if (u && !u.isNil()) {
        const fp = u.filePathURL
        if (fp && !fp.isNil() && fp.path && !fp.path.isNil()) paths.push(fp.path.js)
      }
    }
  }
}
if (paths.length > 0) {
  writeStr("files\\n" + JSON.stringify(paths))
} else {
  let data = board.dataForType($.NSPasteboardTypePNG)
  if (!data || data.isNil()) {
    const tiff = board.dataForType($.NSPasteboardTypeTIFF)
    if (tiff && !tiff.isNil()) {
      const rep = $.NSBitmapImageRep.imageRepWithData(tiff)
      if (rep && !rep.isNil()) data = rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $({}))
    }
  }
  if (data && !data.isNil() && data.length > 0) {
    writeStr("image\\n")
    out.writeData(data)
  } else {
    const text = board.stringForType($.NSPasteboardTypeString)
    if (text && !text.isNil() && text.js.length > 0) {
      writeStr("text\\n" + text.js)
    }
  }
}
`

async function spawnRead(command: string[]): Promise<Uint8Array | null> {
  const proc = Bun.spawn(command, { stdin: "ignore", stdout: "pipe", stderr: "ignore" })
  const bytes = new Uint8Array(await new Response(proc.stdout).arrayBuffer())
  if ((await proc.exited) !== 0 || bytes.length === 0) return null
  return bytes
}

/**
 * Read the local desktop clipboard, preferring copied files over images (Finder also puts a
 * file's icon as TIFF on the pasteboard) and falling back to plain text.
 */
export async function readClipboard(): Promise<ClipboardContent | null> {
  if (process.platform === "darwin") {
    const raw = await spawnRead(["/usr/bin/osascript", "-l", "JavaScript", "-e", macReadClipboard])
    if (!raw) return null
    const nl = raw.indexOf(0x0a)
    if (nl < 0) return null
    const dec = new TextDecoder()
    const kind = dec.decode(raw.subarray(0, nl))
    const body = raw.subarray(nl + 1)
    if (kind === "files") {
      try {
        const paths = JSON.parse(dec.decode(body)) as unknown
        if (Array.isArray(paths) && paths.length > 0) return { kind: "files", paths: paths.filter((p): p is string => typeof p === "string") }
      } catch {
        return null
      }
      return null
    }
    if (kind === "image" && body.length > 0) return { kind: "image", png: body }
    if (kind === "text" && body.length > 0) return { kind: "text", text: dec.decode(body) }
    return null
  }

  const dec = new TextDecoder()
  if (process.env.WAYLAND_DISPLAY && Bun.which("wl-paste")) {
    const typesRaw = await spawnRead(["wl-paste", "--list-types"])
    const types = new Set((typesRaw ? dec.decode(typesRaw) : "").split(/\r?\n/).map((t) => t.trim()))
    if (types.has("text/uri-list")) {
      const uriRaw = await spawnRead(["wl-paste", "--type", "text/uri-list"])
      const paths = uriRaw ? parseUriList(dec.decode(uriRaw)) : []
      if (paths.length > 0) return { kind: "files", paths }
    }
    if (types.has("image/png")) {
      const png = await spawnRead(["wl-paste", "--type", "image/png"])
      if (png) return { kind: "image", png }
    }
    const textRaw = await spawnRead(["wl-paste", "--no-newline"])
    if (textRaw) return { kind: "text", text: dec.decode(textRaw) }
    return null
  }

  if (process.env.DISPLAY && Bun.which("xclip")) {
    const typesRaw = await spawnRead(["xclip", "-selection", "clipboard", "-t", "TARGETS", "-o"])
    const types = new Set((typesRaw ? dec.decode(typesRaw) : "").split(/\r?\n/).map((t) => t.trim()))
    if (types.has("text/uri-list")) {
      const uriRaw = await spawnRead(["xclip", "-selection", "clipboard", "-t", "text/uri-list", "-o"])
      const paths = uriRaw ? parseUriList(dec.decode(uriRaw)) : []
      if (paths.length > 0) return { kind: "files", paths }
    }
    if (types.has("image/png")) {
      const png = await spawnRead(["xclip", "-selection", "clipboard", "-t", "image/png", "-o"])
      if (png) return { kind: "image", png }
    }
    const textRaw = await spawnRead(["xclip", "-selection", "clipboard", "-o"])
    if (textRaw) return { kind: "text", text: dec.decode(textRaw) }
    return null
  }

  throw new Error("Clipboard reading needs a local desktop (wl-paste or xclip on Linux)")
}