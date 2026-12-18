import { readCredentials } from "../config"
import { DemoSource } from "./demo"
import { MtcuteSource } from "./mtcute"
import type { ChatSource } from "./types"

export type { Chat, ChatSource, Message } from "./types"
export { DemoSource } from "./demo"

/** Pick the data source: real Telegram when credentials exist, otherwise demo data. */
export function createSource(opts: { demo?: boolean } = {}): ChatSource {
  const creds = readCredentials()
  if (opts.demo || !creds) return new DemoSource()
  return new MtcuteSource(creds)
}