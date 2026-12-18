# teletty

Telegram in your terminal, built with [OpenTUI](https://opentui.com) (Solid) and [mtcute](https://mtcute.dev).

## Quick start

```sh
bun install
bun run demo          # try the UI with offline demo data
```

To use your real account:

1. Create an app at <https://my.telegram.org/apps>.
2. `cp .env.example .env` and fill in `TELETTY_API_ID` / `TELETTY_API_HASH`.
3. `bun run login` and follow the prompts (phone, code, 2FA).
4. `bun start`

The session is stored at `~/.local/share/teletty/session` (or `$XDG_DATA_HOME/teletty`).
It grants full access to your account, so keep it private.

## Keys

| Key            | Action                        |
| -------------- | ----------------------------- |
| `j`/`k`, ↑/↓   | Move between chats            |
| `i`, Tab, Enter| Write a message               |
| Enter          | Send (in composer)            |
| Esc, Tab       | Back to chat list             |
| `q`, Ctrl+C    | Quit                          |

## Scripts

| Script              | What it does                          |
| ------------------- | ------------------------------------- |
| `bun start`         | Run teletty                           |
| `bun run dev`       | Run with file watching                |
| `bun run demo`      | Run with demo data, no network        |
| `bun run login`     | Log in to Telegram once               |
| `bun test`          | Run tests (renders headlessly)        |
| `bun run typecheck` | Type-check                            |