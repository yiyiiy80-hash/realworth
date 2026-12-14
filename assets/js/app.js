import { valuePortfolio, exitFactor, gradeOf, exitContext, summarize } from './haircut.js';

const $ = (id) => document.getElementById(id);
const SOL_MINT = 'So11111111111111111111111111111111111111112';
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
// A real, active public wallet (verified live: SOL + long-tail positions).
// Balances change over time; if it ever empties, the empty state explains.
const EXAMPLE_WALLET = '3CEWKkfeD9JyptkWh8xQHnLQCyVVfp2Q4ckxuZ8qnD8Q';
const SPL = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const SPL22 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
let lastResult = null, lastLabel = '', lastRun = null, running = false;
let lastWallet = null, lastSource = null, sortMode = 'illusion';

const fmtUsd = (n) => '$' + n.toLocaleString('en-US', { maximumFractionDigits: n < 100 ? 2 : 0 });
const fmtAmt = (n) => n.toLocaleString('en-US', { maximumSignificantDigits: 6 });
const short = (a) => a.length > 14 ? a.slice(0, 6) + '…' + a.slice(-6) : a;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function fmtDays(d) {
  if (!isFinite(d)) return 'no 24h volume';
  if (d < 0.01) return '<0.01 days of volume';
  if (d < 10) return d.toFixed(2).replace(/0$/, '') + ' days of volume';
  return Math.round(d).toLocaleString('en-US') + ' days of volume';
}
function fmtPoolShare(p) {
  if (!isFinite(p)) return 'no pool reserve';
  if (p < 0.01) return '<0.01% of pool reserve';
  if (p < 10) return p.toFixed(2).replace(/0$/, '') + '% of pool reserve';
  return Math.round(p).toLocaleString('en-US') + '% of pool reserve';
}

// One fetch with a hard timeout, so the UI can never spin forever.
async function fetchOnce(url, opts = {}, timeoutMs = 12000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try { return await fetch(url, { ...opts, signal: ctrl.signal }); }
  finally { clearTimeout(timer); }
}

// Retry transient failures (429 rate limit, 5xx, network, timeout) with
// exponential backoff + jitter; give up with a friendly, specific error.
async function fetchJson(url, opts, what) {
  let lastErr;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetchOnce(url, opts);
      const src = res.headers.get('x-realworth-source');
      if (src) lastSource = src;
      if (res.ok) return res.json();
      if (res.status !== 429 && res.status < 500) {
        throw new Error(`${what} returned an error (${res.status}).`);
      }
      lastErr = new Error(res.status === 429
        ? `${what} is rate-limiting us right now (429).`
        : `${what} is having trouble (${res.status}).`);
      const retryAfter = Math.min(8000, (parseFloat(res.headers.get('retry-after')) || 0) * 1000);
      if (attempt < 3) await sleep(retryAfter || 1500 * 2 ** attempt + Math.random() * 500);
    } catch (e) {
      if (e.message.includes('returned an error')) throw e;
      lastErr = new Error(e.name === 'AbortError'
        ? `${what} took too long to answer.`
        : `Could not reach ${what}. Check your connection.`);
      if (attempt < 3) await sleep(1500 * 2 ** attempt + Math.random() * 500);
    }
  }
  throw lastErr;
}

const api = (path) => fetchJson(`/api/${path}`, { headers: { accept: 'application/json' } }, 'CoinGecko data');

async function rpc(method, params) {
  const j = await fetchJson('/rpc', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  }, 'Solana RPC');
  if (j.error) throw new Error('Solana RPC error: ' + (j.error.message || 'unknown'));
  return j.result;
}

// Live CoinGecko onchain info for up to 30 mints per call.
async function tokenInfo(mints) {
  const out = new Map();
  for (let i = 0; i < mints.length; i += 30) {
    const chunk = mints.slice(i, i + 30);
    const j = await api(`onchain/networks/solana/tokens/multi/${chunk.join(',')}`);
    for (const t of j.data || []) {
      const a = t.attributes;
      out.set(a.address, {
        symbol: a.symbol, name: a.name,
        image: /^https:\/\//.test(a.image_url || '') ? a.image_url : '',
        priceUsd: parseFloat(a.price_usd) || 0,
        reserveUsd: parseFloat(a.total_reserve_in_usd) || 0,
        volume24hUsd: parseFloat(a.volume_usd?.h24) || 0,
      });
    }
  }
  return out;
}

async function buildPositions(holdings) {
  const info = await tokenInfo(holdings.map((h) => h.mint));
  return holdings.map((h) => {
    const t = info.get(h.mint) || {};
    return {
      mint: h.mint, amount: h.amount,
      symbol: t.symbol || short(h.mint), name: t.name || 'Unknown token',
      image: t.image || '', priceUsd: t.priceUsd || 0,
      reserveUsd: t.reserveUsd || 0, volume24hUsd: t.volume24hUsd || 0,
    };
  }).filter((p) => p.amount > 0);
}

async function demoPositions(onStage) {
  // Real tokens, live prices/liquidity; amounts are illustrative. The
  // long-tail picks are brand-new thin pools on Solana right now, verified
  // against CoinGecko token info so every row has real reserve/volume.
  onStage('Pricing SOL, USDC and BONK live…');
  const majors = await buildPositions([
    { mint: SOL_MINT, amount: 42 },
    { mint: USDC_MINT, amount: 1500 },
    { mint: BONK_MINT, amount: 85_000_000 },
  ]);
  const picks = [];
  try {
    onStage('Finding brand-new thin pools on Solana right now…');
    const j = await api('onchain/networks/solana/new_pools?page=1');
    const seen = new Set(majors.map((p) => p.mint));
    for (const pool of j.data || []) {
      const a = pool.attributes;
      const reserve = parseFloat(a.reserve_in_usd) || 0;
      const price = parseFloat(a.base_token_price_usd) || 0;
      const mint = pool.relationships?.base_token?.data?.id?.replace(/^solana_/, '');
      const sym = (a.name || '').split('/')[0].replace(/[^\x20-\x7E]/g, '').trim();
      // Skip pools whose symbol is pure punctuation/emoji noise (e.g. ";)"):
      // judges should see readable token names in the demo.
      if (!mint || seen.has(mint) || price <= 0 || reserve < 800 || reserve > 20_000) continue;
      if (!/[A-Za-z0-9]{2,}/.test(sym)) continue;
      seen.add(mint);
      // An $8k paper bag in a brand-new thin pool: paper-rich, exit-poor.
      // Reserve/volume/price are the pool's own live CoinGecko figures.
      picks.push({
        mint, amount: 8000 / price, priceUsd: price,
        symbol: sym || 'NEW',
        name: 'Brand-new long-tail pool · ' + (a.name || ''),
        image: '', reserveUsd: reserve,
        volume24hUsd: parseFloat(a.volume_usd?.h24) || 0,
      });
      if (picks.length >= 3) break;
    }
  } catch { /* majors-only demo still works */ }
  return [...majors, ...picks];
}

async function walletHoldings(address, onStage) {
  onStage('Reading balances from Solana mainnet (read-only)…');
  const [bal, spl, spl22] = await Promise.all([
    rpc('getBalance', [address]),
    rpc('getTokenAccountsByOwner', [address, { programId: SPL }, { encoding: 'jsonParsed' }]),
    rpc('getTokenAccountsByOwner', [address, { programId: SPL22 }, { encoding: 'jsonParsed' }]),
  ]);
  const byMint = new Map();
  const add = (mint, amount) => { if (amount > 0) byMint.set(mint, (byMint.get(mint) || 0) + amount); };
  add(SOL_MINT, (bal?.value || 0) / 1e9);
  for (const acc of [...(spl?.value || []), ...(spl22?.value || [])]) {
    const info = acc.account?.data?.parsed?.info;
    if (info) add(info.mint, info.tokenAmount?.uiAmount || 0);
  }
  if (!byMint.size) return { positions: [], truncated: false, empty: true };
  // Price everything (cap at 60 mints to respect API limits), keep value
  // > $0.50. SOL always first so the cap can never cut the main balance.
  const entries = [...byMint.entries()]
    .sort((a, b) => (b[0] === SOL_MINT) - (a[0] === SOL_MINT));
  const holdings = entries.slice(0, 60).map(([mint, amount]) => ({ mint, amount }));
  onStage(`Checking live CoinGecko liquidity for ${holdings.length} token${holdings.length === 1 ? '' : 's'}…`);
  const positions = await buildPositions(holdings);
  return {
    positions: positions.filter((p) => p.amount * p.priceUsd > 0.5),
    truncated: entries.length > 60,
    empty: false,
  };
}

function verdictFor(result, sum) {
  const pct = result.realPct;
  const headline =
    pct >= 90 ? 'Almost all of it is real.' :
    pct >= 70 ? 'Mostly real — with a soft underbelly.' :
    pct >= 45 ? 'About half of this balance is paper.' :
    pct >= 25 ? 'Most of this balance is paper.' :
                'This balance is mostly a mirage.';
  const trapped = sum.trappedCount
    ? `, trapped across ${sum.trappedCount} of ${sum.count} position${sum.count === 1 ? '' : 's'} graded TRAPPED or worse`
    : '';
  const sub = result.mirage < 1
    ? 'Every position sits in a market deep enough to exit at close to the quoted price.'
    : `${fmtUsd(result.mirage)} of the ${fmtUsd(result.nominal)} claimed can't realistically exit today${trapped}.`;
  return { headline, sub };
}

// Short count-up for the headline figures; instant if reduced motion.
function countUp(el, target, format) {
  if (reducedMotion() || !(target > 0)) { el.textContent = format(target); return; }
  const t0 = performance.now(), dur = 700;
  const tick = (t) => {
    const k = Math.max(0, Math.min(1, (t - t0) / dur));
    el.textContent = k >= 1 ? format(target) : format(target * (1 - (1 - k) ** 3));
    if (k < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function renderRows() {
  if (!lastResult) return;
  const rows = [...lastResult.rows].sort((a, b) =>
    sortMode === 'size' ? b.nominal - a.nominal :
    sortMode === 'worst' ? a.factor - b.factor || b.nominal - a.nominal :
    b.illusion - a.illusion);
  $('positions').innerHTML = rows.map((r) => {
    const ctx = exitContext(r);
    const barTone = r.factor < 0.25 ? 'low' : r.factor < 0.85 ? 'mid' : '';
    const initial = esc((r.symbol || '?').trim().charAt(0).toUpperCase() || '?');
    return `
    <div class="pos tone-${r.grade.tone}">
      ${r.image
        ? `<img src="${esc(r.image)}" alt="${esc(r.symbol)} logo" loading="lazy" onerror="this.outerHTML='<span class=&quot;noimg&quot; aria-hidden=&quot;true&quot;>${initial}</span>'">`
        : `<span class="noimg" aria-hidden="true">${initial}</span>`}
      <div class="pos-main"><div class="sym">${esc(r.symbol)}</div><div class="name">${esc(r.name)}</div>
      <div class="amt">${fmtAmt(r.amount)} tokens</div></div>
      <div class="meta"><span class="k">pool reserve</span> ${fmtUsd(r.reserveUsd)} · <span class="k">24h vol</span> ${fmtUsd(r.volume24hUsd)}<br>
      <span class="k">exit factor</span> ${(r.factor * 100).toFixed(1)}% · ${fmtDays(ctx.daysOfVolume)} · ${fmtPoolShare(ctx.poolSharePct)}
      <div class="factor-bar" aria-hidden="true"><i class="${barTone}" style="width:${(r.factor * 100).toFixed(1)}%"></i></div></div>
      <div class="vals"><div class="nom" title="Nominal value">${fmtUsd(r.nominal)}</div>
      <div class="real" title="Realizable value">${fmtUsd(r.realizable)}</div>
      ${r.illusion >= 1 ? `<div class="illusion">−${fmtUsd(r.illusion)} paper</div>` : ''}</div>
      <div class="grade ${r.grade.tone}">${r.grade.label}</div>
    </div>`;
  }).join('');
}

function render(result, label, walletText) {
  lastResult = result; lastLabel = label;
  const sum = summarize(result);
  const v = verdictFor(result, sum);
  $('result').classList.remove('hidden');
  $('scLabel').textContent = label;
  $('scWallet').textContent = walletText;
  $('scStripDate').textContent =
    new Date().toLocaleDateString('en-US', { dateStyle: 'medium' }).toUpperCase();
  $('verdict').textContent = v.headline;
  $('verdictSub').textContent = v.sub;
  countUp($('nominalValue'), result.nominal, fmtUsd);
  countUp($('realValue'), result.realizable, fmtUsd);
  countUp($('realPct'), result.realPct, (n) => n.toFixed(1) + '%');
  $('mirageValue').textContent = fmtUsd(result.mirage);
  $('barReal').style.width = result.realPct + '%';
  $('barMirage').style.width = (100 - result.realPct) + '%';
  $('barImg').setAttribute('aria-label',
    `${result.realPct.toFixed(1)}% of this wallet's nominal value is realizable; ` +
    `${fmtUsd(result.mirage)} is mirage money.`);
  $('scChips').innerHTML = [
    `<span class="chip"><b>${sum.count}</b> positions audited</span>`,
    `<span class="chip good"><b>${sum.solidCount}</b> mostly-real or solid</span>`,
    sum.trappedCount
      ? `<span class="chip warn"><b>${sum.trappedCount}</b> trapped or worse</span>` : '',
    sum.mirageCount
      ? `<span class="chip warn"><b>${sum.mirageCount}</b> mirage money</span>` : '',
  ].join('');
  const big = sum.biggestIllusion;
  if (big && big.illusion >= 1 && big.factor < 0.85) {
    $('culprit').innerHTML =
      `<b>Biggest illusion:</b> ${esc(big.symbol)} claims ${fmtUsd(big.nominal)} — ` +
      `an exit today returns about ${fmtUsd(big.realizable)} ` +
      `(${(big.factor * 100).toFixed(1)}%, ${esc(big.grade.label)}). ` +
      `Its pool holds ${fmtUsd(big.reserveUsd)} of reserve against ` +
      `${fmtUsd(big.volume24hUsd)} of 24h volume.`;
    $('culprit').classList.remove('hidden');
  } else {
    $('culprit').classList.add('hidden');
  }
  $('checkedAt').textContent = 'Checked ' +
    new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) + '.';
  $('sourceLine').textContent = lastSource === 'geckoterminal-public'
    ? 'Data by CoinGecko API (served via its GeckoTerminal public dataset — no API key configured)'
    : 'Data by CoinGecko API';
  $('modeBadge').textContent = lastSource === 'geckoterminal-public'
    ? '● LIVE · GECKOTERMINAL' : '● LIVE DATA';
  renderRows();
}

function setBusy(busy, message = '') {
  running = busy;
  for (const id of ['checkBtn', 'demoBtn', 'exampleBtn']) $(id).disabled = busy;
  $('skeleton').classList.toggle('hidden', !busy);
  document.querySelector('main').setAttribute('aria-busy', String(busy));
  $('status').textContent = message;
}

async function run(fn, label, walletText, walletAddr = null) {
  if (running) return;
  lastRun = () => run(fn, label, walletText, walletAddr);
  $('errorPanel').classList.add('hidden');
  setBusy(true, 'Reading live CoinGecko liquidity…');
  try {
    const out = await fn((msg) => { if (running) $('status').textContent = msg; });
    const positions = Array.isArray(out) ? out : out.positions;
    if (!positions.length) {
      $('result').classList.add('hidden');
      setBusy(false);
      $('errorText').textContent = out.empty
        ? 'That wallet is empty on Solana mainnet — no SOL and no tokens. ' +
          'Double-check the address, or try the demo portfolio.'
        : 'No priced positions over $0.50 in that wallet — only dust or ' +
          'unpriced tokens. Try the demo portfolio to see how it works.';
      $('errorPanel').classList.remove('hidden');
      return;
    }
    lastWallet = walletAddr;
    // Shareable deep link for wallet checks; demo keeps the clean URL.
    const url = new URL(location.href);
    if (walletAddr) url.searchParams.set('wallet', walletAddr);
    else url.searchParams.delete('wallet');
    history.replaceState(null, '', url);
    const note = out.truncated ? ' · first 60 tokens priced' : '';
    render(valuePortfolio(positions), label, walletText + note);
    setBusy(false);
  } catch (e) {
    setBusy(false);
    $('errorText').textContent = '⚠ ' + e.message + ' Nothing is broken — give it a few seconds and retry.';
    $('errorPanel').classList.remove('hidden');
  }
}

const runDemo = () => run(demoPositions,
  'DEMO PORTFOLIO · LIVE PRICES & LIQUIDITY', 'Illustrative amounts · real tokens · real CoinGecko data');
const runWallet = (addr) => run((onStage) => walletHoldings(addr, onStage),
  'WALLET · LIVE ONCHAIN', addr, addr);

$('demoBtn').addEventListener('click', runDemo);
$('exampleBtn').addEventListener('click', () => {
  $('walletInput').value = EXAMPLE_WALLET;
  $('walletInput').removeAttribute('aria-invalid');
  runWallet(EXAMPLE_WALLET);
});
$('retryBtn').addEventListener('click', () => { if (lastRun) lastRun(); });
$('walletForm').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const addr = $('walletInput').value.trim();
  if (!ADDRESS_RE.test(addr)) {
    $('walletInput').setAttribute('aria-invalid', 'true');
    $('errorPanel').classList.add('hidden');
    $('status').textContent =
      '⚠ That does not look like a Solana address (32–44 base58 characters). ' +
      'Paste a public wallet address — never a seed phrase or private key.';
    $('walletInput').focus();
    return;
  }
  $('walletInput').removeAttribute('aria-invalid');
  runWallet(addr);
});

document.querySelectorAll('.sort-btn').forEach((btn) =>
  btn.addEventListener('click', () => {
    sortMode = btn.dataset.sort;
    document.querySelectorAll('.sort-btn').forEach((b) =>
      b.setAttribute('aria-pressed', String(b === btn)));
    renderRows();
  }));

function shareText() {
  const date = new Date().toLocaleDateString('en-US', { dateStyle: 'medium' });
  const big = summarize(lastResult).biggestIllusion;
  const culprit = big && big.illusion >= 1 && big.factor < 0.85
    ? ` Biggest illusion: ${big.symbol} claims ${fmtUsd(big.nominal)}, exit ≈ ${fmtUsd(big.realizable)}.`
    : '';
  return `◈ RealWorth check (${date}): this Solana wallet says ${fmtUsd(lastResult.nominal)} — ` +
    `but only ${fmtUsd(lastResult.realizable)} (${lastResult.realPct.toFixed(1)}%) is really exitable. ` +
    `${fmtUsd(lastResult.mirage)} is mirage money.${culprit} Data by CoinGecko API · Solana mainnet`;
}
function shareUrl() {
  const url = new URL(location.href);
  if (lastWallet) url.searchParams.set('wallet', lastWallet);
  else url.searchParams.delete('wallet');
  return url.toString();
}
async function copyToClipboard(text, btn, doneLabel) {
  try {
    await navigator.clipboard.writeText(text);
    btn.textContent = doneLabel;
  } catch {
    $('status').textContent = text;
    btn.textContent = 'Copy blocked — text below';
  }
  const original = btn.dataset.label || btn.textContent;
  btn.dataset.label = original;
  setTimeout(() => { btn.textContent = btn.dataset.label; }, 2200);
}
$('copyBtn').dataset.label = 'Copy share text';
$('linkBtn').dataset.label = 'Copy link to this check';
$('copyBtn').addEventListener('click', () => {
  if (lastResult) copyToClipboard(shareText(), $('copyBtn'), 'Copied ✓');
});
$('linkBtn').addEventListener('click', () => {
  if (lastResult) copyToClipboard(shareUrl(), $('linkBtn'), 'Link copied ✓');
});
if (navigator.share) {
  $('shareBtn').classList.remove('hidden');
  $('shareBtn').addEventListener('click', async () => {
    if (!lastResult) return;
    try {
      await navigator.share({
        title: 'RealWorth — what is this wallet really worth?',
        text: shareText(), url: shareUrl(),
      });
    } catch { /* user dismissed the share sheet */ }
  });
}

$('downloadBtn').addEventListener('click', () => {
  if (!lastResult) return;
  const sum = summarize(lastResult);
  const c = document.createElement('canvas'); c.width = 1200; c.height = 630;
  const x = c.getContext('2d');
  x.fillStyle = '#f7f3ea'; x.fillRect(0, 0, 1200, 630);
  x.strokeStyle = '#1a241e'; x.lineWidth = 3; x.strokeRect(24, 24, 1152, 582);
  x.fillStyle = '#1a241e'; x.fillRect(24, 24, 1152, 46);
  x.fillStyle = '#f7f3ea'; x.font = '700 20px ui-monospace, monospace';
  x.fillText('S T A T E M E N T   O F   R E A L   W O R T H', 56, 54);
  const date = new Date().toLocaleDateString('en-US', { dateStyle: 'medium' });
  x.textAlign = 'right'; x.fillText(date.toUpperCase(), 1144, 54); x.textAlign = 'left';
  x.fillStyle = '#1a241e'; x.font = '700 40px Georgia, serif';
  x.fillText('◈ RealWorth', 56, 130);
  x.fillStyle = '#5c6a60'; x.font = '700 19px ui-monospace, monospace'; x.textAlign = 'right';
  x.fillText(lastLabel, 1144, 128); x.textAlign = 'left';
  x.font = '600 24px system-ui, sans-serif'; x.fillText('Your wallet says', 56, 196);
  x.fillStyle = '#5c6a60'; x.font = '800 64px system-ui, sans-serif';
  const nom = fmtUsd(lastResult.nominal); x.fillText(nom, 56, 266);
  x.strokeStyle = '#c9334a'; x.lineWidth = 5; x.beginPath();
  x.moveTo(52, 244); x.lineTo(56 + x.measureText(nom).width + 6, 244); x.stroke();
  x.fillStyle = '#5c6a60'; x.font = '600 24px system-ui, sans-serif';
  x.fillText('Reality says — you could really get*', 56, 336);
  x.fillStyle = '#075c38'; x.font = '800 88px system-ui, sans-serif';
  x.fillText(fmtUsd(lastResult.realizable), 56, 426);
  const bw = 1088, realW = Math.max(0, Math.min(bw, bw * lastResult.realPct / 100));
  x.fillStyle = '#ece4d0'; x.fillRect(56, 452, bw, 20);
  x.fillStyle = '#0b7a4b'; x.fillRect(56, 452, realW, 20);
  x.fillStyle = '#c9334a'; x.fillRect(56 + realW, 452, bw - realW, 20);
  x.fillStyle = '#1a241e'; x.font = '700 32px system-ui, sans-serif';
  x.fillText(`${lastResult.realPct.toFixed(1)}% is real money · ${fmtUsd(lastResult.mirage)} is mirage`, 56, 524);
  const big = sum.biggestIllusion;
  x.fillStyle = '#5c6a60'; x.font = '400 21px system-ui, sans-serif';
  const foot = big && big.illusion >= 1 && big.factor < 0.85
    ? `Biggest illusion: ${big.symbol} claims ${fmtUsd(big.nominal)}, exit ≈ ${fmtUsd(big.realizable)} · Data by CoinGecko API`
    : '*Estimate from live pool reserve & 24h volume · Data by CoinGecko API · Solana mainnet';
  x.fillText(foot, 56, 566);
  const a = document.createElement('a');
  a.download = 'realworth-card.png'; a.href = c.toDataURL('image/png'); a.click();
});

// Methodology calculator — runs the same unit-tested model as the audit.
const CALC_PRESETS = {
  deep:   { pos: 5000,   reserve: 50_000_000, vol: 8_000_000 },
  thin:   { pos: 8000,   reserve: 6000,       vol: 2000 },
  mirage: { pos: 25000,  reserve: 1200,       vol: 10 },
};
function runCalc() {
  const pos = Math.max(0, parseFloat($('calcPos').value) || 0);
  const reserve = Math.max(0, parseFloat($('calcReserve').value) || 0);
  const vol = Math.max(0, parseFloat($('calcVol').value) || 0);
  const factor = exitFactor({ positionUsd: pos, reserveUsd: reserve, volume24hUsd: vol });
  const grade = gradeOf(factor);
  const ctx = exitContext({ nominal: pos, reserveUsd: reserve, volume24hUsd: vol });
  $('calcFormula').textContent = pos > 0
    ? `factor = √( ${fmtUsd(reserve)}/(${fmtUsd(reserve)}+2·${fmtUsd(pos)}) × ` +
      `${fmtUsd(vol)}/(${fmtUsd(vol)}+${fmtUsd(pos)}) ) = ${(factor * 100).toFixed(1)}%`
    : 'Enter a position size to see the exit factor.';
  $('calcReal').textContent = fmtUsd(pos * factor);
  const g = $('calcGrade');
  g.textContent = grade.label;
  g.className = 'grade ' + grade.tone;
  $('calcNote').textContent = pos > 0
    ? `A ${fmtUsd(pos)} claim exits at about ${fmtUsd(pos * factor)} today — ` +
      `${fmtUsd(pos - pos * factor)} is paper. The bag is ${fmtPoolShare(ctx.poolSharePct)} ` +
      `and ${fmtDays(ctx.daysOfVolume)}.`
    : '';
}
for (const id of ['calcPos', 'calcReserve', 'calcVol']) {
  $(id).addEventListener('input', runCalc);
}
document.querySelectorAll('.preset').forEach((btn) =>
  btn.addEventListener('click', () => {
    const p = CALC_PRESETS[btn.dataset.preset];
    if (!p) return;
    $('calcPos').value = p.pos; $('calcReserve').value = p.reserve; $('calcVol').value = p.vol;
    runCalc();
  }));
runCalc();

// Deep link (?wallet=…) runs that check; otherwise judges land on a
// working demo, not an empty form.
const linkedWallet = new URLSearchParams(location.search).get('wallet');
if (linkedWallet && ADDRESS_RE.test(linkedWallet)) {
  $('walletInput').value = linkedWallet;
  runWallet(linkedWallet);
} else {
  runDemo();
}
