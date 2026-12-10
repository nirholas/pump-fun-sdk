#!/usr/bin/env node
/**
 * Fail the site build when the assembled bundle would ship without the files
 * and tags that search engines and AI crawlers read.
 *
 * It checks dist-site/ (or the directory passed as the first argument):
 *
 *   - every indexable page (index.html and live/*.html) has a unique title and
 *     meta description, an absolute canonical, Open Graph and Twitter card tags
 *     whose image is an absolute URL that exists in the bundle, and JSON-LD
 *     that parses;
 *   - the landing page's counted statistics match data/manifest.json in the markup
 *     (not only after app.js runs);
 *   - 404.html exists and is noindex, because Workers static assets answer a
 *     missing path with it (an SPA fallback would answer 200 text/html for
 *     /llms.txt, /sitemap.xml and every other missing file);
 *   - robots.txt names the sitemap and does not disallow a search or AI crawler;
 *   - sitemap.xml lists only URLs the bundle serves;
 *   - llms.txt and llms-full.txt follow llmstxt.org (H1, then a blockquote);
 *   - .well-known/security.txt has a Contact URL and an Expires date that is in
 *     the future and under one year away (RFC 9116).
 *
 * Run: node scripts/build-site.mjs && node scripts/check-site-seo.mjs
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(process.argv[2] || join(root, 'dist-site'));
const ORIGIN = 'https://sdk.pumpk.it';

const problems = [];
const fail = (where, message) => problems.push(`${where}: ${message}`);

if (!existsSync(dist)) {
  console.error(`check-site-seo: ${dist} does not exist. Run node scripts/build-site.mjs first.`);
  process.exit(1);
}

const read = (rel) => readFileSync(join(dist, rel), 'utf8');

/** URL on the site -> the file the Workers asset server resolves it to. */
function fileForUrl(url) {
  if (!url.startsWith(ORIGIN)) return null;
  const path = url.slice(ORIGIN.length).split(/[?#]/)[0] || '/';
  const candidates = path.endsWith('/')
    ? [join(path, 'index.html')]
    : [path, `${path}.html`, join(path, 'index.html')];
  return candidates.find((c) => existsSync(join(dist, c)) && !c.endsWith('/')) || null;
}

function metaContent(html, attr, key) {
  const re = new RegExp(`<meta\\s+[^>]*${attr}=["']${key}["'][^>]*>`, 'i');
  const tag = html.match(re);
  if (!tag) return null;
  const content = tag[0].match(/content=["']([^"']*)["']/i);
  return content ? content[1] : null;
}

const PAGES = ['index.html', ...readdirSync(join(dist, 'live')).filter((f) => f.endsWith('.html')).map((f) => `live/${f}`)];
const seenTitles = new Map();
const seenDescriptions = new Map();

for (const page of PAGES) {
  const html = read(page);
  const where = page;

  const title = (html.match(/<title>([^<]*)<\/title>/i) || [])[1];
  if (!title) fail(where, 'missing <title>');
  else if (seenTitles.has(title)) fail(where, `title duplicates ${seenTitles.get(title)}: "${title}"`);
  else seenTitles.set(title, page);

  const description = metaContent(html, 'name', 'description');
  if (!description) fail(where, 'missing meta description');
  else if (seenDescriptions.has(description)) fail(where, `description duplicates ${seenDescriptions.get(description)}`);
  else seenDescriptions.set(description, page);

  const canonical = (html.match(/<link\s+rel=["']canonical["']\s+href=["']([^"']+)["']/i) || [])[1];
  if (!canonical) fail(where, 'missing canonical link');
  else if (!canonical.startsWith(`${ORIGIN}/`)) fail(where, `canonical is not an absolute ${ORIGIN} URL: ${canonical}`);
  else if (!fileForUrl(canonical)) fail(where, `canonical does not resolve to a file in the bundle: ${canonical}`);

  for (const key of ['og:type', 'og:site_name', 'og:title', 'og:description', 'og:url', 'og:image', 'og:image:alt']) {
    if (!metaContent(html, 'property', key)) fail(where, `missing ${key}`);
  }
  for (const key of ['twitter:card', 'twitter:title', 'twitter:description', 'twitter:image']) {
    if (!metaContent(html, 'name', key)) fail(where, `missing ${key}`);
  }
  if (metaContent(html, 'name', 'twitter:card') !== 'summary_large_image') {
    fail(where, 'twitter:card must be summary_large_image');
  }
  for (const key of [['property', 'og:image'], ['name', 'twitter:image']]) {
    const url = metaContent(html, key[0], key[1]);
    if (url && !url.startsWith(`${ORIGIN}/`)) fail(where, `${key[1]} is not an absolute ${ORIGIN} URL: ${url}`);
    else if (url && !fileForUrl(url)) fail(where, `${key[1]} does not exist in the bundle: ${url}`);
  }

  const blocks = [...html.matchAll(/<script\s+type=["']application\/ld\+json["']\s*>([\s\S]*?)<\/script>/gi)];
  if (blocks.length === 0) fail(where, 'missing JSON-LD');
  for (const [, body] of blocks) {
    try {
      const data = JSON.parse(body);
      if (!data['@context']) fail(where, 'JSON-LD has no @context');
      if (/aggregateRating|"review"/.test(body)) fail(where, 'JSON-LD must not carry ratings or reviews');
    } catch (error) {
      fail(where, `JSON-LD does not parse: ${error.message}`);
    }
  }
}

// Crawlers read the counts in the markup, not the ones app.js writes later.
const manifestPath = join(dist, 'data', 'manifest.json');
if (existsSync(manifestPath)) {
  const { stats } = JSON.parse(readFileSync(manifestPath, 'utf8'));
  for (const [, key, value] of read('index.html').matchAll(/data-stat="(\w+)">(\d+)</g)) {
    if (typeof stats[key] === 'number' && Number(value) !== stats[key]) {
      fail('index.html', `data-stat="${key}" says ${value} in the markup, the manifest has ${stats[key]}`);
    }
  }
}

if (!existsSync(join(dist, '404.html'))) {
  fail('404.html', 'missing: a missing path would fall through to an HTML page with status 200');
} else if (!/<meta\s+name=["']robots["']\s+content=["'][^"']*noindex/i.test(read('404.html'))) {
  fail('404.html', 'must carry <meta name="robots" content="noindex">');
}

const CRAWLERS = [
  'GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User',
  'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'Applebot-Extended', 'CCBot',
  'Googlebot', 'Bingbot',
];

if (!existsSync(join(dist, 'robots.txt'))) {
  fail('robots.txt', 'missing');
} else {
  const robots = read('robots.txt');
  if (!new RegExp(`^Sitemap:\\s*${ORIGIN}/sitemap\\.xml\\s*$`, 'mi').test(robots)) {
    fail('robots.txt', `must name ${ORIGIN}/sitemap.xml`);
  }
  const groups = robots.split(/\n\s*\n/);
  for (const bot of CRAWLERS) {
    const own = groups.filter((g) => new RegExp(`^User-agent:\\s*${bot}\\s*$`, 'mi').test(g));
    if (own.length === 0) fail('robots.txt', `does not name ${bot}`);
    for (const group of own) {
      if (/^Disallow:\s*\/\s*$/mi.test(group)) fail('robots.txt', `disallows ${bot}`);
    }
  }
}

if (!existsSync(join(dist, 'sitemap.xml'))) {
  fail('sitemap.xml', 'missing');
} else {
  const locs = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  if (locs.length === 0) fail('sitemap.xml', 'lists no URLs');
  for (const loc of locs) {
    if (!fileForUrl(loc)) fail('sitemap.xml', `lists a URL the bundle does not serve: ${loc}`);
  }
  for (const page of PAGES) {
    const url = page === 'index.html'
      ? `${ORIGIN}/`
      : page === 'live/index.html'
        ? `${ORIGIN}/live/`
        : `${ORIGIN}/${page.replace(/\.html$/, '')}`;
    if (!locs.includes(url)) fail('sitemap.xml', `does not list ${url}`);
  }
}

for (const file of ['llms.txt', 'llms-full.txt']) {
  if (!existsSync(join(dist, file))) {
    fail(file, 'missing: the asset server would answer with the 404 page instead of the file');
    continue;
  }
  const text = read(file);
  if (/^\s*<!doctype html|^\s*<html/i.test(text)) fail(file, 'is HTML, not llmstxt.org markdown');
  if (!/^# \S.*\n/.test(text)) fail(file, 'must start with an H1 (# Name)');
  if (!/^> \S.*$/m.test(text)) fail(file, 'must carry a blockquote summary after the H1');
}

const securityPath = join('.well-known', 'security.txt');
if (!existsSync(join(dist, securityPath))) {
  fail(securityPath, 'missing');
} else {
  const text = read(securityPath);
  if (!/^Contact:\s*https:\/\/\S+/mi.test(text)) fail(securityPath, 'needs an https Contact');
  const expires = (text.match(/^Expires:\s*(\S+)/mi) || [])[1];
  const when = expires ? Date.parse(expires) : NaN;
  if (Number.isNaN(when)) fail(securityPath, 'needs a parseable Expires');
  else if (when <= Date.now()) fail(securityPath, `Expires is in the past: ${expires}`);
  else if (when - Date.now() >= 365 * 24 * 60 * 60 * 1000) fail(securityPath, `Expires must be under a year away: ${expires}`);
  if (!new RegExp(`^Canonical:\\s*${ORIGIN}/\\.well-known/security\\.txt\\s*$`, 'mi').test(text)) {
    fail(securityPath, `Canonical must be ${ORIGIN}/.well-known/security.txt`);
  }
}

if (problems.length > 0) {
  console.error(`Site SEO check failed (${problems.length}):`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(`Site SEO check passed: ${PAGES.length} pages, robots.txt, sitemap.xml, llms files, security.txt, 404.html.`);
