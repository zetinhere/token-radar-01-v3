// Farm Portfolio Radar model.
// Decision-first: instead of asking only "how big could the token be?", every
// protocol also gets a launch-probability proxy, an expected-value pool, and
// efficiency scores (EV per dollar deployed, EV per hour of upkeep) so a
// reader can build a diversified farming portfolio for a real budget.
//
// Implied value is calibrated from the snapshot itself: for protocols whose
// token already trades we measure market-cap / TVL, take the median multiple
// per category, shrink thin categories toward the global median, then apply
// that multiple to a pre-token protocol's TVL with momentum, durability and
// chain-breadth adjustments. No protocol name is special-cased anywhere.

export interface Protocol {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
}
export interface Snapshot { as_of: string; source: string; floor_usd: number; protocols: Protocol[]; watchlist: string[]; }

export function parseSnapshot(text: string): Snapshot {
  const d = JSON.parse(text);
  if (!Array.isArray(d.protocols) || !Array.isArray(d.watchlist)) throw new Error('snapshot shape');
  return d as Snapshot;
}

const EXCLUDED = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX', 'Cross Chain Bridge']);
const EXCHANGES = new Set(['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini']);

/** Pre-token and not a wrapped/staked/bridged product of a trading token. */
export function eligible(p: Protocol): boolean {
  if (p.gecko_id || p.symbol) return false;
  if (p.category && EXCLUDED.has(p.category)) return false;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return false;
  if (/\s(v\d+(\.\d+)?|\d+\.\d+)$/i.test(p.name)) return false;
  if (EXCHANGES.has(p.name.split(/\s+/)[0] ?? '')) return false;
  return p.tvl_usd > 0;
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : 0;
};
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Category mcap/TVL multiples measured from live-token protocols in-snapshot. */
export function calibrate(snap: Snapshot) {
  const live = snap.protocols.filter((p) => p.mcap_usd && p.tvl_usd >= 20_000_000 && !(p.category && EXCLUDED.has(p.category)));
  const global = median(live.map((p) => p.mcap_usd! / p.tvl_usd));
  const byCat = new Map<string, number[]>();
  for (const p of live) {
    const k = p.category ?? 'Other';
    byCat.set(k, [...(byCat.get(k) ?? []), p.mcap_usd! / p.tvl_usd]);
  }
  const multiples = new Map<string, { multiple: number; n: number }>();
  for (const [cat, xs] of byCat) {
    const w = xs.length / (xs.length + 4); // shrink thin samples to the global median
    multiples.set(cat, { multiple: clamp(w * median(xs) + (1 - w) * global, 0.02, 0.75), n: xs.length });
  }
  return { global, liveCount: live.length, multiples };
}

// How often a category's business model ends in a community token, as a prior
// the snapshot figures then move up or down. Categories not listed sit mid.
const LAUNCH_PRIOR: Record<string, number> = {
  'Dexs': 0.62, 'Derivatives': 0.60, 'Prediction Market': 0.66, 'Launchpad': 0.64,
  'Lending': 0.52, 'CDP': 0.50, 'Yield': 0.48, 'Yield Aggregator': 0.50,
  'Basis Trading': 0.46, 'Restaking': 0.55, 'Collateral Markets': 0.52,
  'Chain': 0.58, 'Liquidity Manager': 0.44, 'Leveraged Farming': 0.46,
  'Onchain Capital Allocator': 0.40, 'Risk Curators': 0.34, 'RWA': 0.38,
  'Payments': 0.42, 'Indexes': 0.40, 'Farm': 0.52, 'Staking Pool': 0.44,
};

// Minutes to open a position and to keep it healthy each week, by category.
const EFFORT: Record<string, [number, number]> = {
  'Dexs': [25, 20], 'Derivatives': [35, 45], 'Prediction Market': [20, 30],
  'Lending': [20, 10], 'CDP': [30, 20], 'Yield': [20, 10], 'Yield Aggregator': [15, 8],
  'RWA': [45, 10], 'Risk Curators': [15, 5], 'Onchain Capital Allocator': [15, 5],
  'Basis Trading': [40, 30], 'Restaking': [20, 8], 'Chain': [30, 20],
};
const effort = (cat: string | null): [number, number] => EFFORT[cat ?? ''] ?? [25, 12];

const PLAYBOOK: Record<string, string[]> = {
  'Dexs': ['Swap both directions weekly and add LP to a top pair', 'Keep LP in for full epochs; snapshot weight usually rewards duration over size'],
  'Derivatives': ['Open small real positions both long and short; volume and open-interest days both count', 'Avoid wash-like round trips — vary size, pair and holding time'],
  'Prediction Market': ['Trade several markets with genuine two-sided flow, not one big bet', 'Provide liquidity on liquid markets and leave resting orders through resolution'],
  'Lending': ['Supply a core asset and borrow a small amount against it so both sides register', 'Keep utilisation healthy; a near-liquidation wallet earns nothing'],
  'CDP': ['Mint the stablecoin against collateral and use it in the protocol’s own pools', 'Repay and re-mint once so the account shows a full lifecycle'],
  'RWA': ['Complete any KYC early — it is the usual bottleneck, not the deposit', 'Hold through at least one full yield cycle and reinvest the payout once'],
  'Risk Curators': ['Deposit into the curator’s flagship vault on its cheapest chain', 'Stay through a rebalance; curator points typically weight time-in-vault'],
  'Onchain Capital Allocator': ['Deposit into the main vault and claim/reinvest rewards on schedule', 'Bridge a small amount in natively if the vault spans chains'],
  'Yield': ['Deposit into the headline strategy and compound rewards weekly', 'Use the native asset route, not a wrapped shortcut, where one exists'],
  'Yield Aggregator': ['Pick one vault and stay; hopping resets most duration multipliers', 'Auto-compound on, then check monthly that the strategy has not migrated'],
  'Basis Trading': ['Run the hedged position at modest leverage and keep margin buffer above 30%', 'Log funding paid/received; close and reopen cleanly once'],
  'Restaking': ['Restake a liquid-staking asset and delegate to an active operator', 'Claim rewards and restake them so compounding is visible on-chain'],
  'Chain': ['Bridge in, transact weekly, and use two or three native apps', 'Keep a small native-gas balance so activity never lapses for fees'],
};
const GENERIC = ['Use the core product weekly with real, varied activity', 'Keep funds in through full epochs; duration usually beats one large deposit'];

export interface Row {
  slug: string; name: string; category: string; chains: string[]; tvl: number;
  change7d: number | null; listed: string | null; ageDays: number | null; watch: boolean;
  rank: number; implied: number; multiple: number; prob: number; tier: string;
  evPool: number; evPerDollar: number; setupMin: number; weeklyMin: number; evPerHour: number;
  momentum: number; durability: number; breadth: number; farm_steps: string[]; risks: string[];
}

const money = (x: number) => x >= 1e9 ? `$${(x / 1e9).toFixed(2)}B` : x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : `$${Math.round(x).toLocaleString('en-US')}`;

function farmSteps(p: Protocol, setup: number, weekly: number, tier: string): string[] {
  const cat = p.category ?? 'Other';
  const chain = p.chains[0] ?? 'its home chain';
  const cheap = p.chains.length > 1 ? `It runs on ${p.chains.length} chains (${p.chains.slice(0, 4).join(', ')}…): pick the lowest-fee one for routine top-ups, keep core activity where liquidity is deepest.` : `All activity sits on ${chain}; budget gas accordingly.`;
  const play = PLAYBOOK[cat] ?? GENERIC;
  return [
    `Set up (${setup} min, ~$2–15 gas): fresh wallet, fund on ${chain}, connect to ${p.name} and make a first small deposit or trade so the account exists before any snapshot.`,
    `${play[0]}. Size it to your portfolio slice — ${tier === 'Blue-chip likely' ? 'this is a core position, fund it properly' : tier === 'Momentum' ? 'a mid-size position is enough while momentum lasts' : 'keep it small; this is a lottery ticket, not a core holding'}.`,
    `${play[1]}. ${cheap}`,
    `Upkeep (${weekly} min/week): check the position weekly, claim and reinvest any points or rewards, and top up after big TVL inflows so your share is not diluted.`,
    `Exit discipline: if TVL falls 40% from ${money(p.tvl_usd)} or the team rules out a token, unwind to stables and rotate the capital to the next name on this board.`,
  ];
}

function risks(p: Protocol, prob: number, ageDays: number | null): string[] {
  const r: string[] = [];
  r.push(`Records no token in the snapshot — that is DefiLlama’s record, not proof none exists; verify before depositing.`);
  if (prob < 0.35) r.push('Launch probability proxy is low: the business may never need a community token.');
  if ((p.change_7d ?? 0) < -8) r.push(`TVL fell ${Math.abs(p.change_7d!).toFixed(1)}% in 7 days — momentum is against you; stage entries.`);
  if (ageDays !== null && ageDays < 180) r.push('Tracked for under six months: smart-contract and team risk are unseasoned.');
  if (p.chains.length === 1) r.push(`Single-chain (${p.chains[0]}): bridge and gas risk concentrate here.`);
  r.push('Airdrop allocation, eligibility and snapshot timing are unknowable; EV figures are scenario math, not a promise.');
  return r.slice(0, 4);
}

export function buildRadar(snap: Snapshot) {
  const cal = calibrate(snap);
  const watch = new Set(snap.watchlist);
  const asOf = Date.parse(snap.as_of + 'T00:00:00Z');
  const rows: Row[] = [];
  for (const p of snap.protocols) {
    if (!eligible(p)) continue;
    const cat = p.category ?? 'Other';
    const multiple = cal.multiples.get(cat)?.multiple ?? cal.global;
    const ageDays = p.listed_at ? Math.max(0, Math.round((asOf - Date.parse(p.listed_at + 'T00:00:00Z')) / 86400000)) : null;
    const momentum = 1 + clamp(p.change_7d ?? 0, -30, 30) / 100 * 0.6;
    const durability = ageDays === null ? 0.92 : clamp(0.82 + 0.16 * Math.log10(1 + ageDays / 90), 0.82, 1.14);
    const breadth = 1 + Math.min(0.12, 0.03 * Math.log2(Math.max(1, p.chains.length)));
    const implied = Math.max(1000, Math.round(p.tvl_usd * multiple * momentum * durability * breadth));
    // Launch-probability proxy: category prior moved by size, growth, age, breadth.
    let prob = LAUNCH_PRIOR[cat] ?? 0.42;
    prob += clamp((Math.log10(p.tvl_usd) - 7.7) * 0.055, -0.08, 0.09);
    prob += clamp((p.change_7d ?? 0) / 100, -0.08, 0.08);
    if (ageDays !== null) prob += ageDays < 120 ? -0.06 : ageDays > 1460 ? -0.09 : 0.02;
    prob += Math.min(0.03, 0.006 * p.chains.length);
    prob = clamp(prob, 0.04, 0.72);
    const tier = prob >= 0.52 && p.tvl_usd >= 120_000_000 ? 'Blue-chip likely'
      : (p.change_7d ?? 0) >= 2 || prob >= 0.44 ? 'Momentum' : 'Long-shot';
    const [setupMin, weeklyMin] = effort(p.category);
    // Scenario: 15% of implied value is a community allocation and an active
    // points farmer captures roughly 3x a passive pro-rata share of it (points
    // programs weight early, repeated activity over idle TVL). EV per $1 for a
    // season; EV/hour for a $1,000 position held 26 weeks incl. setup+upkeep.
    const evPool = implied * prob * 0.15 * 3;
    const evPerDollar = evPool / p.tvl_usd;
    const hours26 = setupMin / 60 + (weeklyMin * 26) / 60;
    const evPerHour = (1000 * evPerDollar) / hours26;
    rows.push({
      slug: p.slug, name: p.name, category: cat, chains: p.chains, tvl: p.tvl_usd,
      change7d: p.change_7d, listed: p.listed_at, ageDays, watch: watch.has(p.slug),
      rank: 0, implied, multiple, prob, tier, evPool, evPerDollar, setupMin, weeklyMin,
      evPerHour, momentum, durability, breadth,
      farm_steps: farmSteps(p, setupMin, weeklyMin, tier), risks: risks(p, prob, ageDays),
    });
  }
  rows.sort((a, b) => b.implied - a.implied || a.slug.localeCompare(b.slug));
  rows.forEach((r, i) => { r.rank = i + 1; });
  const live = snap.protocols.filter((p) => p.gecko_id || p.symbol).length;
  return {
    rows,
    meta: {
      asOf: snap.as_of, source: snap.source, floor: snap.floor_usd,
      universe: snap.protocols.length, watchlist: snap.watchlist.length,
      eligible: rows.length, liveSetAside: live, calibratedFrom: cal.liveCount,
      globalMultiple: cal.global,
      multiples: [...cal.multiples.entries()].map(([cat, v]) => ({ cat, multiple: v.multiple, n: v.n })).sort((a, b) => b.multiple - a.multiple),
    },
  };
}

export function boardIssue(rows: Row[], snap: Snapshot): string | null {
  if (rows.length < 100 || rows.length > 4000) return `rows=${rows.length}`;
  const slugs = new Set(rows.map((r) => r.slug));
  for (const w of snap.watchlist) if (!slugs.has(w)) return `watchlist missing ${w}`;
  for (let i = 1; i < rows.length; i++) if (rows[i]!.implied > rows[i - 1]!.implied) return 'implied rises';
  for (const r of rows) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `steps ${r.slug}`;
    for (const s of r.farm_steps) if (s.trim().length < 20 || s.trim().length > 600) return `step length ${r.slug}`;
  }
  return null;
}

export const dataScript = (radar: ReturnType<typeof buildRadar>) =>
  `window.RADAR=${JSON.stringify(radar)};\n`;
