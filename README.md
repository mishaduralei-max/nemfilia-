# CHAT CONTROL

Telegram Mini App interface prototype.

## Current status
- Dark graphite UI for posts, article drafts and local drafts.
- Basic text formatting controls and photo selection preview.
- Drafts are stored locally in the browser.
- Publishing is intentionally disabled until a backend is added.

## Security requirements before launch
- Validate Telegram Web App `initData` on the server using the bot token.
- Enforce owner Telegram ID `2117273097` on every protected API request.
- Never put the bot token or server secret in frontend code.
- Only publish through the bot to chats where it has the required rights.

This is not yet a production-connected Telegram Mini App.
