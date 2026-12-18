import { expect, test } from "bun:test"
import type * as Td from "tdlib-types"
import { mapContent, mapMessage, translateUpdate } from "../src/telegram/tdlib/map"

test("auth states", () => {
  expect(translateUpdate({ _: "updateAuthorizationState", authorization_state: { _: "authorizationStateWaitOtherDeviceConfirmation", link: "tg://login?token=x" } })).toEqual([
    { type: "auth", state: { kind: "waitQr", link: "tg://login?token=x" } },
  ])
  expect(translateUpdate({ _: "updateAuthorizationState", authorization_state: { _: "authorizationStateReady" } })).toEqual([{ type: "auth", state: { kind: "ready" } }])
})

test("chat positions and folders", () => {
  expect(
    translateUpdate({ _: "updateChatPosition", chat_id: 7, position: { _: "chatPosition", list: { _: "chatListFolder", chat_folder_id: 3 }, order: "123", is_pinned: true } }),
  ).toEqual([{ type: "chatPosition", chatId: 7, position: { list: { kind: "folder", id: 3 }, order: "123", isPinned: true } }])
})

test("text entities keep UTF-16 offsets and map types", () => {
  const content = mapContent({
    _: "messageText",
    text: {
      _: "formattedText",
      text: "hi **there** 👋",
      entities: [
        { _: "textEntity", offset: 0, length: 2, type: { _: "textEntityTypeBold" } },
        { _: "textEntity", offset: 3, length: 9, type: { _: "textEntityTypeTextUrl", url: "https://x.y" } },
        { _: "textEntity", offset: 13, length: 2, type: { _: "textEntityTypeCustomEmoji", custom_emoji_id: "1" } },
      ],
    },
  } as Td.messageText)
  expect(content).toEqual({
    kind: "text",
    text: {
      text: "hi **there** 👋",
      entities: [
        { offset: 0, length: 2, type: { kind: "bold" } },
        { offset: 3, length: 9, type: { kind: "textUrl", url: "https://x.y" } },
        { offset: 13, length: 2, type: { kind: "other", name: "CustomEmoji" } },
      ],
    },
  })
})

test("unsupported content gets a label and keeps the caption", () => {
  const content = mapContent({ _: "messagePhoto", caption: { _: "formattedText", text: "sunset", entities: [] } } as unknown as Td.MessageContent)
  expect(content).toEqual({ kind: "unsupported", label: "Photo", caption: { text: "sunset", entities: [] } })
  expect(mapContent({ _: "messageGiftedStars" } as unknown as Td.MessageContent)).toEqual({ kind: "unsupported", label: "Gifted Stars" })
})

test("non-permanent deletions are ignored; unknown updates produce nothing", () => {
  expect(translateUpdate({ _: "updateDeleteMessages", chat_id: 1, message_ids: [1], is_permanent: false, from_cache: true })).toEqual([])
  expect(translateUpdate({ _: "updateOption", name: "version", value: { _: "optionValueString", value: "1" } })).toEqual([])
})
test("chat photos and file updates", () => {
  const file = (id: number, done: boolean) => ({
    _: "file",
    id,
    local: { _: "localFile", path: done ? "/tmp/a.jpg" : "", is_downloading_completed: done },
  })
  const photo = { _: "chatPhotoInfo", small: file(7, true), big: file(8, false), minithumbnail: { _: "minithumbnail", width: 4, height: 4, data: "abc" } }
  expect(translateUpdate({ _: "updateChatPhoto", chat_id: 1, photo } as unknown as Td.Update)).toEqual([
    { type: "chatPatch", chatId: 1, patch: { photo: { fileId: 7, minithumbnail: "abc" } } },
    { type: "file", file: { id: 7, path: "/tmp/a.jpg", done: true } },
  ])
  expect(translateUpdate({ _: "updateFile", file: file(9, false) } as unknown as Td.Update)).toEqual([{ type: "file", file: { id: 9, done: false } }])
})

test("unread chat counts and where the login code went", () => {
  expect(translateUpdate({ _: "updateUnreadChatCount", chat_list: { _: "chatListFolder", chat_folder_id: 2 }, total_count: 9, unread_count: 3, unread_unmuted_count: 1, marked_as_unread_count: 0, marked_as_unread_unmuted_count: 0 } as unknown as Td.Update)).toEqual([
    { type: "unreadChats", list: { kind: "folder", id: 2 }, count: 3 },
  ])
  const waitCode = (type: string) =>
    translateUpdate({ _: "updateAuthorizationState", authorization_state: { _: "authorizationStateWaitCode", code_info: { _: "authenticationCodeInfo", phone_number: "+15550001", type: { _: type, length: 5 }, timeout: 60 } } } as unknown as Td.Update)
  expect(waitCode("authenticationCodeTypeTelegramMessage")).toEqual([{ type: "auth", state: { kind: "waitCode", phone: "+15550001", via: "app" } }])
  expect((waitCode("authenticationCodeTypeSms")[0] as { state: { via: string } }).state.via).toBe("sms")
  expect((waitCode("authenticationCodeTypeFlashCall")[0] as { state: { via: string } }).state.via).toBe("call")
})

test("replies, forwards, edits, failures and drafts", () => {
  const base = { _: "message", id: 9, chat_id: 1, sender_id: { _: "messageSenderUser", user_id: 2 }, date: 100, is_outgoing: false, content: { _: "messageText", text: { _: "formattedText", text: "hi", entities: [] } } }
  const m = mapMessage({
    ...base,
    edit_date: 120,
    reply_to: { _: "messageReplyToMessage", chat_id: 0, message_id: 5 },
    forward_info: { _: "messageForwardInfo", origin: { _: "messageOriginChannel", chat_id: -100, message_id: 1, author_signature: "" }, date: 50 },
  } as unknown as Td.message)
  expect(m).toMatchObject({ editDate: 120, replyTo: { chatId: 1, messageId: 5 }, forwardedFrom: { kind: "chat", chatId: -100 } })
  expect(translateUpdate({ _: "updateMessageSendFailed", old_message_id: 3, message: base, error: { _: "error", code: 400, message: "CHAT_WRITE_FORBIDDEN" } } as unknown as Td.Update)).toEqual([
    { type: "messageFailed", oldId: 3, message: { ...mapMessage(base as unknown as Td.message), failed: "CHAT_WRITE_FORBIDDEN" } },
  ])
  expect(translateUpdate({ _: "updateMessageEdited", chat_id: 1, message_id: 9, edit_date: 130 } as unknown as Td.Update)).toEqual([{ type: "messageEdited", chatId: 1, messageId: 9, editDate: 130 }])
  const draft = { _: "draftMessage", date: 1, reply_to: { _: "inputMessageReplyToMessage", message_id: 4 }, content: { _: "draftMessageContentText", text: { _: "formattedText", text: "wip", entities: [] } } }
  expect(translateUpdate({ _: "updateChatDraftMessage", chat_id: 1, draft_message: draft, positions: [] } as unknown as Td.Update)).toEqual([
    { type: "chatPatch", chatId: 1, patch: { draft: { text: { text: "wip", entities: [] }, replyTo: 4 } } },
  ])
})
