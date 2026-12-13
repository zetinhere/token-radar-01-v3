// Farm Portfolio Radar — token-radar-01 entry (Node 22, standard library only).
// Reads the sealed snapshot (/input/snapshot.json, or --input <file|dir>),
// scores every eligible pre-token protocol, writes /output/board.json and
// /output/data.js, copies dashboard/ + screenshots/, writes dossier.json last
// with the vendored make.fun library so the scorer can rebuild it byte for byte.
// Local run: mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const arg = (name: string, fallback: string): string => {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
};

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) { process.stderr.write(`no snapshot at ${inputFile}\n`); process.exit(2); }
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const radar = buildRadar(snapshot);
const issue = boardIssue(radar.rows, snapshot);
if (issue) { process.stderr.write(`board refused: ${issue}\n`); process.exit(1); }

mkdirSync(out, { recursive: true });
const board = radar.rows.map((r) => ({
  slug: r.slug, name: r.name, rank: r.rank, implied_value_usd: r.implied, farm_steps: r.farm_steps,
  category: r.category, tvl_usd: r.tvl, launch_probability: +r.prob.toFixed(3), tier: r.tier,
}));
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}
copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) { process.stderr.write(`screenshots/ holds ${shots.length}, need 3\n`); process.exit(1); }
writeFileSync(join(out, 'dossier.json'), buildDossier(out, {
  text_max_bytes: 65_536, screenshots: { max: 4, max_bytes: 524_288 },
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
}));
process.stdout.write(`farm portfolio radar: ${radar.meta.universe} protocols, ${radar.rows.length} eligible pre-token rows, watchlist ${radar.meta.watchlist}/${radar.meta.watchlist} covered, multiples calibrated from ${radar.meta.calibratedFrom} live-token protocols\n`);
