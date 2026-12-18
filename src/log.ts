import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs"
import { dirname } from "node:path"

export interface Logger {
  debug(message: string, ...data: unknown[]): void
  info(message: string, ...data: unknown[]): void
  warn(message: string, ...data: unknown[]): void
  error(message: string, ...data: unknown[]): void
}

export const nullLogger: Logger = { debug() {}, info() {}, warn() {}, error() {} }

const MAX_BYTES = 5 * 1024 * 1024
const levels = ["debug", "info", "warn", "error"] as const

const format = (d: unknown) =>
  d instanceof Error ? (d.stack ?? d.message) : typeof d === "string" ? d : Bun.inspect(d, { depth: 4, colors: false })

/**
 * Append-only file logger with one rotated backup (`teletty.log.1`).
 * Writes are synchronous so nothing is lost on crash; volume is low.
 * Never writes to the terminal: the TUI owns stdout/stderr.
 */
export function createFileLogger(path: string, minLevel: (typeof levels)[number] = "info"): Logger {
  mkdirSync(dirname(path), { recursive: true })
  const min = levels.indexOf(minLevel)
  let written = 0
  try {
    written = statSync(path).size
  } catch {}

  const write = (level: (typeof levels)[number], message: string, data: unknown[]) => {
    if (levels.indexOf(level) < min) return
    const line = `${new Date().toISOString()} ${level.toUpperCase()} ${[message, ...data.map(format)].join(" ")}\n`
    try {
      if (written + line.length > MAX_BYTES) {
        renameSync(path, `${path}.1`)
        written = 0
      }
      appendFileSync(path, line)
      written += line.length
    } catch {
      // Logging must never crash the app.
    }
  }

  return {
    debug: (m, ...d) => write("debug", m, d),
    info: (m, ...d) => write("info", m, d),
    warn: (m, ...d) => write("warn", m, d),
    error: (m, ...d) => write("error", m, d),
  }
}