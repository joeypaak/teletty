import { expect, test } from "bun:test"
import type * as Td from "tdlib-types"
import { mapContent, translateUpdate } from "../src/telegram/tdlib/map"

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
