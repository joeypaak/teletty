# teletty

Telegram TUI client. Bun + OpenTUI (Solid bindings) + TDLib (via `tdl` and `prebuilt-tdlib`).
Every product and technical decision is in `docs/PLAN.md`. Read it before changing behaviour, and update it when a decision changes.

## Layout

- `src/index.tsx`: entry point. Reads flags (`--demo`, `--debug`, `--test-dc`), config and credentials, then renders `<Root>`.
- `src/app.tsx`: `Root` (keymap and theme providers) and `App` (layout, global commands).
- `src/telegram/types.ts`: teletty's domain model, `TelegramEvent`s and the `TelegramService` interface. UI and state depend only on these.
- `src/telegram/tdlib/`: the real backend. **The only place that may import `tdl`, `prebuilt-tdlib` or `tdlib-types`.** `map.ts` is the pure TDLib → domain translation; `service.ts` does the I/O.
- `src/telegram/demo.ts`: offline backend for `--demo`, `--demo-login` and tests. It emits the same events as TDLib, including a login flow (`loggedOut`, `password`, `scanQr()`).
- `src/telegram/text.ts`: pure FormattedText helpers (slicing, code/quote blocks, spoiler masking).
- `src/state/reducer.ts`: `reduce(state, event)`, the only way Telegram state changes.
- `src/state/store.ts`: the Solid store and actions. Actions call `TelegramService` and feed results back in as events.
- `src/state/ui.ts`: UI-only state (overlay stack, toasts).
- `src/state/prefs.ts`: in-app choices (sidebar visibility and width, message layout), saved to `preferences.json`; config.toml supplies the defaults and is never written.
- `src/state/selectors.ts`: derived data (chat ordering, display names, previews, message grouping).
- `src/state/compose.ts`: the message box's state (text, staged attachments, reply, edit, selected message, revealed spoilers).
- `src/ui/`: components. `theme.tsx` holds the color tokens, `keys.ts` the shortcut table, `overlay-host.tsx` the dialogs, `toast-host.tsx` the toasts, `messages.tsx` the list and bubble layouts, `avatar.tsx` profile pictures with an initials fallback, `rich-text.tsx` TDLib entities → styled text, `auth-screen.tsx` QR/phone login, `folder-tabs.tsx` the folder bar, `secret-input.tsx` the masked password field, `composer.tsx` the message box and attachment strip, `attachments.ts` & `attach-picker.tsx` file attachment staging and scrollable picker, `image-clipboard.ts` desktop PNG copy/paste, `menu.tsx` menus and choice dialogs, `settings.tsx` the settings dialog, `chat-picker.tsx` Ctrl+K search and the forward picker, `chat-preview.tsx` non-marking chat preview, `profile-sheet.tsx` chat/user profile sheet with Members/Media/Links/Files, `message-search.tsx` in-chat and global search, `reaction-picker.tsx` full emoji reaction grid, `sticker-picker.tsx` the sticker panel and sticker set sheet, `open.ts` opening links and files, `media.tsx` photos, videos, GIFs, files and albums, `media-viewer.tsx` the pop-up photo and video viewer.
- `src/config/`: XDG paths, `config.toml` parsing, API credentials, keychain database key.
- `src/syntax/`: code-block Tree-sitter grammar catalog (`catalog.ts`, pinned `extended.json`) and lazy loader/downloader (`syntax.ts`).
- `assets/demo/`: original media for the demo's "Photo club" chat (made with ffmpeg generators).
- `src/log.ts`: file logger. Nothing may write to stdout/stderr while the UI runs.

## Conventions

- Bun for everything: `bun <file>`, `bun test`, `bun check`, `bun install`, `bunx`. Bun loads `.env`, so no dotenv.
- Use official OpenTUI components and APIs first. Only build what OpenTUI lacks (the list is in docs/PLAN.md).
- Solid JSX uses `jsxImportSource: @opentui/solid`; `bunfig.toml` preloads `@opentui/solid/preload`. `span` takes colors via `style={{ fg }}`.
- Colors come from `useTheme()` tokens. Never hardcode colors in components.
- Visual style (full-screen, OpenCode-like): the root fills the terminal (`useTerminalDimensions()`). Separate areas with layered backgrounds (`bg` → `surface` → `surfaceHigh` → `input`) and padding, not box outlines. Use the thick accent bar (`barBorder` from `src/ui/borders.ts`, `border={["left"]}`) for focus and message attribution (selected chats use only the highlighted background). Dialogs sit on the dimmed `backdrop` with a title and a clickable "esc". Truncate with `ellipsize()` from `src/ui/format.ts` (OpenTUI's `truncate` cuts in the middle).
- Keyboard shortcuts are commands in `src/ui/keys.ts`, bound with `useBindings` from `@opentui/keymap/solid`. Don't use `useKeyboard` for app shortcuts.
- Mouse first: anything clickable uses `onMouseDown`; every mouse action also needs a keyboard path.
- No module-level mutable state. Pass stores and services in. (The one exception is TDLib's process-wide init flag in `tdlib/service.ts`.)
- New TDLib updates: add a mapping in `tdlib/map.ts` with a test in `test/tdlib-map.test.ts`, an event in `types.ts`, and a case in `reducer.ts` with a test.
- Tests: `test/helpers.tsx` `renderApp()` renders the app on `DemoService`. Default tests never touch the network. `test/integration/` is opt-in and only talks to Telegram's test servers. Never automate a real account.
- API keys and sessions are secrets: never commit `.env`, never log them.
- Commits follow Conventional Commits (`feat:`, `fix:`, `chore:`…).
- Before finishing a change, run `bun check` and `bun test`.