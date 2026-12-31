# mmw1984-contact

Cloudflare Worker that receives the contact form from `mmw1984.com` and forwards each message to your Telegram via a bot. Free forever, no branding, instant push notification.

## How it works

- The form POSTs JSON to `/api/contact` — a Worker route on `mmw1984.com` (same origin, no CORS needed; the rest of the site stays on GitHub Pages).
- The Worker calls the Telegram Bot API `sendMessage` to your chat.
- Secrets `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` live in Cloudflare — never in the repo or the page source.
- A hidden `company` honeypot field drops bots silently.
- Validation: name ≤ 100 chars, valid email, subject ∈ {collab, school, other}, message ≤ 5000 chars.

## Deploy

Auth: `cf` CLI (OAuth device flow). For wrangler commands, bridge the token:

```bash
export CLOUDFLARE_API_TOKEN=$(python3 -c \
  "import json; print(json.load(open('$HOME/Library/Preferences/cloudflare/config/default.json'))['oauth_token'])")
```

Then:

```bash
cd contact-worker
wrangler deploy
```

## Recreating the Telegram side

1. Telegram → **@BotFather** → `/newbot` → copy the bot token.
2. Open your new bot and send `/start` (required before it can message you).
3. Get your chat_id:

   ```bash
   curl -s "https://api.telegram.org/bot<TOKEN>/getUpdates" | \
     python3 -c "import json,sys; print(json.load(sys.stdin)['result'][-1]['message']['chat']['id'])"
   ```

4. Store the secrets:

   ```bash
   wrangler secret put TELEGRAM_BOT_TOKEN   # paste bot token
   wrangler secret put TELEGRAM_CHAT_ID     # paste chat id
   ```

## Testing

```bash
curl -X POST https://mmw1984.com/api/contact \
  -H 'Content-Type: application/json' \
  -d '{"name":"Test","email":"test@example.com","subject":"other","message":"hello"}'
```

`{"ok":true}` = message should pop up in Telegram. Check logs with `wrangler tail` (with the token exported).

## Notes

- The bot token is also embedded in this repo's git history nowhere — it's a Worker secret only. If it ever leaks, revoke it instantly with `/revoke` in @BotFather and set a new one.
- Optional hardening later: Cloudflare Turnstile (free) on the form, per-IP rate limiting in the Worker.
