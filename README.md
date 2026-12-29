# Chibi Realm — official website

Next.js (App Router, TypeScript) site for the Chibi Realm NFT collection
(1,111 items, Robinhood Chain 4663, contract `0x8071628bb4d65b05c7e319942774737643b1625b`).

Features: live OpenSea stats (15-min revalidation), shop-the-floor with in-site
buying via OpenSea fulfillment, Realm Card generator, My Realm wallet hub
(holdings/tiers/offers/list-for-sale), Realm Census with rarity, Chibi of the
Day, activity feed, royalty board, floor history, 3+-holder Upcoming Drops
explorer, and 1+-holder holders-chat gate. All data is real; key-dependent
features degrade honestly when no API key is configured.

## Deploy on Vercel
1. Push this repo to GitHub.
2. In Vercel: **Add New → Project → Import** the GitHub repo (framework preset: Next.js, defaults are fine).
3. Add Environment Variables (Production + Preview):
   - `OPENSEA_API_KEY` — create at https://opensea.io/settings/developer (server-side only)
   - `HOLDERS_CHAT_URL` — X holders-chat join link (server-only; revealed only to verified holders)
   - `ROBINHOOD_RPC_URL` — optional dedicated RPC (defaults to the public endpoint)
   - `KV_REST_API_URL` / `KV_REST_API_TOKEN` — optional Vercel KV for persistent floor history
4. Deploy. Add a custom domain in Project → Settings → Domains when ready.

**Never** commit `.env` files or paste the API key / chat link into code or chat.

## Local development
```bash
npm install
cp .env.example .env.local   # fill in values
npm run dev
```
