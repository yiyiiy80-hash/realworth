# RealWorth — What is your Solana wallet really worth?

**Consumer Apps track · Superteam × CoinGecko Long Tail hackathon**

Your wallet app adds up `amount × price` and calls it your net worth. For
long-tail Solana tokens that number is fiction: a bag can be "worth" $8,000
in a pool holding $1,200 of reserve and $10 of daily volume. You will never
see that money.

RealWorth pastes any public Solana wallet and shows **nominal value vs
realizable value**, position by position, with a transparent exit-factor
model driven by live CoinGecko liquidity data. No wallet connection, no
signatures, read-only.

**Your wallet says $X. Reality says $Y.**

## The 10-second tour

1. **Paste any public wallet** — or don't: a clearly-labelled demo portfolio
   with live prices loads by default, and an example-wallet button runs a
   real public address in one click.
2. **We check live liquidity** — CoinGecko pool reserve + 24h volume for
   every position.
3. **See what's really exitable** — a "statement of real worth" scorecard:
   a plain-language verdict ("This balance is mostly a mirage"), wallet
   says → you could really get, % real money, summary chips (positions
   audited / trapped / mirage), and the **biggest illusion** called out by
   name. Every position is graded SOLID → MIRAGE MONEY with its paper loss
   (−$X paper), days-of-24h-volume and %-of-pool-reserve context, sortable
   by biggest illusion / largest / worst exit. Share via native share
   sheet, copy text (includes the biggest illusion), a `?wallet=` deep
   link that re-runs the check, or a downloadable PNG statement card.

The page explains itself: nominal vs realizable in plain words, what each
grade means, the formula with a worked numeric example, an **interactive
calculator** that runs the same unit-tested model on your own numbers
(presets: deep market / thin pool / mirage bag), and honest limits. The
identity is a light paper bank statement — serif display type, mono
figures, green ink and red pencil — deliberately unlike a dark dashboard.

## How it works

1. **Solana mainnet RPC** (`getBalance` + `getTokenAccountsByOwner`, SPL and
   Token-2022) reads the wallet's real balances.
2. **CoinGecko onchain API** (`tokens/multi`, 30 mints per call) prices every
   mint and returns `total_reserve_in_usd` + `volume_usd.h24` per token;
   `new_pools` picks the demo's brand-new thin pools live.
3. **Exit factor** per position:
   `factor = √( reserve/(reserve+2·position) × vol24/(vol24+position) )`,
   floored at 2%. Deep markets stay ≈100%; thin long-tail bags are cut to
   what an exit could actually return. Grades: SOLID (≥97%) → MOSTLY REAL →
   THIN EXIT → TRAPPED → MIRAGE MONEY (<25%).
   Worked example: an $8,000 bag, $6,000 reserve, $2,000 daily volume →
   factor ≈ 23% → ≈ $1,868 realizable.
4. A shareable scorecard (copy text / download PNG with brand, headline
   figures, realizable-vs-mirage bar, date and attribution) shows the gap.

## Robustness & UX states

- Loading skeleton + staged status line ("Reading balances…", "Checking
  live CoinGecko liquidity for N tokens…"); invalid address, empty wallet and
  dust-only wallet each get a specific, friendly message; network/API
  failures show an error panel with a **Retry** button — never a broken
  page or an endless spinner.
- Every request has a hard timeout (12 s client / 15–20 s proxy) and
  transient failures (429, 5xx, network) retry with exponential backoff +
  jitter, honoring `Retry-After`.
- Token symbols/names from the API are HTML-escaped before rendering;
  token images are only loaded over HTTPS.
- Accessible basics: visible focus rings, labelled controls, `aria-live`
  status, descriptive bar label, reduced-motion support, no horizontal
  overflow at 390 px.

## Data source honesty

The Cloudflare worker proxies CoinGecko server-side. If the
`COINGECKO_API_KEY` secret is set it calls `api.coingecko.com` (Demo/Pro);
otherwise it falls back to GeckoTerminal's public API — CoinGecko's onchain
dataset with the same response shape — so the demo is live with zero
secrets. The response header `x-realworth-source` says which path served
you, and the UI declares which source actually served each check, right on
the statement ("Data by CoinGecko API", or the GeckoTerminal fallback when
no key is configured) and in its "Honest limits" card. The worker also
passes the upstream `Retry-After` header through so client backoff honors
the real rate-limit hint. Wallet
balances always come from Solana public RPC (the CoinGecko wallet-balance
API is not on the Demo plan). Realizable value is an estimate, not a quote
or a guarantee of an actual sale price. Wallets with more than 60 tokens
are priced on their first 60 mints (SOL always included); positions under
$0.50 are hidden as dust.

## Run locally

```bash
node tools/dev-server.mjs 8791   # http://localhost:8791
node tests/haircut.test.mjs      # model unit tests
```

## Deploy (Cloudflare Pages)

```bash
npx wrangler pages deploy .
# optional: wrangler pages secret put COINGECKO_API_KEY
```

Static site + `_worker.js` (same-origin API/RPC proxy with endpoint and
RPC-method allowlists, edge cache, upstream timeouts). No build step, no
dependencies.

## Attribution

Data by CoinGecko API. Balances: Solana mainnet public RPC.
