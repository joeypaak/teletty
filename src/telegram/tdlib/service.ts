/**
 * The real Telegram backend. `src/telegram/tdlib/` is the only place that may import
 * `tdl`, `prebuilt-tdlib` or `tdlib-types`.
 */
import * as tdl from "tdl"
import type * as Td from "tdlib-types"
import { getTdjson } from "prebuilt-tdlib"
import type { Logger } from "../../log"
import type { Topic, ChatId, ChatListRef, ChatProfile, FormattedText, Message, MessageId, OutgoingMedia, ProfileMember, ProfilePhoto, Reaction, SharedMediaTab, Sticker, StickerItem, StickerPanel, StickerSet, TelegramEvent, TelegramService } from "../types"
import { toMarkdown } from "../text"
import { mapBotCommands, mapDraft, mapActions, mapFallbackProfilePhoto, mapFile, mapMessage, mapProfilePhoto, mapReactions, mapStickerItem, mapStickerSet, mapStickerSetInfo, mapUser, patchReactions, toTdChatList, translateUpdate } from "./map"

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

/** teletty's entity back to TDLib's, for getMarkdownText. */
function toTdEntity(e: FormattedText["entities"][number]): Td.textEntity$Input[] {
  const t = e.type
  const type: Td.TextEntityType$Input | undefined =
    t.kind === "bold" ? { _: "textEntityTypeBold" }
    : t.kind === "italic" ? { _: "textEntityTypeItalic" }
    : t.kind === "underline" ? { _: "textEntityTypeUnderline" }
    : t.kind === "strikethrough" ? { _: "textEntityTypeStrikethrough" }
    : t.kind === "spoiler" ? { _: "textEntityTypeSpoiler" }
    : t.kind === "code" ? { _: "textEntityTypeCode" }
    : t.kind === "pre" ? (t.language ? { _: "textEntityTypePreCode", language: t.language } : { _: "textEntityTypePre" })
    : t.kind === "textUrl" ? { _: "textEntityTypeTextUrl", url: t.url }
    : t.kind === "mentionName" ? { _: "textEntityTypeMentionName", user_id: t.userId }
    : undefined
  return type ? [{ _: "textEntity", offset: e.offset, length: e.length, type }] : []
}

const isNotFound = (e: unknown) => e instanceof tdl.TDLibError && e.code === 404

export class TdlibService implements TelegramService {
  private client?: tdl.Client
  private emit: (event: TelegramEvent) => void = () => {}

  constructor(
    private opts: TdlibOptions,
    private log: Logger,
  ) {}

  private get td(): tdl.Client {
    if (!this.client) throw new Error("TDLib client not started")
    return this.client
  }

  async start(emit: (event: TelegramEvent) => void) {
    this.emit = emit
    initTdlib(this.opts)
    this.client = this.createClient()
  }

  /** A client on the account's database. Events from a client that has been replaced are dropped. */
  private createClient(): tdl.Client {
    const emit = (e: TelegramEvent) => {
      if (client === this.client) this.emit(e)
    }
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
    return client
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

  /**
   * TDLib refuses a phone number while a QR login is pending (AuthManager::set_phone_number),
   * and a restarted client resumes the QR login from its database. Before login, `logOut`
   * only discards that unfinished login, so log out and start a fresh client: it comes back
   * in waitPhone.
   */
  async cancelQrLogin() {
    const old = this.client
    this.client = undefined
    this.emit({ type: "auth", state: { kind: "loading" } })
    if (old && !old.isClosed()) {
      // The new client must not open the database until the old one has finished logging out.
      const closed = new Promise<void>((resolve) => {
        old.on("update", (u) => {
          if (u._ === "updateAuthorizationState" && u.authorization_state._ === "authorizationStateClosed") resolve()
        })
      })
      await old.invoke({ _: "logOut" }).catch((e) => this.log.warn("logOut before phone login failed", e))
      await closed
    }
    this.client = this.createClient()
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

  /** Terminate the session, wait for TDLib to close the database, then start a fresh client for login. */
  async logOut() {
    const old = this.client
    if (!old || old.isClosed()) {
      this.client = this.createClient()
      return
    }
    const closed = new Promise<void>((resolve) => {
      old.on("update", (u) => {
        if (u._ === "updateAuthorizationState" && u.authorization_state._ === "authorizationStateClosed") resolve()
      })
    })
    await old.invoke({ _: "logOut" })
    this.client = undefined
    this.emit({ type: "auth", state: { kind: "loading" } })
    await closed
    this.client = this.createClient()
  }

  async loadChats(list: ChatListRef, limit: number) {
    try {
      await this.td.invoke({ _: "loadChats", chat_list: toTdChatList(list), limit })
      return true
    } catch (e) {
      if (isNotFound(e)) return false // 404 = every chat in this list is already loaded
      throw e
    }
  }

  async botCommands(chatId: ChatId) {
    const { type } = await this.td.invoke({ _: "getChat", chat_id: chatId })
    const user = (user_id: number) => this.td.invoke({ _: "getUser", user_id })
    if (type._ === "chatTypePrivate") {
      if ((await user(type.user_id)).type._ !== "userTypeBot") return []
      const info = await this.td.invoke({ _: "getUserFullInfo", user_id: type.user_id })
      return mapBotCommands(info.bot_info?.commands ?? [])
    }
    const info = type._ === "chatTypeBasicGroup"
      ? await this.td.invoke({ _: "getBasicGroupFullInfo", basic_group_id: type.basic_group_id })
      : type._ === "chatTypeSupergroup" && !type.is_channel
        ? await this.td.invoke({ _: "getSupergroupFullInfo", supergroup_id: type.supergroup_id })
        : undefined
    const groups = await Promise.all((info?.bot_commands ?? []).map(async bot => {
      const profile = await user(bot.bot_user_id).catch(() => undefined)
      const username = profile?.usernames?.active_usernames[0]
      return username ? mapBotCommands(bot.commands, username) : []
    }))
    return groups.flat()
  }

  async reactions(m: Message) {
    const r = await this.td.invoke({ _: "getMessageAvailableReactions", chat_id: m.chatId, message_id: m.id, row_size: 6 })
    if (r.unavailability_reason) return []
    return [...new Set([...r.top_reactions, ...r.recent_reactions, ...r.popular_reactions]
      .flatMap(a => a.type._ === "reactionTypeEmoji" && !a.needs_premium ? [a.type.emoji] : []))]
  }

  async react(m: Message, emoji: string, remove: boolean) {
    const params = { chat_id: m.chatId, message_id: m.id, reaction_type: { _: "reactionTypeEmoji" as const, emoji } }
    if (remove) await this.td.invoke({ _: "removeMessageReaction", ...params })
    else await this.td.invoke({ _: "addMessageReaction", ...params, update_recent_reactions: true })
    await this.syncMessageReactions(m, emoji, remove)
  }

  /**
   * Re-read the message after toggling a reaction. TDLib suppresses `updateMessageInteractionInfo`
   * if the message was unloaded from memory (`!is_update_sent`), and can return empty reactions in
   * groups/supergroups when `available_reactions_generation` hasn't been synced via `viewMessages`.
   */
  private async syncMessageReactions(m: Message, emoji: string, remove: boolean) {
    let reactions: Reaction[]
    try {
      const fresh = await this.td.invoke({ _: "getMessage", chat_id: m.chatId, message_id: m.id })
      reactions = mapReactions(fresh.interaction_info)
    } catch {
      return
    }
    const reflected = remove
      ? !reactions.some((r) => r.emoji === emoji && r.chosen)
      : reactions.some((r) => r.emoji === emoji && r.chosen)
    if (reflected) {
      this.emit({ type: "reactions", chatId: m.chatId, messageId: m.id, reactions })
      return
    }
    this.emit({
      type: "reactions",
      chatId: m.chatId,
      messageId: m.id,
      reactions: patchReactions(reactions.length ? reactions : (m.reactions ?? []), emoji, remove),
    })
    void this.td
      .invoke({
        _: "viewMessages",
        chat_id: m.chatId,
        message_ids: [m.id],
        source: m.topicId ? { _: "messageSourceForumTopicHistory" } : { _: "messageSourceChatHistory" },
        force_read: false,
      })
      .catch(() => {})
  }

  async vote(m: Message, options: number[]) {
    await this.td.invoke({ _: "setPollAnswer", chat_id: m.chatId, message_id: m.id, option_ids: options })
  }

  async callback(m: Message, data: string) {
    const answer = await this.td.invoke({ _: "getCallbackQueryAnswer", chat_id: m.chatId, message_id: m.id, payload: { _: "callbackQueryPayloadData", data } })
    return { text: answer.text, url: answer.url, alert: answer.show_alert }
  }

  async topics(chatId: number) {
    const topics = new Map<number, Topic>()
    let cursor = { offset_date: 0, offset_message_id: 0, offset_forum_topic_id: 0 }
    for (;;) {
      const page = await this.td.invoke({ _: "getForumTopics", chat_id: chatId, ...cursor, limit: 100 })
      for (const t of page.topics) {
        const id = t.info.forum_topic_id
        if (!t.info.is_hidden) topics.set(id, { id, name: t.info.name, unread: t.unread_count, lastReadInboxId: t.last_read_inbox_message_id, lastReadOutboxId: t.last_read_outbox_message_id, closed: t.info.is_closed, draft: mapDraft(t.draft_message) })
      }
      if (!page.next_offset_forum_topic_id || page.next_offset_forum_topic_id === cursor.offset_forum_topic_id) break
      cursor = { offset_date: page.next_offset_date, offset_message_id: page.next_offset_message_id, offset_forum_topic_id: page.next_offset_forum_topic_id }
    }
    return [...topics.values()]
  }

  async searchMessages(query: string, chatId?: number, offset = "") {
    if (chatId !== undefined) {
      const page = await this.td.invoke({ _: "searchChatMessages", query, chat_id: chatId, from_message_id: Number(offset), limit: 30 })
      return { messages: page.messages.map(mapMessage), next: page.next_from_message_id ? String(page.next_from_message_id) : undefined }
    }
    const page = await this.td.invoke({ _: "searchMessages", query, offset, limit: 30 })
    return { messages: page.messages.map(mapMessage), next: page.next_offset || undefined }
  }
  async getHistory(chatId: ChatId, fromMessageId: MessageId, limit: number, topicId?: number): Promise<Message[]> {
    // TDLib may return fewer messages than asked (often just one on the first call), so page until we have enough.
    const out: Td.message[] = []
    let from = fromMessageId
    for (let attempt = 0; attempt < 5 && out.length < limit; attempt++) {
      const page = topicId ? await this.td.invoke({ _: "getForumTopicHistory", chat_id: chatId, forum_topic_id: topicId, from_message_id: from, offset: 0, limit: limit - out.length + 1 })
        : await this.td.invoke({ _: "getChatHistory", chat_id: chatId, from_message_id: from, offset: 0, limit: limit - out.length, only_local: false })
      const batch = page.messages.filter((m): m is Td.message => m !== null && (!from || m.id < from))
      if (batch.length === 0) break
      out.push(...batch)
      from = batch.at(-1)!.id
    }
    return out.map(mapMessage).reverse() // TDLib returns newest first
  }

  async getHistoryNewer(chatId: ChatId, afterMessageId: MessageId, limit: number, topicId?: number): Promise<{ messages: Message[]; reachedEnd: boolean }> {
    const out: Td.message[] = []
    let after = afterMessageId
    let reachedEnd = false
    for (let attempt = 0; attempt < 5 && out.length < limit; attempt++) {
      const want = Math.min(99, limit - out.length)
      const page = topicId
        ? await this.td.invoke({ _: "getForumTopicHistory", chat_id: chatId, forum_topic_id: topicId, from_message_id: after, offset: -want, limit: want + 1 })
        : await this.td.invoke({ _: "getChatHistory", chat_id: chatId, from_message_id: after, offset: -want, limit: want + 1, only_local: false })
      const batch = page.messages.filter((m): m is Td.message => m !== null && m.id > after)
      if (batch.length === 0) {
        reachedEnd = true
        break
      }
      for (let i = batch.length - 1; i >= 0; i--) out.push(batch[i]!)
      after = batch[0]!.id
    }
    return { messages: out.map(mapMessage), reachedEnd }
  }

  /** Telegram-style markdown → formattedText, with TDLib's own parser (synchronous, no network). */
  private markdown(text: string): Td.formattedText$Input {
    const parsed = tdl.execute({ _: "parseMarkdown", text: { _: "formattedText", text, entities: [] } })
    return parsed && parsed._ === "formattedText" ? (parsed as Td.formattedText$Input) : { _: "formattedText", text, entities: [] }
  }

  /**
   * TDLib's getMarkdownText handles escaping, but gives up (returns the plain text with the
   * entities still attached) on some nesting, e.g. bold split around italic. Then use our own.
   */
  toMarkdown(ft: FormattedText): string {
    if (ft.entities.length === 0) return ft.text
    const back = tdl.execute({ _: "getMarkdownText", text: { _: "formattedText", text: ft.text, entities: ft.entities.flatMap(toTdEntity) } })
    if (back && back._ === "formattedText" && (back as Td.formattedText).entities.length === 0) return (back as Td.formattedText).text
    return toMarkdown(ft)
  }

  async sendText(chatId: ChatId, text: string, replyTo?: MessageId, topicId?: number) {
    await this.td.invoke({
      _: "sendMessage",
      topic_id: topicId ? { _: "messageTopicForum", forum_topic_id: topicId } : undefined,
      chat_id: chatId,
      reply_to: replyTo ? { _: "inputMessageReplyToMessage", message_id: replyTo } : undefined,
      input_message_content: { _: "inputMessageText", text: this.markdown(text), clear_draft: true },
    })
  }

  async stickerPanel(): Promise<StickerPanel> {
    const [favorites, recent, sets] = await Promise.all([
      this.td.invoke({ _: "getFavoriteStickers" }),
      this.td.invoke({ _: "getRecentStickers", is_attached: false }),
      this.td.invoke({ _: "getInstalledStickerSets", sticker_type: { _: "stickerTypeRegular" } }),
    ])
    return { favorites: favorites.stickers.map(mapStickerItem), recent: recent.stickers.map(mapStickerItem), sets: sets.sets.map(mapStickerSetInfo) }
  }

  async stickerSet(setId: string): Promise<StickerSet> {
    return mapStickerSet(await this.td.invoke({ _: "getStickerSet", set_id: setId }))
  }

  async searchStickers(query: string, chatId?: ChatId) {
    const found = await this.td.invoke({ _: "getStickers", sticker_type: { _: "stickerTypeRegular" }, query, limit: 100, chat_id: chatId ?? 0 })
    return found.stickers.map(mapStickerItem)
  }

  async sendSticker(chatId: ChatId, sticker: StickerItem, replyTo?: MessageId, topicId?: number) {
    await this.td.invoke({
      _: "sendMessage",
      chat_id: chatId,
      topic_id: topicId ? { _: "messageTopicForum", forum_topic_id: topicId } : undefined,
      reply_to: replyTo ? { _: "inputMessageReplyToMessage", message_id: replyTo } : undefined,
      input_message_content: {
        _: "inputMessageSticker",
        sticker: { _: "inputSticker", sticker: { _: "inputFileId", id: sticker.file.id }, width: sticker.width, height: sticker.height },
        emoji: sticker.emoji,
      },
    })
  }

  async installStickerSet(setId: string, installed: boolean) {
    await this.td.invoke({ _: "changeStickerSet", set_id: setId, is_installed: installed, is_archived: false })
  }

  async setFavoriteSticker(sticker: Sticker, favorite: boolean) {
    const input = { _: "inputFileId" as const, id: sticker.file.id }
    await this.td.invoke(favorite ? { _: "addFavoriteSticker", sticker: input } : { _: "removeFavoriteSticker", sticker: input })
  }

  async removeRecentSticker(sticker: Sticker) {
    await this.td.invoke({ _: "removeRecentSticker", is_attached: false, sticker: { _: "inputFileId", id: sticker.file.id } })
  }

  private inputMedia(item: OutgoingMedia, caption?: Td.formattedText$Input): Td.InputMessageContent$Input {
    const file: Td.inputFileLocal$Input = { _: "inputFileLocal", path: item.path }
    switch (item.kind) {
      case "photo":
        return {
          _: "inputMessagePhoto",
          photo: { _: "inputPhoto", photo: file, width: item.width, height: item.height },
          caption,
          has_spoiler: item.spoiler,
        }
      case "video":
        return {
          _: "inputMessageVideo",
          video: { _: "inputVideo", video: file, width: item.width, height: item.height, supports_streaming: true },
          caption,
          has_spoiler: item.spoiler,
        }
      case "animation":
        return {
          _: "inputMessageAnimation",
          animation: { _: "inputAnimation", animation: file, width: item.width, height: item.height },
          caption,
          has_spoiler: item.spoiler,
        }
      case "document":
        return {
          _: "inputMessageDocument",
          document: { _: "inputDocument", document: file, disable_content_type_detection: true },
          caption,
        }
    }
  }

  async sendMedia(chatId: ChatId, items: OutgoingMedia[], caption?: string, replyTo?: MessageId, topicId?: number) {
    if (items.length === 0) return
    const topic = topicId ? { _: "messageTopicForum" as const, forum_topic_id: topicId } : undefined
    const reply = replyTo ? { _: "inputMessageReplyToMessage" as const, message_id: replyTo } : undefined
    const cap = caption?.trim() ? this.markdown(caption.trim()) : undefined

    const visualAlbum = items.length > 1 && items.length <= 10 && items.every((i) => i.kind === "photo" || i.kind === "video")
    const docAlbum = items.length > 1 && items.length <= 10 && items.every((i) => i.kind === "document")
    if (visualAlbum || docAlbum) {
      await this.td.invoke({
        _: "sendMessageAlbum",
        chat_id: chatId,
        topic_id: topic,
        reply_to: reply,
        input_message_contents: items.map((item, idx) => this.inputMedia(item, idx === 0 ? cap : undefined)),
      })
    } else {
      for (let idx = 0; idx < items.length; idx++) {
        await this.td.invoke({
          _: "sendMessage",
          chat_id: chatId,
          topic_id: topic,
          reply_to: idx === 0 ? reply : undefined,
          input_message_content: this.inputMedia(items[idx]!, idx === 0 ? cap : undefined),
        })
      }
    }
    if (cap || replyTo) await this.setDraft(chatId, "", undefined, topicId)
  }

  async editText(chatId: ChatId, messageId: MessageId, text: string) {
    await this.td.invoke({
      _: "editMessageText",
      chat_id: chatId,
      message_id: messageId,
      input_message_content: { _: "inputMessageText", text: this.markdown(text), clear_draft: false },
    })
  }

  async deleteMessages(chatId: ChatId, messageIds: MessageId[], forEveryone: boolean) {
    await this.td.invoke({ _: "deleteMessages", chat_id: chatId, message_ids: messageIds, revoke: forEveryone })
  }

  async forwardMessages(toChatId: ChatId, fromChatId: ChatId, messageIds: MessageId[]) {
    await this.td.invoke({ _: "forwardMessages", chat_id: toChatId, from_chat_id: fromChatId, message_ids: messageIds, send_copy: false, remove_caption: false })
  }

  async setDraft(chatId: ChatId, text: string, replyTo?: MessageId, topicId?: number) {
    await this.td.invoke({
      _: "setChatDraftMessage",
      topic_id: topicId ? { _: "messageTopicForum", forum_topic_id: topicId } : undefined,
      chat_id: chatId,
      draft_message:
        text || replyTo
          ? {
              _: "draftMessage",
              reply_to: replyTo ? { _: "inputMessageReplyToMessage", message_id: replyTo } : undefined,
              date: 0,
              content: { _: "draftMessageContentText", text: this.markdown(text) },
            }
          : undefined,
    })
  }

  async getMessage(chatId: ChatId, messageId: MessageId) {
    return mapMessage(await this.td.invoke({ _: "getMessage", chat_id: chatId, message_id: messageId }))
  }

  async messageActions(chatId: ChatId, messageId: MessageId) {
    return mapActions(await this.td.invoke({ _: "getMessageProperties", chat_id: chatId, message_id: messageId }))
  }

  async messageLink(chatId: ChatId, messageId: MessageId) {
    return (await this.td.invoke({ _: "getMessageLink", chat_id: chatId, message_id: messageId, media_timestamp: 0, for_album: false, in_message_thread: false })).link
  }

  async searchChats(query: string): Promise<ChatId[]> {
    const q = query.trim().replace(/^@/, "")
    if (!q) return []
    const out: ChatId[] = []
    const add = (ids: number[]) => {
      for (const id of ids) if (!out.includes(id)) out.push(id)
    }
    const [local, contacts] = await Promise.all([
      this.td.invoke({ _: "searchChats", query: q, limit: 20 }),
      this.td.invoke({ _: "searchContacts", query: q, limit: 10 }),
    ])
    add(local.chat_ids)
    for (const userId of contacts.user_ids) add([(await this.td.invoke({ _: "createPrivateChat", user_id: userId, force: false })).id])
    // Public usernames need at least a few characters; the server rejects shorter queries.
    if (q.length >= 4) add((await this.td.invoke({ _: "searchPublicChats", query: q }).catch(() => ({ chat_ids: [] as number[] }))).chat_ids)
    else add((await this.td.invoke({ _: "searchChatsOnServer", query: q, limit: 20 }).catch(() => ({ chat_ids: [] as number[] }))).chat_ids)
    return out
  }

  /**
   * Without `wait`, TDLib answers at once and progress arrives as updateFile. A file that is
   * already on disk gets no updateFile, so the answer is emitted too.
   */
  async downloadFile(fileId: number, opts: { priority?: number; wait?: boolean } = {}) {
    const file = await this.td.invoke({ _: "downloadFile", file_id: fileId, priority: opts.priority ?? 1, offset: 0, limit: 0, synchronous: opts.wait ?? false })
    const info = mapFile(file)
    this.emit({ type: "file", file: info })
    return info
  }

  async cancelDownload(fileId: number) {
    await this.td.invoke({ _: "cancelDownloadFile", file_id: fileId, only_if_pending: false })
  }

  /** TDLib's own garbage collector: by size only (no age limit), never thumbnails or profile photos. */
  async trimCache(bytes: number) {
    await this.td.invoke({ _: "optimizeStorage", size: bytes, ttl: 365 * 24 * 3600, count: -1, immunity_delay: -1, return_deleted_file_statistics: true, chat_limit: 0 })
  }

  async pinChat(chatId: ChatId, list: ChatListRef, pinned: boolean) {
    await this.td.invoke({ _: "toggleChatIsPinned", chat_list: toTdChatList(list), chat_id: chatId, is_pinned: pinned })
  }

  async archiveChat(chatId: ChatId, archived: boolean) {
    await this.td.invoke({ _: "addChatToList", chat_id: chatId, chat_list: archived ? { _: "chatListArchive" } : { _: "chatListMain" } })
  }

  async markChatRead(chatId: ChatId, read: boolean, lastMessageId?: MessageId) {
    await this.td.invoke({ _: "toggleChatIsMarkedAsUnread", chat_id: chatId, is_marked_as_unread: !read })
    if (read && lastMessageId) {
      await this.td.invoke({ _: "viewMessages", chat_id: chatId, message_ids: [lastMessageId], force_read: true })
    }
  }

  async muteChat(chatId: ChatId, muted: boolean) {
    await this.td.invoke({
      _: "setChatNotificationSettings",
      chat_id: chatId,
      notification_settings: {
        _: "chatNotificationSettings",
        use_default_mute_for: false,
        mute_for: muted ? 2147483647 : 0,
        use_default_sound: true,
        sound_id: "0",
        use_default_show_preview: true,
        show_preview: true,
        use_default_mute_stories: true,
        mute_stories: false,
        use_default_story_sound: true,
        story_sound_id: "0",
        use_default_show_story_poster: true,
        show_story_poster: true,
        use_default_disable_pinned_message_notifications: true,
        disable_pinned_message_notifications: false,
        use_default_disable_mention_notifications: true,
        disable_mention_notifications: false,
      },
    })
  }

  async leaveChat(chatId: ChatId) {
    await this.td.invoke({ _: "leaveChat", chat_id: chatId })
  }

  private userStatus(status: Td.UserStatus, userId: number, type: Td.UserType): string {
    if (userId === 777000) return "service notifications"
    if (type._ === "userTypeBot") return "bot"
    switch (status._) {
      case "userStatusOnline": return "online"
      case "userStatusRecently": return "last seen recently"
      case "userStatusLastWeek": return "last seen within a week"
      case "userStatusLastMonth": return "last seen within a month"
      case "userStatusOffline": {
        const d = new Date(status.was_online * 1000)
        return `last seen ${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
      }
      default: return "offline"
    }
  }

  private async mapMember(m: Td.chatMember): Promise<ProfileMember | undefined> {
    if (m.member_id._ !== "messageSenderUser") return undefined
    const uid = m.member_id.user_id
    const role: ProfileMember["role"] =
      m.status._ === "chatMemberStatusCreator" ? "owner" : m.status._ === "chatMemberStatusAdministrator" ? "admin" : undefined
    try {
      const u = await this.td.invoke({ _: "getUser", user_id: uid })
      const name = [u.first_name, u.last_name].filter(Boolean).join(" ") || u.usernames?.active_usernames[0] || `User ${uid}`
      return {
        userId: uid,
        name,
        status: this.userStatus(u.status, u.id, u.type),
        role,
        photo: u.profile_photo ? { fileId: u.profile_photo.small.id, minithumbnail: u.profile_photo.minithumbnail?.data } : undefined,
      }
    } catch {
      return { userId: uid, name: `User ${uid}`, role }
    }
  }

  private collectProfilePhotos(candidates: (Td.chatPhoto | undefined)[], fallback?: Td.chatPhotoInfo | Td.profilePhoto): ProfilePhoto[] | undefined {
    const seen = new Set<string>()
    const out: ProfilePhoto[] = []
    for (const raw of candidates) {
      if (!raw || seen.has(raw.id)) continue
      const mapped = mapProfilePhoto(raw)
      if (!mapped) continue
      seen.add(raw.id)
      out.push(mapped)
      for (const s of raw.sizes) {
        if (s.photo.local.is_downloading_completed && s.photo.local.path) {
          this.emit({ type: "file", file: mapFile(s.photo) })
        }
      }
    }
    if (out.length === 0 && fallback) {
      out.push(mapFallbackProfilePhoto(fallback))
      for (const f of [fallback.small, fallback.big]) {
        if (f.local.is_downloading_completed && f.local.path) {
          this.emit({ type: "file", file: mapFile(f) })
        }
      }
    }
    return out.length > 0 ? out : undefined
  }

  private async chatPhotoHistory(chatId: ChatId): Promise<Td.chatPhoto[]> {
    try {
      const res = await this.td.invoke({
        _: "searchChatMessages",
        chat_id: chatId,
        query: "",
        from_message_id: 0,
        offset: 0,
        limit: 50,
        filter: { _: "searchMessagesFilterChatPhoto" },
      })
      const photos: Td.chatPhoto[] = []
      for (const m of res.messages) {
        if (m.content._ === "messageChatChangePhoto") photos.push(m.content.photo)
      }
      return photos
    } catch {
      return []
    }
  }

  async getUserProfile(userId: number, chatId?: ChatId): Promise<ChatProfile> {
    const [u, full, history] = await Promise.all([
      this.td.invoke({ _: "getUser", user_id: userId }),
      this.td.invoke({ _: "getUserFullInfo", user_id: userId }),
      this.td.invoke({ _: "getUserProfilePhotos", user_id: userId, offset: 0, limit: 100 }).catch(() => undefined),
    ])
    const title = [u.first_name, u.last_name].filter(Boolean).join(" ") || `User ${userId}`
    const username = u.usernames?.active_usernames[0]
    const photos = this.collectProfilePhotos(
      [full.personal_photo, full.photo, full.public_photo, ...(history?.photos ?? [])],
      u.profile_photo,
    )
    return {
      chatId,
      userId,
      title,
      kind: "private",
      subtitle: this.userStatus(u.status, u.id, u.type),
      verified: !!u.verification_status?.is_verified,
      photo: u.profile_photo ? { fileId: u.profile_photo.small.id, minithumbnail: u.profile_photo.minithumbnail?.data } : undefined,
      photos,
      bio: full.bio?.text || undefined,
      username: username || undefined,
      phone: u.phone_number ? `+${u.phone_number.replace(/^\+/, "")}` : undefined,
    }
  }

  async getChatProfile(chatId: ChatId): Promise<ChatProfile> {
    const chat = await this.td.invoke({ _: "getChat", chat_id: chatId })
    const photo = chat.photo ? { fileId: chat.photo.small.id, minithumbnail: chat.photo.minithumbnail?.data } : undefined
    if (chat.type._ === "chatTypePrivate") {
      return this.getUserProfile(chat.type.user_id, chatId)
    }
    if (chat.type._ === "chatTypeBasicGroup") {
      const [bg, full, history] = await Promise.all([
        this.td.invoke({ _: "getBasicGroup", basic_group_id: chat.type.basic_group_id }),
        this.td.invoke({ _: "getBasicGroupFullInfo", basic_group_id: chat.type.basic_group_id }),
        this.chatPhotoHistory(chatId),
      ])
      const members = (await Promise.all(full.members.slice(0, 50).map((m) => this.mapMember(m)))).filter(
        (m): m is ProfileMember => !!m,
      )
      return {
        chatId,
        title: chat.title,
        kind: "group",
        subtitle: `${bg.member_count} ${bg.member_count === 1 ? "member" : "members"}`,
        photo,
        photos: this.collectProfilePhotos([full.photo, ...history], chat.photo),
        bio: full.description || undefined,
        inviteLink: full.invite_link?.invite_link || undefined,
        memberCount: bg.member_count,
        members,
        canLeave: true,
      }
    }
    if (chat.type._ === "chatTypeSupergroup") {
      const [sg, full, history] = await Promise.all([
        this.td.invoke({ _: "getSupergroup", supergroup_id: chat.type.supergroup_id }),
        this.td.invoke({ _: "getSupergroupFullInfo", supergroup_id: chat.type.supergroup_id }),
        this.chatPhotoHistory(chatId),
      ])
      const count = full.member_count || sg.member_count
      const unit = sg.is_channel ? (count === 1 ? "subscriber" : "subscribers") : count === 1 ? "member" : "members"
      let members: ProfileMember[] | undefined
      if (!sg.is_channel && full.can_get_members) {
        try {
          const res = await this.td.invoke({
            _: "getSupergroupMembers",
            supergroup_id: chat.type.supergroup_id,
            filter: { _: "supergroupMembersFilterRecent" },
            offset: 0,
            limit: 50,
          })
          members = (await Promise.all(res.members.map((m) => this.mapMember(m)))).filter((m): m is ProfileMember => !!m)
        } catch {
          // No member-list permission.
        }
      }
      return {
        chatId,
        title: chat.title,
        kind: sg.is_channel ? "channel" : "supergroup",
        subtitle: count > 0 ? `${count} ${unit}` : sg.is_channel ? "channel" : "group",
        verified: !!sg.verification_status?.is_verified,
        photo,
        photos: this.collectProfilePhotos([full.photo, ...history], chat.photo),
        bio: full.description || undefined,
        username: sg.usernames?.active_usernames[0] || undefined,
        inviteLink: full.invite_link?.invite_link || undefined,
        memberCount: count || undefined,
        members,
        canLeave: true,
      }
    }
    return { chatId, title: chat.title, kind: "secret", subtitle: "secret chat", photo, photos: this.collectProfilePhotos([], chat.photo) }
  }

  async getSharedMedia(chatId: ChatId, tab: SharedMediaTab): Promise<Message[]> {
    const filter: Td.SearchMessagesFilter$Input =
      tab === "media"
        ? { _: "searchMessagesFilterPhotoAndVideo" }
        : tab === "links"
          ? { _: "searchMessagesFilterUrl" }
          : { _: "searchMessagesFilterDocument" }
    const res = await this.td.invoke({
      _: "searchChatMessages",
      chat_id: chatId,
      query: "",
      from_message_id: 0,
      offset: 0,
      limit: 30,
      filter,
    })
    return res.messages.map(mapMessage)
  }

  async openChat(chatId: ChatId) {
    await this.td.invoke({ _: "openChat", chat_id: chatId })
  }

  async viewMessages(chatId: ChatId, messageIds: MessageId[], topicId?: number) {
    await this.td.invoke({ _: "viewMessages", chat_id: chatId, message_ids: messageIds, source: topicId ? { _: "messageSourceForumTopicHistory" } : { _: "messageSourceChatHistory" }, force_read: true })
  }

  async closeChat(chatId: ChatId) {
    await this.td.invoke({ _: "closeChat", chat_id: chatId })
  }

  async close() {
    if (this.client && !this.client.isClosed()) await this.client.close()
  }
}