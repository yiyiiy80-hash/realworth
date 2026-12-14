# RealWorth — Superteam submission text (Consumer Apps)

**Title:** RealWorth — What is your Solana wallet really worth?

**One-liner:** Paste any Solana wallet and see nominal value vs realizable
value. Long-tail bags that look rich on paper get cut to what their pool can
actually pay out, using live CoinGecko liquidity data.

**Description:**
Every wallet app values you at amount × price. For long-tail tokens that is
fiction: an $8,000 "position" in a pool with $1,200 reserve and $10/day of
volume will never become $8,000. RealWorth makes the gap visible and
shareable: "Your wallet says $X. Reality says $Y." Paste a public Solana
address (read-only, no connection, no signatures) and get a "statement of
real worth": a plain-language verdict ("This balance is mostly a mirage"),
wallet says → you could really get, % real money, mirage money, and the
biggest illusion called out by name. Every position is graded
SOLID → MIRAGE MONEY with its paper loss, days-of-volume and %-of-pool
context, sortable three ways. Sharing is built in: native share sheet,
copy text, a ?wallet= deep link that re-runs the check, and a downloadable
PNG statement card. An interactive calculator runs the exact same
unit-tested model on your own numbers, so the math is never a black box. A live
demo portfolio (real SOL/USDC/BONK plus brand-new thin pools picked live)
loads by default and an example wallet runs in one click, so anyone gets it
in ten seconds with zero setup. The page explains nominal vs realizable in
plain words, what each grade means, the exact formula with a worked numeric
example, and its honest limits (estimate, not a quote; read-only public
RPC; the statement itself declares whether CoinGecko API or its
GeckoTerminal public dataset served the check).
Loading, invalid-address, empty-wallet and API-error states are all handled
with specific messages and a retry button; requests time out and retry
429/5xx with backoff, so the demo never hangs.

**How CoinGecko API is used:**
CoinGecko onchain data is the core of the product.
`GET /onchain/networks/solana/tokens/multi/{mints}` prices every mint in
the wallet and returns `total_reserve_in_usd` and `volume_usd.h24`;
`GET /onchain/networks/solana/new_pools` powers the live demo's thin-pool
picks. The exit factor √(reserve/(reserve+2·position) ×
vol24/(vol24+position)), floored at 2%, is computed from those live figures
per position (worked example in the UI: $8,000 bag / $6,000 reserve /
$2,000 volume → ≈23% → ≈$1,868). Requests go through a same-origin
Cloudflare proxy so the API key stays server-side, with edge caching and
endpoint allowlists. Attribution "Data by CoinGecko API" is shown in the
UI, footer and share card.

**How Solana is used:**
Balances are read from Solana mainnet public RPC (`getBalance` +
`getTokenAccountsByOwner` for SPL and Token-2022) for any public address,
through a proxy that only allows those read-only methods. Fully read-only:
no wallet connection, no signatures, no custody, no keys.

**Links:** DEMO_URL · REPO_URL · VIDEO_URL (fill before submitting)
