# CHAT CONTROL

Telegram Mini App for publishing through the connected Telegram bot.

## Frontend
- GitHub Pages hosts the dark CHAT CONTROL interface.
- The interface sends Telegram Web App initData to the Worker.
- The frontend never contains the bot token.

## Cloudflare Worker
- Source: `worker.js`
- Worker URL: `https://proud-hill-89cc.misha-duralei.workers.dev/`
- Required secret binding: `BOT_TOKEN` (Telegram bot token; add as **Secret**, never as a plain variable).
- Optional variable: `CHAT_TARGETS` — JSON array, for example:
  `[{"id":"-1001234567890","title":"My group"},{"id":"@mychannel","title":"My channel"}]`
- If `CHAT_TARGETS` is omitted, the Worker checks the current group/channel IDs configured in the bot's subscription settings.
- Only chats where the bot can post are returned to the Mini App.

## Security
- Every API request validates Telegram Web App initData using the bot token.
- Only owner Telegram ID `2117273097` is accepted.
- The Worker checks chat membership and publishing permissions before sending.
- Never commit the bot token or paste it into public code, GitHub, or this chat.

## Current limitations
- Publishing supports text, one photo, or a photo album with an optional caption.
- Article builder and scheduled publishing are not connected to the API yet.
- Drafts remain local to the device/browser.
