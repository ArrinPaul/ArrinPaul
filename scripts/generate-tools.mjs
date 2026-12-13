// Builds assets/cards/tools.svg, the tech stack wall, from live repository data instead of a hand-written list.
//
// How a tool gets on the wall:
//   * Repositories scanned: my own non-fork repositories, plus repositories in my organisations that I have
//     committed to or opened pull requests on.
//   * Languages come from each repository's primary language on GitHub.
//   * Everything else is detected from dependency files (package.json, requirements*.txt, pyproject.toml,
//     pom.xml) and from files such as Dockerfile, vercel.json and .github/workflows.
//   * A tool is shown only if it is used in at least MIN_REPOS repositories. Within a group, the most used
//     tool comes first.
//
// Usage: GH_TOKEN=... node scripts/generate-tools.mjs [--dry-run]
// If any API call fails, nothing is written and the previous image stays in place.

import fs from 'node:fs';
import path from 'node:path';
import { toLight } from './theme.mjs';

const TOKEN = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
const OUT = process.env.CARDS_DIR || 'assets/cards';
const DRY_RUN = process.argv.includes('--dry-run');
const MIN_REPOS = Number(process.env.MIN_REPOS || 2);

if (!TOKEN) {
  console.error('GH_TOKEN (or GITHUB_TOKEN) is required.');
  process.exit(1);
}

// Tool name -> group and the keys that detect it. Keys: lang:<GitHub language>, npm:<package>, py:<package>,
// java:<artifactId>, file:<marker>. Add a line here to recognise a new tool.
const CATALOG = {
  TypeScript: ['Languages', 'lang:TypeScript'],
  Python: ['Languages', 'lang:Python'],
  JavaScript: ['Languages', 'lang:JavaScript'],
  Java: ['Languages', 'lang:Java'],
  React: ['Frontend', 'npm:react'],
  'Next.js': ['Frontend', 'npm:next'],
  'Tailwind CSS': ['Frontend', 'npm:tailwindcss'],
  Vite: ['Frontend', 'npm:vite'],
  'Framer Motion': ['Frontend', 'npm:framer-motion', 'npm:motion'],
  'Three.js': ['Frontend', 'npm:three'],
  Angular: ['Frontend', 'npm:@angular/core'],
  'Node.js': ['Backend', 'npm:express', 'npm:@nestjs/core', 'npm:fastify', 'npm:socket.io', 'npm:ts-node', 'npm:tsx'],
  Express: ['Backend', 'npm:express'],
  NestJS: ['Backend', 'npm:@nestjs/core'],
  FastAPI: ['Backend', 'py:fastapi'],
  Flask: ['Backend', 'py:flask'],
  'Spring Boot': ['Backend', 'java:spring-boot-starter-web', 'java:spring-boot-starter-parent'],
  'Socket.IO': ['Backend', 'npm:socket.io', 'npm:socket.io-client'],
  PostgreSQL: ['Data', 'npm:pg', 'npm:postgres', 'py:psycopg2', 'py:psycopg2-binary', 'py:psycopg', 'py:asyncpg', 'py:pgvector'],
  Supabase: ['Data', 'npm:@supabase/supabase-js', 'npm:@supabase/ssr', 'py:supabase'],
  Convex: ['Data', 'npm:convex'],
  MongoDB: ['Data', 'npm:mongoose', 'npm:mongodb', 'py:pymongo', 'py:motor'],
  Redis: ['Data', 'npm:ioredis', 'npm:redis', 'py:redis'],
  Firebase: ['Data', 'npm:firebase', 'npm:firebase-admin', 'py:firebase-admin'],
  PyTorch: ['AI and ML', 'py:torch'],
  TensorFlow: ['AI and ML', 'py:tensorflow', 'npm:@tensorflow/tfjs'],
  MediaPipe: ['AI and ML', 'py:mediapipe', 'npm:@mediapipe/tasks-vision', 'npm:@mediapipe/hands'],
  'scikit-learn': ['AI and ML', 'py:scikit-learn'],
  NumPy: ['AI and ML', 'py:numpy'],
  pandas: ['AI and ML', 'py:pandas'],
  Docker: ['DevOps and testing', 'file:docker'],
  'GitHub Actions': ['DevOps and testing', 'file:github-actions'],
  Vercel: ['DevOps and testing', 'file:vercel'],
  Vitest: ['DevOps and testing', 'npm:vitest'],
  Playwright: ['DevOps and testing', 'npm:@playwright/test', 'py:playwright'],
  pytest: ['DevOps and testing', 'py:pytest'],
};
const GROUP_COLORS = {
  Languages: '#58a6ff', Frontend: '#3fb950', Backend: '#d29922', Data: '#f778ba',
  'AI and ML': '#a371f7', 'DevOps and testing': '#ffa657',
};

// ---------- GitHub API ----------

const headers = { Authorization: `Bearer ${TOKEN}`, 'User-Agent': 'profile-tools', 'X-GitHub-Api-Version': '2022-11-28' };

async function request(url, accept) {
  let lastError;
  for (let attempt = 1; attempt <= 4; attempt++) {
    const res = await fetch(url, { headers: { ...headers, Accept: accept } }).catch((e) => ({ ok: false, status: 0, error: e }));
    if (res.ok) return res;
    if (res.status === 404 || res.status === 409) return null; // missing file or empty repository
    lastError = new Error(`GitHub API ${res.status} for ${url}`);
    if (!(res.status === 0 || res.status === 403 || res.status === 429 || res.status >= 500)) throw lastError;
    await new Promise((r) => setTimeout(r, attempt * 2000));
  }
  throw lastError;
}
const api = async (p) => (await request(`https://api.github.com${p}`, 'application/vnd.github+json'))?.json() ?? null;
const rawFile = async (repo, p) => (await request(`https://api.github.com/repos/${repo}/contents/${encodeURI(p)}`, 'application/vnd.github.raw'))?.text() ?? null;

async function gql(query) {
  const res = await fetch('https://api.github.com/graphql', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(`GraphQL: ${JSON.stringify(json.errors || res.status)}`);
  return json.data;
}

async function listRepos() {
  const own = [];
  for (let page = 1; ; page++) {
    const batch = await api(`/user/repos?affiliation=owner&visibility=all&per_page=100&page=${page}`);
    own.push(...batch.filter((r) => !r.fork && !r.archived));
    if (batch.length < 100) break;
  }
  const d = await gql(`{ viewer { organizations(first: 50) { nodes { login } }
    repositoriesContributedTo(first: 100, includeUserRepositories: false, contributionTypes: [COMMIT, PULL_REQUEST]) {
      nodes { nameWithOwner isFork isArchived primaryLanguage { name } owner { login } } } } }`);
  const orgs = new Set(d.viewer.organizations.nodes.map((o) => o.login.toLowerCase()));
  const orgRepos = d.viewer.repositoriesContributedTo.nodes.filter((r) => orgs.has(r.owner.login.toLowerCase()) && !r.isFork && !r.isArchived);
  return [
    ...own.map((r) => ({ name: r.full_name, language: r.language })),
    ...orgRepos.map((r) => ({ name: r.nameWithOwner, language: r.primaryLanguage?.name })),
  ];
}

// ---------- detection ----------

const MANIFEST = /(^|\/)(package\.json|requirements[^/]*\.txt|pyproject\.toml|pom\.xml)$/;

function parseManifest(file, text, add) {
  if (file.endsWith('package.json')) {
    try {
      const pj = JSON.parse(text);
      for (const d of Object.keys({ ...pj.dependencies, ...pj.devDependencies })) add(`npm:${d}`);
    } catch { /* not valid JSON: skip */ }
  } else if (file.endsWith('.txt')) {
    for (const line of text.split('\n')) {
      const name = line.trim().split(/[=<>~!\[; ]/)[0].toLowerCase();
      if (name && !name.startsWith('#') && !name.startsWith('-')) add(`py:${name}`);
    }
  } else if (file.endsWith('pyproject.toml')) {
    for (const m of text.matchAll(/^\s*"?([A-Za-z0-9_.-]+)\s*(?:[=<>~!\[]|"|$)/gm)) add(`py:${m[1].toLowerCase()}`);
  } else if (file.endsWith('pom.xml')) {
    for (const m of text.matchAll(/<artifactId>([^<]+)<\/artifactId>/g)) add(`java:${m[1]}`);
  }
}

async function scanRepo(repo) {
  const keys = new Set();
  const add = (k) => keys.add(k);
  if (repo.language) add(`lang:${repo.language}`);
  const tree = await api(`/repos/${repo.name}/git/trees/HEAD?recursive=1`);
  const paths = (tree?.tree || []).map((t) => t.path).filter((p) => !/(^|\/)(node_modules|vendor|dist|build)\//.test(p));
  for (const p of paths) {
    const base = p.split('/').pop();
    if (base === 'Dockerfile' || /^docker-compose.*\.ya?ml$/.test(base) || /^compose\.ya?ml$/.test(base)) add('file:docker');
    if (/^\.github\/workflows\/.+\.ya?ml$/.test(p)) add('file:github-actions');
    if (base === 'vercel.json') add('file:vercel');
  }
  for (const file of paths.filter((p) => MANIFEST.test(p)).slice(0, 20)) {
    const text = await rawFile(repo.name, file);
    if (text) parseManifest(file, text, add);
  }
  return keys;
}

// ---------- drawing ----------

const LOGOS = JSON.parse(fs.readFileSync(new URL('./tool-logos.json', import.meta.url), 'utf8'));
// Logos that are black or very dark navy would vanish on the dark card; their dark parts are drawn light.
const LIGHTEN = new Set(['Express', 'Three.js', 'Flask', 'Socket.IO', 'Vercel', 'pandas']);
const LIGHT = '#e6edf3';
const DARK_FILL = /(fill|stroke)(=|:\s*)"?(#000000|#000|black|#130754|#150458|#010101|#0a0a0a|#231f20)\b"?/gi;

// Turns a stored logo into a nested <svg> placed at (x, y). IDs are prefixed per logo, because several logos
// use the same gradient IDs and would otherwise paint with each other's colours.
let logoCount = 0;
function embedLogo(name, x, y, size) {
  const logo = LOGOS[name];
  if (!logo) return null;
  const p = `l${++logoCount}-`;
  let svg = logo.svg.replace(/<\?xml[^>]*\?>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<!DOCTYPE[^>]*>/gi, '');
  svg = svg
    .replace(/\bid="([^"]+)"/g, `id="${p}$1"`)
    .replace(/url\(\s*['"]?#([^)'"]+)['"]?\s*\)/g, `url(#${p}$1)`)
    .replace(/((?:xlink:)?href)="#([^"]+)"/g, `$1="#${p}$2"`);
  if (LIGHTEN.has(name)) svg = svg.replace(DARK_FILL, (m, prop, sep) => (sep === '=' ? `${prop}="${LIGHT}"` : `${prop}:${LIGHT}`));
  const open = svg.match(/<svg\b[^>]*>/)[0];
  const viewBox = open.match(/viewBox="([^"]+)"/)?.[1] ||
    `0 0 ${parseFloat(open.match(/width="([\d.]+)/)?.[1] || 128)} ${parseFloat(open.match(/height="([\d.]+)/)?.[1] || 128)}`;
  const inner = svg.slice(svg.indexOf(open) + open.length, svg.lastIndexOf('</svg>'));
  // Paths with no fill default to black, so a light default is set on the wrapper for dark logos.
  const fill = LIGHTEN.has(name) ? ` fill="${LIGHT}"` : '';
  return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="${viewBox}" preserveAspectRatio="xMidYMid meet"${fill}>${inner}</svg>`;
}

const W = 800, PAD = 24, CHIP_H = 28, GAP = 8, FONT = "'Segoe UI', Ubuntu, 'Helvetica Neue', Arial, sans-serif";
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// Rough text width for 13px sans-serif; chips are padded so a small error never clips the label.
const textW = (s) => Math.round(s.length * 7.7 + 4);

function icon(name, ix, iy, accent) {
  const logo = embedLogo(name, ix - 1, iy - 1, 18);
  if (logo) return logo;
  const m = name.slice(0, 2);
  return `<rect x="${ix}" y="${iy}" width="16" height="16" rx="4" fill="none" stroke="${accent}"/><text x="${ix + 8}" y="${iy + 11}" text-anchor="middle" style="font-size:7.5px;font-weight:700;fill:${accent}">${esc(m)}</text>`;
}

function draw(groups, repoCount) {
  const parts = [];
  let lx = PAD;
  for (const g of groups) {
    parts.push(`<circle cx="${lx + 5}" cy="58" r="5" fill="${g.color}"/><text x="${lx + 16}" y="62" class="m">${esc(g.name)}</text>`);
    lx += 16 + textW(g.name) + 18;
  }
  let x = PAD, y = 82;
  for (const g of groups) {
    for (const t of g.tools) {
      const w = textW(t) + 48;
      if (x + w > W - PAD) { x = PAD; y += CHIP_H + GAP; }
      parts.push(
        `<g><rect x="${x}" y="${y}" width="${w}" height="${CHIP_H}" rx="14" fill="#161b22" stroke="${g.color}" stroke-opacity=".55"/>` +
          icon(t, x + 10, y + 6, g.color) +
          `<text x="${x + 33}" y="${y + 18}" class="c">${esc(t)}</text></g>`,
      );
      x += w + GAP;
    }
  }
  const H = y + CHIP_H + PAD;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="t d">
<title id="t">Tech stack</title><desc id="d">${esc(groups.map((g) => `${g.name}: ${g.tools.join(', ')}`).join('. '))}</desc>
<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0d1117"/><stop offset="1" stop-color="#101826"/></linearGradient>
<linearGradient id="bar" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#58a6ff"/><stop offset="0.5" stop-color="#a371f7"/><stop offset="1" stop-color="#3fb950"/></linearGradient></defs>
<rect x="0.5" y="0.5" rx="8" width="${W - 1}" height="${H - 1}" fill="url(#bg)" stroke="#30363d"/>
<rect x="1" y="1" rx="1.5" width="${W - 2}" height="3" fill="url(#bar)" opacity=".85"/>
<style>text{font-family:${FONT}}.h{font-size:16px;font-weight:600;fill:#58a6ff}.m{font-size:11px;fill:#8b949e}.c{font-size:13px;fill:#c9d1d9}</style>
<text x="${PAD}" y="34" class="h">Tech stack</text>
${parts.join('\n')}
</svg>
`;
}

// ---------- main ----------

async function main() {
  const repos = await listRepos();
  const usage = new Map(); // tool -> Set of repos
  for (const repo of repos) {
    const keys = await scanRepo(repo);
    for (const [tool, [, ...detectors]] of Object.entries(CATALOG)) {
      if (detectors.some((k) => keys.has(k))) (usage.get(tool) || usage.set(tool, new Set()).get(tool)).add(repo.name);
    }
  }
  const groups = Object.keys(GROUP_COLORS)
    .map((name) => ({
      name,
      color: GROUP_COLORS[name],
      tools: Object.keys(CATALOG)
        .filter((t) => CATALOG[t][0] === name && (usage.get(t)?.size || 0) >= MIN_REPOS)
        .sort((a, b) => usage.get(b).size - usage.get(a).size || a.localeCompare(b)),
    }))
    .filter((g) => g.tools.length > 0);

  for (const g of groups) console.log(`${g.name}: ${g.tools.map((t) => `${t} (${usage.get(t).size})`).join(', ')}`);
  console.log(`Scanned ${repos.length} repositories.`);
  if (DRY_RUN) return;
  fs.mkdirSync(OUT, { recursive: true });
  const svg = draw(groups, repos.length);
  fs.writeFileSync(path.join(OUT, 'tools.svg'), svg);
  fs.writeFileSync(path.join(OUT, 'tools-light.svg'), toLight(svg));
  console.log(`Wrote ${OUT}/tools.svg and tools-light.svg`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
