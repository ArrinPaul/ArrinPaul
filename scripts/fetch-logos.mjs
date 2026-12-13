// One-time helper: downloads the official, full-colour logos from Devicon (MIT licence;
// https://github.com/devicons/devicon) and stores them in scripts/tool-logos.json, so the tech stack image
// embeds them and loads nothing from outside when it is viewed. The logos remain trademarks of their owners.
//
// A few tools are not in Devicon; for those the Simple Icons mark (CC0) is used in its brand colour.
// Usage: node scripts/fetch-logos.mjs

import fs from 'node:fs';

const DEVICON = 'https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons';
const SIMPLE_ICONS = 'https://cdn.jsdelivr.net/npm/simple-icons@latest';

// Tool -> Devicon icon name. Variant "original" is the full-colour logo.
const DEVICONS = {
  TypeScript: 'typescript', Python: 'python', JavaScript: 'javascript', Java: 'java', React: 'react',
  'Next.js': 'nextjs', 'Tailwind CSS': 'tailwindcss', Vite: 'vitejs', 'Three.js': 'threejs', Angular: 'angular',
  'Node.js': 'nodejs', Express: 'express', NestJS: 'nestjs', FastAPI: 'fastapi', Flask: 'flask',
  'Spring Boot': 'spring', 'Socket.IO': 'socketio', PostgreSQL: 'postgresql', MongoDB: 'mongodb', Redis: 'redis',
  Supabase: 'supabase', Firebase: 'firebase', PyTorch: 'pytorch', TensorFlow: 'tensorflow',
  'scikit-learn': 'scikitlearn', NumPy: 'numpy', pandas: 'pandas', Docker: 'docker',
  'GitHub Actions': 'githubactions', Vercel: 'vercel', Vitest: 'vitest', Playwright: 'playwright', pytest: 'pytest',
};
// Not in Devicon: Simple Icons slug and the brand colour to draw it in.
const FALLBACKS = {
  'Framer Motion': ['framer', '0055FF'],
  Convex: ['convex', 'EE342F'],
  MediaPipe: ['mediapipe', '0097A7'],
};

const out = {};
for (const [tool, name] of Object.entries(DEVICONS)) {
  const res = await fetch(`${DEVICON}/${name}/${name}-original.svg`);
  if (!res.ok) { console.warn(`No Devicon logo for ${tool}`); continue; }
  out[tool] = { svg: (await res.text()).trim(), source: 'devicon' };
}
for (const [tool, [slug, hex]] of Object.entries(FALLBACKS)) {
  const res = await fetch(`${SIMPLE_ICONS}/icons/${slug}.svg`);
  const d = res.ok ? (await res.text()).match(/<path d="([^"]+)"/)?.[1] : null;
  if (!d) { console.warn(`No logo for ${tool}`); continue; }
  out[tool] = { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#${hex}" d="${d}"/></svg>`, source: 'simple-icons' };
}
fs.writeFileSync('scripts/tool-logos.json', JSON.stringify(out, null, 1));
console.log(`Saved ${Object.keys(out).length} logos`);
