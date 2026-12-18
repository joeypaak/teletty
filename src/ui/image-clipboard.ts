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