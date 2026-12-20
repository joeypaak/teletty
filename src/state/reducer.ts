import type { Topic, AuthState, Chat, ChatId, ChatListRef, ConnectionState, FileInfo, Folder, Message, MessageId, TelegramEvent, User, UserId } from "../telegram/types"

/** Telegram-derived state. Mutated only by `reduce`. */
export interface TelegramState {
  auth: AuthState
  connection: ConnectionState
  meId?: UserId
  users: Record<UserId, User>
  chats: Record<ChatId, Chat>
  forums: Record<number, boolean>
  /** Per-group member send override (`supergroup:<id>` / `basicGroup:<id>`). */
  memberCanSend: Record<string, boolean | "default">
  topics: Record<number, Topic[]>
  folders: Folder[]
  /** Loaded history per chat, oldest first, no duplicates. */
  messages: Record<ChatId, Message[]>
  files: Record<number, FileInfo>
  /** Chats whose history is loaded back to the first message. */
  historyStart: Record<string, boolean>
  /** Chats (or topics) currently viewing an older unread window not yet attached to the live bottom. */
  historyDetached: Record<string, boolean>
  /** Lists (by `listKey`) whose chats are all loaded. */
  listsComplete: Record<string, boolean>
  /** Chats with unread messages, per list (by `listKey`). */
  unreadChats: Record<string, number>
  /** Messages fetched on their own (reply targets), by `messageKey`. Kept out of the history so paging stays gap-free. */
  loose: Record<string, Message>
  /** Errors not yet shown to the user. The UI drains these into toasts. */
  errors: string[]
}

export const initialTelegramState = (): TelegramState => ({
  auth: { kind: "loading" },
  connection: "connecting",
  users: {},
  chats: {},
  forums: {}, memberCanSend: {}, topics: {},
  folders: [],
  messages: {},
  files: {},
  historyStart: {},
  historyDetached: {},
  listsComplete: {},
  unreadChats: {},
  loose: {},
  errors: [],
})

export const sameList = (a: ChatListRef, b: ChatListRef) =>
  a.kind === b.kind && (a.kind !== "folder" || (b.kind === "folder" && a.id === b.id))

/** A stable string key for a chat list: "main", "archive", "folder:3". */
export const listKey = (l: ChatListRef) => (l.kind === "folder" ? `folder:${l.id}` : l.kind)

export const messageKey = (chatId: ChatId, id: MessageId) => `${chatId}:${id}`

/** A message from the loaded history or fetched on its own. */
export function findMessage(state: TelegramState, chatId: ChatId, id: MessageId): Message | undefined {
  return state.messages[chatId]?.find((m) => m.id === id) ?? state.loose[messageKey(chatId, id)]
}

/** Insert messages into a sorted, de-duplicated list. Replaces existing ids. */
function mergeMessages(list: Message[], incoming: Message[]) {
  for (const m of incoming) {
    const i = list.findIndex((x) => x.id === m.id)
    if (i >= 0) list[i] = m
    else {
      let at = list.length
      while (at > 0 && list[at - 1]!.id > m.id) at--
      list.splice(at, 0, m)
    }
  }
}

function replaceMessage(state: TelegramState, chatId: ChatId, id: MessageId, update: (m: Message) => Message | undefined) {
  const list = state.messages[chatId]
  const i = list?.findIndex((m) => m.id === id) ?? -1
  if (list && i >= 0) {
    const next = update(list[i]!)
    if (next) list[i] = next
    else list.splice(i, 1)
  }
  const chat = state.chats[chatId]
  if (chat?.lastMessage?.id === id) chat.lastMessage = update(chat.lastMessage)
}

/**
 * Apply one event. Written in mutable style: call it inside Solid's `produce`,
 * or on a plain object in tests.
 */
export function reduce(state: TelegramState, event: TelegramEvent): void {
  switch (event.type) {
    case "auth":
      state.auth = event.state
      return
    case "connection":
      state.connection = event.state
      return
    case "me":
      state.meId = event.userId
      return
    case "user":
      state.users[event.user.id] = event.user
      return
    case "forum":
      state.forums[event.groupId] = event.enabled
      for (const c of Object.values(state.chats)) if (c.groupId === event.groupId) c.isForum = event.enabled
      return
    case "memberCanSend":
      state.memberCanSend[`${event.scope}:${event.id}`] = event.canSend
      return
    case "topics":
      state.topics[event.chatId] = event.topics
      return
    case "topicPatch": {
      const topic = state.topics[event.chatId]?.find((t) => t.id === event.topicId)
      if (topic) Object.assign(topic, event.patch)
      return
    }
    case "reactions":
      replaceMessage(state, event.chatId, event.messageId, m => ({ ...m, reactions: event.reactions }))
      return
    case "chat": {
      const existing = state.chats[event.chat.id]
      state.chats[event.chat.id] = existing ? { ...existing, ...event.chat } : event.chat
      const chat = state.chats[event.chat.id]!
      if (chat.groupId) chat.isForum = state.forums[chat.groupId] ?? chat.isForum
      return
    }
    case "chatPatch": {
      const chat = state.chats[event.chatId]
      if (chat) Object.assign(chat, event.patch)
      return
    }
    case "chatPosition": {
      const chat = state.chats[event.chatId]
      if (!chat) return
      const rest = chat.positions.filter((p) => !sameList(p.list, event.position.list))
      chat.positions = event.position.order === "0" ? rest : [...rest, event.position]
      return
    }
    case "folders":
      state.folders = event.folders
      return
    case "newMessage": {
      const { message } = event
      const key = message.topicId ? messageKey(message.chatId, message.topicId) : String(message.chatId)
      if (state.messages[message.chatId] && !state.historyDetached[key]) {
        mergeMessages(state.messages[message.chatId]!, [message])
      }
      const chat = state.chats[message.chatId]
      if (chat && (!chat.lastMessage || chat.lastMessage.id <= message.id)) chat.lastMessage = message
      return
    }
    case "messageSent":
      replaceMessage(state, event.message.chatId, event.oldId, () => undefined)
      reduce(state, { type: "newMessage", message: event.message })
      return
    case "messageFailed":
      replaceMessage(state, event.message.chatId, event.oldId, () => undefined)
      reduce(state, { type: "newMessage", message: event.message })
      return
    case "messageEdited":
      replaceMessage(state, event.chatId, event.messageId, (m) => ({ ...m, editDate: event.editDate, buttons: event.buttons }))
      return
    case "messageLoaded":
      state.loose[messageKey(event.message.chatId, event.message.id)] = event.message
      return
    case "messageContent":
      replaceMessage(state, event.chatId, event.messageId, (m) => ({ ...m, content: event.content }))
      return
    case "messagesDeleted":
      for (const id of event.messageIds) replaceMessage(state, event.chatId, id, () => undefined)
      return
    case "history": {
      const key = event.topicId ? messageKey(event.chatId, event.topicId) : String(event.chatId)
      if (event.replace) {
        if (event.topicId !== undefined) {
          state.messages[event.chatId] = (state.messages[event.chatId] ?? []).filter((m) => m.topicId !== event.topicId)
          mergeMessages(state.messages[event.chatId]!, event.messages)
        } else {
          state.messages[event.chatId] = []
          mergeMessages(state.messages[event.chatId]!, event.messages)
        }
        delete state.historyStart[key]
      } else {
        mergeMessages((state.messages[event.chatId] ??= []), event.messages)
      }
      if (event.reachedStart) state.historyStart[key] = true
      if (event.detached !== undefined) {
        if (event.detached) state.historyDetached[key] = true
        else delete state.historyDetached[key]
      }
      return
    }
    case "chatListEnd":
      state.listsComplete[listKey(event.list)] = true
      return
    case "unreadChats":
      state.unreadChats[listKey(event.list)] = event.count
      return
    case "file":
      state.files[event.file.id] = event.file
      return
    case "error":
      state.errors.push(event.message)
      return
  }
}