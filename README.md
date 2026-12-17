# rakhapoel
telegram bot for Hapoel Tel Aviv FC articles,podcasts and interesting threads on the net

A Cloudflare Worker for the Telegram bot @RakHapoel_Bot. Every 15 minutes it checks the sources below and posts each new item (headline and link only) to a public Telegram channel. Links it has already posted are remembered for 30 days in a KV namespace, so nothing is sent twice.

## Sources

- **News sites** (only Hapoel Tel Aviv football headlines): ONE, Sport5, Walla! Sport, Ynet Sport, and the Sport1 (Maariv) team page.
- **Fans forum**: new topics on השדים האדומים (shedim.org), football and basketball sections.
- **Podcasts** (every new episode): לא מציאה, צבע אדום, קורבה פוד, הפוֹדל, ONE הפועל תל אביב.

Sources are listed at the top of `src/index.ts`.

## Before you start

1. A Cloudflare account (the free plan is enough).
2. Node.js 18 or newer on your Mac.
3. Your bot token from @BotFather. Keep it out of this repo and out of chats.
4. A public Telegram channel with the bot added as an admin that can post messages. Its `@username` (or numeric id) is your `TELEGRAM_CHAT_ID`.

## Set up and deploy (on your Mac)

```bash
git clone https://github.com/makopolok/rakhapoel.git
cd rakhapoel
npm install
npx wrangler login
```

Create the KV namespace, then paste the `id` it prints into `wrangler.toml` in place of `PASTE_YOUR_KV_NAMESPACE_ID_HERE`:

```bash
npx wrangler kv namespace create SEEN_ARTICLES
```

Store the two secrets (each command asks you to paste the value):

```bash
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
```

Deploy:

```bash
npx wrangler deploy
```

## Test it

Open the worker URL that `wrangler deploy` prints, with `/run-now` at the end, for example:

```
https://rakhapoel.<your-subdomain>.workers.dev/run-now
```

It answers with how many new items it sent. The first run posts everything currently in the feeds, so expect a burst of messages in the channel once. After that the cron runs every 15 minutes by itself.

## Other commands

- `npm run typecheck` checks the TypeScript.
- `npm run dev` runs the worker locally. Put local secrets in a `.dev.vars` file (it is git-ignored).
- `npx wrangler tail` shows live logs from the deployed worker.

## License

GPL-3.0, see `LICENSE`.

## Photos and song of the day

- News posts (ONE, Walla, Ynet, Sport1, Sport5) go out as a photo with the headline and link as its
  caption. The photo is the story's own main picture (its `og:image`), else the picture in the feed.
  If Telegram can't use the picture, the post goes out as text, as before. Podcast episodes use their
  episode art. Forum threads stay text only.
- Each morning from 9:00 Israel time the bot posts one supporter song, in full and exactly as written.
  The songs are kept in the bot's KV storage under the key `songs:list` (a JSON list of
  `{id, title, melody?, lyrics, youtube?}`), so they stay out of this public repo; without that key it
  uses `src/songs.ts`. It goes through the whole list without repeats, then starts again. With
  no songs in the file, nothing is posted. Open `/song-preview` on the worker to see how the first
  song (or `?id=...`) will look, without sending it.
