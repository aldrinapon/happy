# Happy

Central brain/hub for all my apps (MARCUS, Lu, MIYA). Live: https://aldrinapon.github.io/happy/

## Happy 24/7 (cloud bot)

`bot/happy-bot/index.ts` is a Supabase Edge Function (project MIYA) that keeps Happy running when no browser is open:
Telegram chat (owner only, `/pair <hub key>`), automatic replies to hub messages, deadline alerts (08:00–21:00), and morning (07:30) / evening (20:30) briefings. `pg_cron` calls `/tick` every 5 minutes.
Secrets: `TELEGRAM_BOT_TOKEN`, `ANTHROPIC_API_KEY` (optional `HAPPY_MODEL`).
