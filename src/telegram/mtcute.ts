import { mkdir } from "node:fs/promises"
import { TelegramClient } from "@mtcute/bun"
import type { Message as TgMessage } from "@mtcute/bun"
import { dataDir, sessionPath, type TelegramCredentials } from "../config"
import type { Chat, ChatSource, Message } from "./types"

export function createClient(creds: TelegramCredentials) {
  return new TelegramClient({ apiId: creds.apiId, apiHash: creds.apiHash, storage: sessionPath })
}

function toMessage(m: TgMessage): Message {
  return {
    id: m.id,
    chatId: m.chat.id,
    senderName: m.isOutgoing ? "You" : m.sender.displayName,
    text: m.text || (m.media ? `[${m.media.type}]` : ""),
    date: m.date,
    outgoing: m.isOutgoing,
  }
}

/** Real Telegram account via MTProto (mtcute). Requires a prior `bun run login`. */
export class MtcuteSource implements ChatSource {
  label = "telegram"
  private client: TelegramClient

  constructor(creds: TelegramCredentials) {
    this.client = createClient(creds)
  }

  async connect() {
    await mkdir(dataDir, { recursive: true })
    // Never prompt from inside the TUI: if not authorized this throws and we tell the user to run `bun run login`.
    const me = await this.client.start({
      phone: () => Promise.reject(new Error("Not logged in. Run `bun run login` first.")),
    })
    this.label = me.username ? `@${me.username}` : me.displayName
  }

  async listChats(limit = 50) {
    const chats: Chat[] = []
    for await (const d of this.client.iterDialogs({ limit })) {
      chats.push({ id: d.peer.id, title: d.peer.displayName, unreadCount: d.unreadCount, lastMessage: d.lastMessage?.text })
    }
    return chats
  }

  async getHistory(chatId: number, limit = 50) {
    const history = await this.client.getHistory(chatId, { limit })
    return history.map(toMessage).reverse() // API returns newest first
  }

  async sendText(chatId: number, text: string) {
    return toMessage(await this.client.sendText(chatId, text))
  }

  onMessage(handler: (message: Message) => void) {
    const listener = (m: TgMessage) => handler(toMessage(m))
    this.client.onNewMessage.add(listener)
    return () => this.client.onNewMessage.remove(listener)
  }

  async close() {
    await this.client.destroy()
  }
}