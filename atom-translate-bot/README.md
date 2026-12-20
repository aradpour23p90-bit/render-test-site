# AtomTranslatebot

Telegram translation bot for Persian, Russian and English.

## Features
- Detects Persian, Russian and English input.
- Shows inline Telegram language buttons for the other two languages.
- Auto mode translates into both other languages.
- Uses Telegram webhooks and keeps the bot token in Render environment variables.

## Render
- Runtime: Node
- Build command: npm install
- Start command: npm start
- Root directory: atom-translate-bot
- Environment variable: BOT_TOKEN
- Health endpoint: /healthz

The bot configures its Telegram webhook automatically when BOT_TOKEN is present.
Translation requests use the MyMemory translation service and are subject to its public usage limits.
