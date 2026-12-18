/**
 * The real Telegram backend. `src/telegram/tdlib/` is the only place that may import
 * `tdl`, `prebuilt-tdlib` or `tdlib-types`.
 */
import * as tdl from "tdl"
import type * as Td from "tdlib-types"
import { getTdjson } from "prebuilt-tdlib"
import type { Logger } from "../../log"
import type { ChatId, ChatListRef, Message, MessageId, TelegramEvent, TelegramService } from "../types"
import { mapMessage, mapUser, toTdChatList, translateUpdate } from "./map"

export interface TdlibOptions {
  apiId: number
  apiHash: string
  databaseDir: string
  filesDir: string
  /** Empty string = unencrypted database. */
  encryptionKey: string
  useTestDc: boolean
  /** TDLib's own log file. TDLib must never write to the terminal while the UI is up. */
  logFile: string
  /** 1 = errors only (default), 3–4 for --debug. */
  verbosity: number
  /** Override libtdjson location (release builds ship it next to the binary). */
  tdjsonPath?: string
  appVersion: string
}

/**
 * `tdl.configure` and TDLib's log settings are process-wide and can only be set once,
 * before the first client exists. This flag mirrors that native global state.
 */
let tdlibInitialized = false

export function initTdlib(opts: Pick<TdlibOptions, "tdjsonPath" | "logFile" | "verbosity">) {
  if (tdlibInitialized) return
  tdlibInitialized = true
  tdl.configure({ tdjson: opts.tdjsonPath ?? getTdjson(), verbosityLevel: 0 })
  tdl.execute({
    _: "setLogStream",
    log_stream: { _: "logStreamFile", path: opts.logFile, max_file_size: 10 * 1024 * 1024, redirect_stderr: false },
  })
  tdl.execute({ _: "setLogVerbosityLevel", new_verbosity_level: opts.verbosity })
}

const isNotFound = (e: unknown) => e instanceof tdl.TDLibError && e.code === 404

export class TdlibService implements TelegramService {
  private client?: tdl.Client

  constructor(
    private opts: TdlibOptions,
    private log: Logger,
  ) {}

  private get td(): tdl.Client {
    if (!this.client) throw new Error("TDLib client not started")
    return this.client
  }

  async start(emit: (event: TelegramEvent) => void) {
    initTdlib(this.opts)
    const client = tdl.createClient({
      apiId: this.opts.apiId,
      apiHash: this.opts.apiHash,
      databaseDirectory: this.opts.databaseDir,
      filesDirectory: this.opts.filesDir,
      databaseEncryptionKey: this.opts.encryptionKey,
      useTestDc: this.opts.useTestDc,
      tdlibParameters: {
        use_file_database: true,
        use_chat_info_database: true,
        use_message_database: true,
        use_secret_chats: false,
        system_language_code: Intl.DateTimeFormat().resolvedOptions().locale.split("-")[0] ?? "en",
        device_model: "teletty",
        system_version: `${process.platform} ${process.arch}`,
        application_version: this.opts.appVersion,
      },
    })
    this.client = client
    client.on("error", (e) => {
      this.log.error("tdlib client error", e)
      emit({ type: "error", message: e.message })
    })
    client.on("update", (update) => {
      for (const event of translateUpdate(update)) {
        emit(event)
        if (event.type === "auth" && event.state.kind === "ready") void this.announceMe(emit)
      }
    })
  }

  private async announceMe(emit: (event: TelegramEvent) => void) {
    try {
      const me = await this.td.invoke({ _: "getMe" })
      emit({ type: "user", user: mapUser(me) })
      emit({ type: "me", userId: me.id })
    } catch (e) {
      this.log.error("getMe failed", e)
    }
  }

  async requestQrLogin() {
    await this.td.invoke({ _: "requestQrCodeAuthentication", other_user_ids: [] })
  }

  async submitPhone(phone: string) {
    await this.td.invoke({ _: "setAuthenticationPhoneNumber", phone_number: phone })
  }

  async submitCode(code: string) {
    await this.td.invoke({ _: "checkAuthenticationCode", code })
  }

  async submitPassword(password: string) {
    await this.td.invoke({ _: "checkAuthenticationPassword", password })
  }

  async register(firstName: string, lastName: string) {
    await this.td.invoke({ _: "registerUser", first_name: firstName, last_name: lastName, disable_notification: true })
  }

  async loadChats(list: ChatListRef, limit: number) {
    try {
      await this.td.invoke({ _: "loadChats", chat_list: toTdChatList(list), limit })
    } catch (e) {
      if (!isNotFound(e)) throw e // 404 = every chat in this list is already loaded
    }
  }

  async getHistory(chatId: ChatId, fromMessageId: MessageId, limit: number): Promise<Message[]> {
    // TDLib may return fewer messages than asked (often just one on the first call), so page until we have enough.
    const out: Td.message[] = []
    let from = fromMessageId
    for (let attempt = 0; attempt < 5 && out.length < limit; attempt++) {
      const page = await this.td.invoke({ _: "getChatHistory", chat_id: chatId, from_message_id: from, offset: 0, limit: limit - out.length, only_local: false })
      const batch = page.messages.filter((m): m is Td.message => m !== null)
      if (batch.length === 0) break
      out.push(...batch)
      from = batch.at(-1)!.id
    }
    return out.map(mapMessage).reverse() // TDLib returns newest first
  }

  async sendText(chatId: ChatId, text: string) {
    await this.td.invoke({
      _: "sendMessage",
      chat_id: chatId,
      input_message_content: { _: "inputMessageText", text: { _: "formattedText", text, entities: [] } },
    })
  }

  async downloadFile(fileId: number) {
    // priority 1 = background; synchronous: false so progress arrives as updateFile.
    await this.td.invoke({ _: "downloadFile", file_id: fileId, priority: 1, offset: 0, limit: 0, synchronous: false })
  }

  async openChat(chatId: ChatId) {
    await this.td.invoke({ _: "openChat", chat_id: chatId })
  }

  async closeChat(chatId: ChatId) {
    await this.td.invoke({ _: "closeChat", chat_id: chatId })
  }

  async close() {
    if (this.client && !this.client.isClosed()) await this.client.close()
  }
}