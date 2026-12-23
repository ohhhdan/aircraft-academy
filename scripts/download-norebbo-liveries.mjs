/**
 * Download painted livery side views from Norebbo.
 *
 * Sources:
 *   - every post in https://www.norebbo.com/category/airline-liveries/
 *   - livery images that also appear on the catalog template pages
 *
 * Skips logos, color palettes, tail-only charts, and the Photoshop tutorial.
 * Saves into images/ as {Sheet-Stem}__livery-{airline}-{detail}.jpg
 *
 *   node scripts/download-norebbo-liveries.mjs
 *   node scripts/download-norebbo-liveries.mjs --dry-run
 */
import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { pipeline } from 'stream/promises';
import { Readable } from 'stream';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'images');
const CATALOG = join(ROOT, 'src', 'content', 'norebboCatalog.json');
const LOG = join(ROOT, 'scripts', 'norebbo-livery-download-log.json');
const DRY = process.argv.includes('--dry-run');
const UA = 'Mozilla/5.0 (compatible; SpotterFieldGuide/1.0; +local aircraft quiz pack)';

const SKIP_POSTS = new Set([
  'how-to-add-realistic-color-and-highlights-to-my-free-side-view-airliner-templates',
]);

/** Most specific type first. Stem must exist in norebboCatalog.json. */
const TYPE_STEMS = [
  [/737[\s_-]*9[\s_-]*max|737-9_max/i, 'Boeing-737-9-MAX'],
  [/737[\s_-]*8[\s_-]*max|737-8_max|737[\s_-]*max[\s_-]*8/i, 'Boeing-737-MAX-8'],
  [/737[\s_-]*900[\s_-]*er/i, 'Boeing-737-900ER-with-split-scimitar-winglets'],
  [/737[\s_-]*900/i, 'Boeing-737-900'],
  [/737[\s_-]*800/i, 'Boeing-737-800'],
  [/737[\s_-]*700/i, 'Boeing-737-700'],
  [/737[\s_-]*200/i, 'Boeing-737-200'],
  [/747[\s_-]*sp/i, 'Boeing-747SP'],
  [/747[\s_-]*8[\s_-]*f/i, 'Boeing-747-8F'],
  [/747[\s_-]*8/i, 'Boeing-747-8i'],
  [/747[\s_-]*400/i, 'Boeing-747-400-with-General-Electric-engines'],
  [/747[\s_-]*200/i, 'Boeing-747-200'],
  [/747[\s_-]*100|747-123/i, 'Boeing-747-100'],
  [/777[\s_-]*300/i, 'Boeing-777-300'],
  [/777[\s_-]*f\b|777f/i, 'Boeing-777F'],
  [/777[\s_-]*200/i, 'Boeing-777-200'],
  [/787[\s_-]*10/i, 'Boeing-787-10'],
  [/787[\s_-]*9/i, 'Boeing-787-9'],
  [/787/i, 'Boeing-787-8'],
  [/767[\s_-]*300/i, 'Boeing-767-300-including-freighter-versions'],
  [/767/i, 'Boeing-767-200'],
  [/757[\s_-]*300/i, 'Boeing-757-300'],
  [/757/i, 'Boeing-757-200-plus-freighter-cargo-variants'],
  [/727/i, 'Boeing-727-200'],
  [/717/i, 'Boeing-717-200'],
  [/707/i, 'Boeing-707-320C'],
  [/a350[\s_-]*1000/i, 'Airbus-A350-1000'],
  [/a350/i, 'Airbus-A350-900'],
  [/a380/i, 'Airbus-A380-800'],
  [/a340/i, 'Airbus-A340-300-and-A340-300X'],
  [/a330[\s_-]*900/i, 'Airbus-A330-900-NEO'],
  [/a330[\s_-]*300/i, 'Airbus-A330-300-with-all-three-engine-options'],
  [/a330/i, 'Airbus-A330-200-with-GE-engines'],
  [/a321[\s_-]*neo|a321neo|a321[\s_-]*nx|a321nx|a321[\s_-]*lr|a321lr/i, 'Airbus-A321-NEO'],
  [/a321/i, 'Airbus-A321'],
  [/a320/i, 'Airbus-A320'],
  [/a319/i, 'Airbus-A319'],
  [/a300/i, 'Airbus-A300-600-and-A300-600F'],
  [/a220/i, 'Bombardier-CS300-Airbus-A220-300'],
  [/dc[\s_-]*8[\s_-]*7/i, 'Douglas-DC-8-73-and-DC-8-73CF'],
  [/dc[\s_-]*8[\s_-]*6/i, 'Douglas-DC-8-61'],
  [/dc[\s_-]*8/i, 'Douglas-DC-8-53'],
  [/dc[\s_-]*9[\s_-]*5/i, 'McDonnell-Douglas-DC-9-50'],
  [/dc[\s_-]*9/i, 'McDonnell-Douglas-DC-9-30'],
  [/dc[\s_-]*10/i, 'McDonnell-Douglas-DC-10-30'],
  [/dc[\s_-]*4/i, 'Douglas-DC-4'],
  [/md[\s_-]*11/i, 'McDonnell-Douglas-MD-11-and-MD-11F'],
  [/l[\s_-]*1011|l1011/i, 'Lockheed-L-1011-1'],
  [/emb[\s_-]*120/i, 'Embraer-120-Brasilia-EMB-120'],
  [/erj[\s_-]*190|\be190\b/i, 'Embraer-190'],
  [/erj[\s_-]*175|\be175\b/i, 'Embraer-ERJ-175'],
  [/e195/i, 'Embraer-E195'],
  [/crj[\s_-]*200/i, 'Bombardier-Canadair-Regional-Jet-200'],
  [/md[\s_-]*8[0-3]|md-80/i, 'McDonnell-Douglas-MD-82-MD-83-MD-88'],
];

/** Livery plates whose filename does not name the aircraft. */
const FILE_STEMS = {
  'united_livery_new_vs_old.jpg': 'Boeing-737-800',
  'klm-old-and-new-livery-comparison.jpg': 'Boeing-737-800',
  'lufthansa-livery-mistake.jpg': 'Airbus-A350-900',
  'new-lufthansa-livery-vs-old-livery.jpg': 'Airbus-A350-900',
  'jetblue-streamers-tail-design-white-background.jpg': 'Airbus-A321-NEO',
  'jetblue-a321lr-streamers-tail-design.jpg': 'Airbus-A321-NEO',
  'jetblue-a321lr-streamers-tail-livery.jpg': 'Airbus-A321-NEO',
  'Alaska_Airlines_hybrid_vs_old_livery_comparison.jpg': 'Boeing-737-900ER-with-split-scimitar-winglets',
  'new-alaska-airlines-livery-vs-old-livery.jpg': 'Boeing-737-800',
  'united-airlines-saul-bass-livery-cheat-line.jpg': 'Boeing-787-8',
};

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function slug(s) {
  return String(s)
    .toLowerCase()
    .replace(/&amp;/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

async function fetchText(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return res.text();
}

async function downloadTo(url, dest) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest));
}

function stripSize(url) {
  return url
    .replace(/-\d+x\d+(?=\.(?:jpe?g|png|webp)$)/i, '')
    .replace(/_sm(?=\.(?:jpe?g|png|webp)$)/i, '');
}

function articleImages(html) {
  const cut = html.search(/entry-related|Similar Posts/);
  const body = cut >= 0 ? html.slice(0, cut) : html;
  const start = body.search(/class="entry-content single-content"/);
  const chunk = start >= 0 ? body.slice(start) : body;
  const out = [];
  const seen = new Set();
  for (const tag of chunk.match(/<img\b[^>]*>/gi) || []) {
    const src = tag.match(/(?:src|data-src|data-lazy-src)="([^"]+)"/i)?.[1];
    const srcset = tag.match(/srcset="([^"]+)"/i)?.[1];
    const alt = (tag.match(/alt="([^"]*)"/i)?.[1] || '')
      .replace(/&quot;/g, '"')
      .replace(/&#8217;/g, "'")
      .replace(/&amp;/g, '&');
    const urls = [];
    if (src) urls.push(src.split('?')[0]);
    if (srcset) {
      for (const part of srcset.split(',')) {
        const u = part.trim().split(/\s+/)[0];
        if (u) urls.push(u.split('?')[0]);
      }
    }
    const fulls = urls
      .filter((u) => u.includes('wp-content/uploads'))
      .map(stripSize);
    if (!fulls.length) continue;
    fulls.sort((a, b) => Number(/-\d+x\d+\./.test(a)) - Number(/-\d+x\d+\./.test(b)) || b.length - a.length);
    const url = fulls[0];
    if (seen.has(url)) continue;
    seen.add(url);
    out.push({ url, alt, file: url.split('/').pop() });
  }
  return out;
}

function isAircraftLivery(alt, file) {
  const h = `${alt} ${file}`.toLowerCase();
  if (/adding_color_to_norebbo|colou?r-palette|livery-colors|[-_]logo|typeface|window-frames|close[_-]?up|tails\.jpg|tail-designs|vertical-stabilizer|aircraft-names|brand-elements|eskimo/.test(h)) {
    return false;
  }
  return Boolean(stemFor(alt, file));
}

function stemFor(alt, file) {
  if (FILE_STEMS[file]) return FILE_STEMS[file];
  const h = `${alt} ${file}`;
  for (const [re, stem] of TYPE_STEMS) {
    if (re.test(h)) return stem;
  }
  return null;
}

function airlineFrom(postUrl, file) {
  const slugName = postUrl.split('/').filter(Boolean).pop() || 'livery';
  return slug(slugName.replace(/-livery$/, '').replace(/^new-/, '').replace(/-new$/, ''));
}

async function liveryPosts() {
  const posts = [];
  for (const page of ['', 'page/2/', 'page/3/', 'page/4/']) {
    const html = await fetchText(`https://www.norebbo.com/category/airline-liveries/${page}`);
    for (const m of html.matchAll(/<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>(.*?)<\/a>/gis)) {
      posts.push({
        url: m[1],
        title: m[2].replace(/<[^>]+>/g, '').replace(/&#8217;/g, "'").trim(),
      });
    }
    await sleep(120);
  }
  return posts;
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const catalog = JSON.parse(readFileSync(CATALOG, 'utf8'));
  const stems = new Set(catalog.entries.map((e) => e.imageStem));
  for (const [, stem] of TYPE_STEMS) {
    if (!stems.has(stem)) throw new Error(`Unknown stem ${stem}`);
  }
  for (const stem of Object.values(FILE_STEMS)) {
    if (!stems.has(stem)) throw new Error(`Unknown stem ${stem}`);
  }

  const jobs = [];
  const seenUrls = new Set();
  const posts = await liveryPosts();
  for (const post of posts) {
    const key = post.url.split('/').filter(Boolean).pop();
    if (SKIP_POSTS.has(key)) continue;
    const html = await fetchText(post.url);
    const airline = airlineFrom(post.url);
    for (const im of articleImages(html)) {
      if (!isAircraftLivery(im.alt, im.file)) continue;
      const stem = stemFor(im.alt, im.file);
      if (!stem || seenUrls.has(im.url)) continue;
      seenUrls.add(im.url);
      const detail = slug(im.file.replace(/\.(jpe?g|png|webp)$/i, ''));
      jobs.push({
        stem,
        airline,
        detail,
        url: im.url,
        alt: im.alt,
        page: post.url,
        source: 'livery-post',
      });
    }
    await sleep(120);
  }

  for (const entry of catalog.entries) {
    if (!entry.norebboUrl) continue;
    const html = await fetchText(entry.norebboUrl);
    for (const im of articleImages(html)) {
      const h = `${im.alt} ${im.file}`.toLowerCase();
      if (!/\blivery\b/.test(h) || /\bno livery\b/.test(h)) continue;
      if (/white|blank|line.?drawing|blueprint/.test(h)) continue;
      if (!isAircraftLivery(im.alt, im.file) || seenUrls.has(im.url)) continue;
      seenUrls.add(im.url);
      jobs.push({
        stem: entry.imageStem,
        airline: 'concept',
        detail: slug(im.file.replace(/\.(jpe?g|png|webp)$/i, '')),
        url: im.url,
        alt: im.alt,
        page: entry.norebboUrl,
        source: 'template-page',
      });
    }
    await sleep(80);
  }

  const used = new Set();
  const saved = [];
  for (const job of jobs) {
    const ext = (job.url.match(/\.(jpe?g|png|webp)$/i)?.[0] || '.jpg').toLowerCase().replace('.jpeg', '.jpg');
    let destName = `${job.stem}__livery-${job.airline}-${job.detail}${ext}`;
    let n = 2;
    while (used.has(destName)) {
      destName = `${job.stem}__livery-${job.airline}-${job.detail}-${n}${ext}`;
      n += 1;
    }
    used.add(destName);
    const dest = join(OUT, destName);
    if (DRY) {
      saved.push({ destName, ...job, dry: true });
      continue;
    }
    if (existsSync(dest)) {
      saved.push({ destName, ...job, skipped: true });
      continue;
    }
    try {
      await downloadTo(job.url, dest);
      const { size } = await import('fs').then((fs) => fs.statSync(dest));
      if (size < 4000) throw new Error(`too small ${size}`);
      saved.push({ destName, ...job, bytes: size });
      process.stdout.write(`  ${destName}\n`);
    } catch (e) {
      saved.push({ destName, ...job, error: String(e.message || e) });
      console.error('  FAIL', destName, e.message || e);
    }
    await sleep(80);
  }

  const byStem = {};
  for (const s of saved) byStem[s.stem] = (byStem[s.stem] || 0) + 1;
  const summary = {
    at: new Date().toISOString(),
    posts: posts.length,
    planned: saved.length,
    downloaded: saved.filter((s) => s.bytes).length,
    skipped: saved.filter((s) => s.skipped).length,
    failed: saved.filter((s) => s.error).length,
    byStem,
    files: saved,
  };
  if (!DRY) writeFileSync(LOG, JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify({ posts: summary.posts, planned: summary.planned, downloaded: summary.downloaded, skipped: summary.skipped, failed: summary.failed, stems: Object.keys(byStem).length }, null, 2));
  if (DRY) {
    for (const s of saved) console.log(`${s.destName}  <=  ${s.url}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
