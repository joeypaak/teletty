/** Open a URL with the system's handler (browser, mail app…). Output never reaches the terminal. */
export function openExternal(url: string) {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open"
  try {
    Bun.spawn([cmd, url], { stdin: "ignore", stdout: "ignore", stderr: "ignore" })
    return true
  } catch {
    return false
  }
}
