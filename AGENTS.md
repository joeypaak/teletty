# teletty

Telegram TUI client. Bun + OpenTUI (Solid bindings) + mtcute (MTProto user client).

## Layout

- `src/index.tsx`: entry point. Picks a data source and renders `<App>`.
- `src/app.tsx`: root layout and global keybindings.
- `src/ui/*`: presentational components. They read from the store and never call Telegram directly.
- `src/state/store.ts`: the single Solid store plus actions. All Telegram I/O goes through here.
- `src/telegram/types.ts`: teletty's own `Chat`/`Message`/`ChatSource` types. UI and state depend only on these.
- `src/telegram/mtcute.ts`: the real `ChatSource`. **The only file that may import `@mtcute/*`.**
- `src/telegram/demo.ts`: offline `ChatSource` for `--demo` and tests.
- `src/login.ts`: interactive login in the plain terminal. The TUI never prompts for credentials.
- `src/config.ts`: env credentials (`TELETTY_API_ID`, `TELETTY_API_HASH`) and data paths.

## Conventions

- Use Bun for everything: `bun <file>`, `bun test`, `bun check`, `bun install`, `bunx`. Bun loads `.env` automatically, so don't add dotenv.
- Solid JSX is configured with `jsxImportSource: @opentui/solid`, and `bunfig.toml` preloads `@opentui/solid/preload`.
- Intrinsic elements are OpenTUI renderables: `box`, `text`, `span`, `input`, `textarea`, `scrollbox`, `select`, etc. `span` takes colors via `style={{ fg }}`.
- Take colors from `src/theme.ts`. Don't hardcode hex values in components.
- Use the injected store. Don't keep module-level state.
- Test with `testRender` from `@opentui/solid` and `DemoSource`. See `test/app.test.tsx`. Tests must not hit the network.
- Before finishing a change, run `bun check` and `bun test`.