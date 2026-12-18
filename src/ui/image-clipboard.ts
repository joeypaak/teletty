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