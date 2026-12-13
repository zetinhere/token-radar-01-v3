'use strict';
const R = window.RADAR, rows = R.rows, meta = R.meta;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = (x) => x >= 1e9 ? '$' + (x/1e9).toFixed(2) + 'B' : x >= 1e6 ? '$' + (x/1e6).toFixed(1) + 'M' : x >= 1e3 ? '$' + (x/1e3).toFixed(1) + 'k' : '$' + Math.round(x);
const tierCls = (t) => t.startsWith('Blue') ? 'tier-Blue' : t === 'Momentum' ? 'tier-Mom' : 'tier-Long';
const tierColor = (t) => t.startsWith('Blue') ? '#177245' : t === 'Momentum' ? '#d99a16' : '#c14a72';
const chip = (t) => `<span class="chip ${tierCls(t)}">${esc(t)}</span>`;
const bySlug = new Map(rows.map((r) => [r.slug, r]));

/* ---------- headline stats ---------- */
const totalImplied = rows.reduce((a, r) => a + r.implied, 0);
$('#stats').innerHTML = [
  [rows.length, 'pre-token protocols ranked'],
  [meta.watchlist + ' / ' + meta.watchlist, 'watchlist covered'],
  [money(totalImplied), 'combined implied value'],
  [meta.asOf, 'sealed snapshot date'],
].map(([b, s]) => `<div class="stat"><b>${b}</b><span>${s}</span></div>`).join('');

/* ---------- portfolio simulator ---------- */
const state = { capital: 1000, hours: 2, risk: 'Balanced', compare: new Set(), selected: null };
const RISKS = { 'Cautious': { blue: 1.6, mom: 1.0, long: 0.35, maxPos: 6 },
                'Balanced': { blue: 1.15, mom: 1.15, long: 0.7, maxPos: 8 },
                'Degen':    { blue: 0.8, mom: 1.2, long: 1.5, maxPos: 10 } };
const tierWeight = (r) => { const k = RISKS[state.risk]; return r.tier.startsWith('Blue') ? k.blue : r.tier === 'Momentum' ? k.mom : k.long; };

function buildPortfolio() {
  // Greedy diversified pick: score = EV efficiency tilted by risk appetite,
  // at most 2 per category, weekly upkeep must fit the reader's time budget.
  const budgetMin = state.hours * 60;
  // Quality gate: a portfolio position needs real size behind it ($10M+ TVL);
  // the long tail stays on the board and frontier, not in the default plan.
  const quality = (r) => Math.sqrt(r.evPerDollar) * tierWeight(r) * (0.5 + r.prob) * Math.min(1.25, Math.log10(r.tvl / 1e6) / 2);
  const scored = rows.filter((r) => r.tvl >= 10_000_000).sort((a, b) => quality(b) - quality(a));
  const picked = [], perCat = new Map(); let upkeep = 0;
  for (const r of scored) {
    if (picked.length >= RISKS[state.risk].maxPos) break;
    if ((perCat.get(r.category) || 0) >= 2) continue;
    if (picked.length >= 3 && upkeep + r.weeklyMin > budgetMin) continue;
    picked.push(r); perCat.set(r.category, (perCat.get(r.category) || 0) + 1); upkeep += r.weeklyMin;
  }
  // Weights ∝ sqrt(EV/$) × tier tilt, capped at 35% per position, renormalised.
  let w = picked.map((r) => quality(r));
  for (let iter = 0; iter < 12; iter++) {
    const sum = w.reduce((a, b) => a + b, 0); w = w.map((x) => x / sum);
    const over = w.findIndex((x) => x > 0.35);
    if (over < 0) break;
    const excess = w[over] - 0.35; w[over] = 0.35;
    const rest = w.reduce((a, b, i) => a + (i === over ? 0 : b), 0);
    w = w.map((x, i) => i === over ? x : x + excess * (x / rest));
  }
  return picked.map((r, i) => ({ r, share: w[i], amount: state.capital * w[i], ev: state.capital * w[i] * r.evPerDollar }));
}

function renderPortfolio() {
  $('#capOut').textContent = money(state.capital);
  $('#hrsOut').textContent = state.hours + ' h / week';
  const pf = buildPortfolio();
  const ev = pf.reduce((a, p) => a + p.ev, 0);
  const setup = pf.reduce((a, p) => a + p.r.setupMin, 0);
  const upkeep = pf.reduce((a, p) => a + p.r.weeklyMin, 0);
  const gas = pf.length * 6;
  $('#portfolio').innerHTML = `
    <div class="pf-totals">
      <div class="t"><b>${money(ev * 0.35)} – ${money(ev * 1.8)}</b><span>season EV range (base ${money(ev)})</span></div>
      <div class="t"><b>${pf.length} positions</b><span>${new Set(pf.map(p=>p.r.category)).size} categories · ${new Set(pf.map(p=>p.r.tier)).size} tiers</span></div>
      <div class="t"><b>${Math.round(setup/60*10)/10} h setup · ${upkeep} min/wk</b><span>time to open + upkeep</span></div>
      <div class="t"><b>~$${gas} gas</b><span>entry cost estimate</span></div>
    </div>` + pf.map((p, i) => `
    <div class="pf-row" data-slug="${p.r.slug}" title="Open detail">
      <div class="num">${i + 1}</div>
      <div><span class="nm">${esc(p.r.name)}</span> ${chip(p.r.tier)}<div class="sub">${esc(p.r.category)} · ${esc(p.r.chains.slice(0,3).join(', '))} · launch prob. ${Math.round(p.r.prob*100)}%</div></div>
      <div class="bar"><i style="width:${Math.round(p.share*100)}%;background:${tierColor(p.r.tier)}"></i></div>
      <div class="num"><b>${money(p.amount)}</b><div class="sub">${Math.round(p.share*100)}%</div></div>
      <div class="num hideS">${money(p.ev)}<div class="sub">base EV</div></div>
      <div class="num hideS">${p.r.weeklyMin} min/wk<div class="sub">${p.r.setupMin} min setup</div></div>
    </div>`).join('') +
    `<p class="fine">Why these? Highest EV-per-dollar after your risk tilt, max 2 per category, upkeep inside ${state.hours} h/week. Click any position for its farm plan. Rebalance monthly or when a name's TVL moves 40%.</p>`;
  document.querySelectorAll('.pf-row').forEach((el) => el.addEventListener('click', () => openDetail(el.dataset.slug)));
}

function presetRow(el, items, get, set) {
  el.innerHTML = items.map((x) => `<button data-v="${x}">${typeof x === 'number' ? money(x) : x}</button>`).join('');
  el.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { set(b.dataset.v); syncControls(); renderPortfolio(); }));
  el._sync = () => el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', String(get()) === b.dataset.v));
}
presetRow($('#capPresets'), [100, 1000, 10000, 50000], () => state.capital, (v) => { state.capital = +v; });
presetRow($('#riskPresets'), Object.keys(RISKS), () => state.risk, (v) => { state.risk = v; });
function syncControls() {
  $('#capRange').value = Math.log10(state.capital);
  $('#hrsRange').value = state.hours;
  $('#capPresets')._sync(); $('#riskPresets')._sync();
}
$('#capRange').addEventListener('input', (e) => { state.capital = Math.round(10 ** +e.target.value / 10) * 10; syncControls(); renderPortfolio(); });
$('#hrsRange').addEventListener('input', (e) => { state.hours = +e.target.value; renderPortfolio(); });

/* ---------- efficiency frontier (pure SVG) ---------- */
function renderFrontier() {
  const pts = rows.slice(0, 90); // top 90 by implied value keeps bubbles readable
  const W = 820, H = 430, L = 64, B = 46, T = 16, Rm = 18;
  const xs = pts.map((r) => Math.log10(Math.max(r.evPerDollar, 1e-4)));
  const ys = pts.map((r) => Math.log10(Math.max(r.evPerHour, 1e-3)));
  const pad = (lo, hi) => [lo - (hi - lo) * 0.08, hi + (hi - lo) * 0.14];
  const [x0, x1] = pad(Math.min(...xs), Math.max(...xs));
  const [y0, y1] = pad(Math.min(...ys), Math.max(...ys));
  const X = (v) => L + (Math.log10(Math.max(v, 1e-4)) - x0) / (x1 - x0) * (W - L - Rm);
  const Y = (v) => H - B - (Math.log10(Math.max(v, 1e-3)) - y0) / (y1 - y0) * (H - B - T);
  const rad = (tvl) => 4 + Math.min(13, Math.log10(tvl / 1e6) * 4);
  const labelled = [...pts].sort((a, b) => b.evPerHour + b.evPerDollar * 40 - (a.evPerHour + a.evPerDollar * 40)).slice(0, 5);
  const grid = [0.01, 0.03, 0.1, 0.3, 1].filter((v) => Math.log10(v) > x0 && Math.log10(v) < x1)
    .map((v) => `<line x1="${X(v)}" y1="${T}" x2="${X(v)}" y2="${H-B}" stroke="#e3ebf1"/><text x="${X(v)}" y="${H-B+18}" text-anchor="middle" font-size="12" fill="#5b6b7c">$${v}</text>`).join('');
  const gridY = [0.1, 0.3, 1, 3, 10].filter((v) => Math.log10(v) > y0 && Math.log10(v) < y1)
    .map((v) => `<line x1="${L}" y1="${Y(v)}" x2="${W-Rm}" y2="${Y(v)}" stroke="#e3ebf1"/><text x="${L-8}" y="${Y(v)+4}" text-anchor="end" font-size="12" fill="#5b6b7c">$${v}</text>`).join('');
  $('#frontier').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="EV per dollar versus EV per hour scatter">
    ${grid}${gridY}
    <text x="${(W+L)/2}" y="${H-4}" text-anchor="middle" font-size="13" font-weight="600" fill="#14202e">Expected value per $1 deployed →</text>
    <text x="16" y="${H/2}" transform="rotate(-90 16 ${H/2})" text-anchor="middle" font-size="13" font-weight="600" fill="#14202e">EV per hour of upkeep ($1k position) →</text>
    ${pts.map((r) => `<circle class="bub" data-slug="${r.slug}" cx="${X(r.evPerDollar).toFixed(1)}" cy="${Y(r.evPerHour).toFixed(1)}" r="${rad(r.tvl).toFixed(1)}" fill="${tierColor(r.tier)}" fill-opacity="0.55" stroke="${tierColor(r.tier)}" style="cursor:pointer"><title>${esc(r.name)} — EV/$ $${r.evPerDollar.toFixed(3)}, EV/hr $${r.evPerHour.toFixed(2)}</title></circle>`).join('')}
    ${(() => { let lastY = -99; return [...labelled].sort((a, b) => Y(a.evPerHour) - Y(b.evPerHour)).map((r) => {
      const ly = Math.max(Y(r.evPerHour) - 10, lastY + 17); lastY = ly;
      return `<text x="${X(r.evPerDollar)-12}" y="${ly}" text-anchor="end" font-size="12.5" font-weight="650" fill="#14202e" stroke="#fff" stroke-width="3" paint-order="stroke">${esc(r.name)}</text>`;
    }).join(''); })()}
  </svg><p class="fine">Top-right wins on both axes. Big bubbles are safer but dilute your share — that tension is exactly what the portfolio builder balances.</p>`;
  document.querySelectorAll('.bub').forEach((el) => el.addEventListener('click', () => openDetail(el.dataset.slug)));
}

function renderTiers() {
  const info = {
    'Blue-chip likely': 'Large, durable, and in a category that usually ends in a community token. Core positions — fund them properly and hold through epochs.',
    'Momentum': 'TVL is growing or launch odds are decent, but size or age leaves doubt. Mid-size positions, reviewed monthly.',
    'Long-shot': 'Small, shrinking, or in a category that rarely issues a token. Lottery tickets only — cap the total slice.',
  };
  $('#tiers').innerHTML = Object.entries(info).map(([tier, text]) => {
    const inTier = rows.filter((r) => r.tier === tier);
    return `<div class="tier-card" style="border-left-color:${tierColor(tier)}"><h3>${chip(tier)} ${inTier.length} protocols</h3>
      <p>${text}</p><p class="names">Top: ${inTier.slice(0, 4).map((r) => esc(r.name)).join(' · ') || '—'}</p></div>`;
  }).join('');
}

/* ---------- board ---------- */
const cats = [...new Set(rows.map((r) => r.category))].sort();
$('#fCat').innerHTML += cats.map((c) => `<option>${esc(c)}</option>`).join('');
$('#fTier').innerHTML += ['Blue-chip likely', 'Momentum', 'Long-shot'].map((c) => `<option>${c}</option>`).join('');
const sorters = { rank: (a, b) => a.rank - b.rank, evd: (a, b) => b.evPerDollar - a.evPerDollar,
  evh: (a, b) => b.evPerHour - a.evPerHour, prob: (a, b) => b.prob - a.prob,
  tvl: (a, b) => b.tvl - a.tvl, chg: (a, b) => (b.change7d ?? -99) - (a.change7d ?? -99) };

function renderBoard() {
  const q = $('#q').value.trim().toLowerCase(), tier = $('#fTier').value, cat = $('#fCat').value;
  const watchOnly = $('#fWatch').checked;
  const shown = rows.filter((r) =>
    (!tier || r.tier === tier) && (!cat || r.category === cat) && (!watchOnly || r.watch) &&
    (!q || (r.name + ' ' + r.category + ' ' + r.chains.join(' ')).toLowerCase().includes(q)))
    .sort(sorters[$('#fSort').value]);
  $('#boardCount').textContent = `${shown.length} of ${rows.length} shown · ◆ = house watchlist (≥$50M, no token recorded)`;
  $('#board tbody').innerHTML = shown.map((r) => `<tr data-slug="${r.slug}" class="${state.selected === r.slug ? 'sel' : ''}">
    <td class="num">${r.rank}</td>
    <td><span class="nm">${esc(r.name)}</span> ${r.watch ? '<span class="watch" title="On the house watchlist">◆</span>' : ''}<div class="sub">${esc(r.category)} · ${esc(r.chains.slice(0, 3).join(', '))}${r.chains.length > 3 ? ' +' + (r.chains.length - 3) : ''}</div></td>
    <td>${chip(r.tier)}</td>
    <td class="num"><b>${money(r.implied)}</b></td><td class="num">${money(r.tvl)}</td>
    <td class="num ${r.change7d == null ? '' : r.change7d >= 0 ? 'up' : 'down'}">${r.change7d == null ? '—' : (r.change7d >= 0 ? '+' : '') + r.change7d.toFixed(1) + '%'}</td>
    <td class="num">${Math.round(r.prob * 100)}%</td>
    <td class="num">$${r.evPerDollar.toFixed(3)}</td><td class="num">$${r.evPerHour.toFixed(2)}</td>
    <td><input type="checkbox" class="cmp" data-slug="${r.slug}" ${state.compare.has(r.slug) ? 'checked' : ''} aria-label="Compare ${esc(r.name)}"></td></tr>`).join('')
    || '<tr><td colspan="10">No protocol matches those filters — loosen one.</td></tr>';
  document.querySelectorAll('#board tbody tr[data-slug]').forEach((tr) =>
    tr.addEventListener('click', (e) => { if (e.target.classList.contains('cmp')) return; openDetail(tr.dataset.slug); }));
  document.querySelectorAll('.cmp').forEach((cb) => cb.addEventListener('change', () => {
    if (cb.checked && state.compare.size >= 3) { cb.checked = false; return; }
    cb.checked ? state.compare.add(cb.dataset.slug) : state.compare.delete(cb.dataset.slug);
    renderCompare();
  }));
}
['q', 'fTier', 'fCat', 'fWatch', 'fSort'].forEach((id) =>
  $('#' + id).addEventListener('input', renderBoard));

/* ---------- detail + compare ---------- */
function openDetail(slug) {
  const r = bySlug.get(slug); if (!r) return;
  state.selected = slug;
  const factor = (label, v) => `<div class="factor"><span>${label}</span><div class="bar"><i style="width:${Math.min(100, v / 1.3 * 100)}%;background:var(--teal)"></i></div><b>×${v.toFixed(2)}</b></div>`;
  $('#detail').hidden = false;
  $('#detail').innerHTML = `<button class="close" aria-label="Close">✕</button>
    <div class="sub" style="color:var(--mut)">Rank #${r.rank} · ${esc(r.category)} ${r.watch ? '· ◆ watchlist' : ''}</div>
    <h2>${esc(r.name)} ${chip(r.tier)}</h2>
    <p style="color:var(--mut)">${esc(r.chains.join(', '))}${r.listed ? ' · tracked since ' + r.listed : ''}</p>
    <div class="kv">
      <div><b>${money(r.implied)}</b><span>implied value</span></div>
      <div><b>${money(r.tvl)}</b><span>TVL (${r.change7d == null ? '7d n/a' : (r.change7d >= 0 ? '+' : '') + r.change7d.toFixed(1) + '% 7d'})</span></div>
      <div><b>${Math.round(r.prob * 100)}%</b><span>launch-probability proxy</span></div>
      <div><b>${money(r.evPool)}</b><span>EV pool (15% alloc. ×3 active × prob.)</span></div>
      <div><b>$${r.evPerDollar.toFixed(3)}</b><span>EV per $1 deployed</span></div>
      <div><b>$${r.evPerHour.toFixed(2)}/hr</b><span>EV per upkeep hour ($1k)</span></div>
    </div>
    <h3>How the implied value is built</h3>
    <p class="fine" style="margin:0 0 8px">TVL ${money(r.tvl)} × category multiple ×${r.multiple.toFixed(3)} (median mcap/TVL of live-token ${esc(r.category)} protocols, shrunk to the global ×${meta.globalMultiple.toFixed(3)}), then:</p>
    ${factor('Momentum (7d)', r.momentum)}${factor('Durability (age)', r.durability)}${factor('Chain breadth', r.breadth)}
    <h3>Farm plan — ${r.setupMin} min setup, ${r.weeklyMin} min/week</h3>
    <ol>${r.farm_steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
    <h3>Risks &amp; checks</h3>
    <ul>${r.risks.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>`;
  $('#detail .close').addEventListener('click', () => { $('#detail').hidden = true; state.selected = null; renderBoard(); });
  renderBoard();
}

function renderCompare() {
  const list = [...state.compare].map((s) => bySlug.get(s)).filter(Boolean);
  const box = $('#compare');
  if (list.length < 2) { box.hidden = true; return; }
  const line = (label, f) => `<tr><td>${label}</td>${list.map((r) => `<td>${f(r)}</td>`).join('')}</tr>`;
  box.hidden = false;
  box.innerHTML = `<button class="close" aria-label="Close compare">✕</button><b>Compare</b>
    <table>${line('', (r) => `<b>${esc(r.name)}</b> #${r.rank}`)}
    ${line('Tier', (r) => r.tier)}${line('Implied value', (r) => money(r.implied))}
    ${line('TVL / 7d', (r) => money(r.tvl) + ' / ' + (r.change7d == null ? '—' : r.change7d.toFixed(1) + '%'))}
    ${line('Launch prob.', (r) => Math.round(r.prob * 100) + '%')}
    ${line('EV per $ · per hr', (r) => '$' + r.evPerDollar.toFixed(3) + ' · $' + r.evPerHour.toFixed(2))}
    ${line('Time', (r) => r.setupMin + ' min setup · ' + r.weeklyMin + ' min/wk')}</table>`;
  box.querySelector('.close').addEventListener('click', () => { state.compare.clear(); renderCompare(); renderBoard(); });
}

/* ---------- method ---------- */
$('#method').innerHTML = `<div class="panel-head"><h2>Method, in the open</h2><span class="hint">Snapshot ${meta.asOf} · ${esc(meta.source)}</span></div>
  <div class="method-grid">
    <div><h3>Who is on the board</h3><p>All ${rows.length} protocols that record no token and are not a wrapped, staked or bridged product of a trading token — the ${meta.watchlist}-name house watchlist (≥$50M) plus ${rows.length - meta.watchlist} earlier ones below the floor. ${meta.liveSetAside} live-token protocols are set aside, never ranked as pre-token.</p></div>
    <div><h3>Implied value</h3><p>TVL × a category multiple measured from the ${meta.calibratedFrom} live-token protocols in this same snapshot (median mcap/TVL, thin categories shrunk toward the global ×${meta.globalMultiple.toFixed(2)}), adjusted for 7-day momentum, age without a token, and chain breadth. No name is hardcoded.</p></div>
    <div><h3>Probability &amp; EV</h3><p>A category prior for “this business ends in a community token”, moved by size, growth, age and breadth. EV pool = implied × probability × 15% community allocation × 3 for active-points weighting over passive TVL; EV/$ shares that pool by TVL, so small protocols can beat giants per dollar while giants win on certainty.</p></div>
    <div><h3>What it cannot know</h3><p>Whether or when any token launches, real allocation rules, or eligibility. Treat EV as a sizing scenario: diversify, cap long-shots, and re-check a protocol's own announcements before depositing.</p></div>
  </div>`;

/* ---------- boot + screenshot-friendly hash states ---------- */
syncControls(); renderPortfolio(); renderFrontier(); renderTiers(); renderBoard();
const hash = new URLSearchParams(location.hash.slice(1));
if (hash.get('tier')) { $('#fTier').value = hash.get('tier'); renderBoard(); }
if (hash.get('capital')) { state.capital = +hash.get('capital'); syncControls(); renderPortfolio(); }
if (hash.get('detail')) openDetail(hash.get('detail'));
if (hash.get('compare')) { hash.get('compare').split(',').slice(0, 3).forEach((s) => state.compare.add(s)); renderCompare(); renderBoard(); }
// Focus deep-links (#view=frontier / #view=board) show one section at a time.
if (hash.get('view') === 'frontier') { $('#simulator').style.display = 'none'; }
if (hash.get('view') === 'board') { $('#simulator').style.display = 'none'; $('#frontierPanel').style.display = 'none'; }
