// Renders 1200x627 social share images into public/og/ with headless Chrome.
// One per published case study, plus default.png for every other page.
// Usage: npm run og                 all images
//        npm run og -- <slug> ...   only those case studies
// (set CHROME_PATH if Chrome is not in /Applications)
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import yaml from 'js-yaml';

const CHROME =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const WORK = 'src/content/work';
const OUT = 'public/og';

const esc = (s) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Colors, font, and logo mirror src/styles/global.css and src/components/Nav.astro.
const template = ({ eyebrow, title, line }) => `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=block" rel="stylesheet">
<style>
*{box-sizing:border-box;margin:0}
body{width:1200px;height:627px;overflow:hidden;background:#08090b;color:#e9eef1;font-family:Inter,sans-serif;-webkit-font-smoothing:antialiased}
.card{width:1200px;height:627px;padding:64px 72px;display:flex;flex-direction:column;justify-content:space-between;background:radial-gradient(60% 70% at 50% -8%,rgba(79,209,165,.16),transparent 72%)}
.logo{display:flex;align-items:center;gap:14px;font-size:26px;font-weight:600;letter-spacing:.08em}
.eyebrow{font-size:22px;font-weight:600;letter-spacing:.2em;text-transform:uppercase;color:#4fd1a5}
h1{font-size:88px;line-height:1.06;letter-spacing:-.025em;font-weight:700;margin-top:22px;max-width:1040px;text-wrap:balance}
p{font-size:32px;line-height:1.4;color:#8b959b;margin-top:24px;max-width:960px;text-wrap:balance}
.foot{display:flex;align-items:center;justify-content:space-between;border-top:1px solid #242b30;padding-top:26px;font-size:24px}
.foot b{font-weight:600}.foot span{color:#8b959b}
</style></head><body><div class="card">
<div class="logo"><svg width="48" height="48" viewBox="0 0 32 32"><rect x="6" y="8" width="5" height="16" rx="2.5" fill="#4fd1a5"/><rect x="14" y="8" width="5" height="16" rx="2.5" fill="#4fd1a5"/><rect x="22" y="18" width="5" height="6" rx="2.5" fill="#ec6a4d"/></svg>SF</div>
<div id="mid"><div class="eyebrow">${esc(eyebrow)}</div><h1>${esc(title)}</h1>${line ? `<p>${esc(line)}</p>` : ''}</div>
<div class="foot"><b>Stephanie Frignoca</b><span>pagefrignoca.com</span></div>
</div><script>
// Shrink long titles until the middle block leaves room for the logo and footer.
document.fonts.ready.then(() => {
  const h = document.querySelector('h1'), mid = document.getElementById('mid');
  for (let s = 88; s > 48 && mid.offsetHeight > 330; s -= 2) h.style.fontSize = s + 'px';
});
</script></body></html>`;

const cards = [
  {
    slug: 'default',
    eyebrow: 'GTM data quality and CRM systems',
    title: 'Architecting the data foundations behind GTM intelligence.',
  },
];
for (const file of (await readdir(WORK)).filter((f) => f.endsWith('.md')).sort()) {
  const d = yaml.load((await readFile(join(WORK, file), 'utf8')).split(/^---$/m)[1]);
  if (d.draft) continue;
  cards.push({
    slug: file.replace(/\.md$/, ''),
    version: d.social?.imageVersion,
    eyebrow: `${d.hero.eyebrow ?? 'Case study'} · ${d.type}`,
    title: d.title,
    line: d.social?.tagline ?? d.overview?.pullLine,
  });
}

const only = process.argv.slice(2);
const unknown = only.filter((s) => !cards.some((c) => c.slug === s));
if (unknown.length) throw new Error(`No published card for: ${unknown.join(', ')}`);

await mkdir(OUT, { recursive: true });
const tmp = await mkdtemp(join(tmpdir(), 'og-'));

async function render(card) {
  const html = join(tmp, `${card.slug}.html`);
  const shot = join(tmp, `${card.slug}.png`);
  await writeFile(html, template(card));
  await new Promise((resolve) => {
    execFile(
      CHROME,
      [
        '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
        `--user-data-dir=${join(tmp, `profile-${card.slug}`)}`,
        '--window-size=1200,627', '--virtual-time-budget=8000',
        `--screenshot=${shot}`, pathToFileURL(html).href,
      ],
      { timeout: 30_000 },
      resolve, // Chrome can exit non-zero after a good shot; the file check decides.
    );
  });
  await stat(shot); // throws if Chrome produced nothing
  const name = `${card.slug}${card.version ? `-v${card.version}` : ''}.png`;
  await writeFile(join(OUT, name), await readFile(shot));
  console.log(`${OUT}/${name}`);
}

try {
  const queue = cards.filter((c) => !only.length || only.includes(c.slug));
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      while (queue.length) await render(queue.shift());
    }),
  );
} finally {
  await rm(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
