// Runs every tests/*.suite.mjs at once: one local server, one Chromium, a fresh browser context per test
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { readFile, readdir, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mockNetwork, seed, NOW } from './fixtures.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(dir);

function playwright(){
  try { return createRequire(path.join(root, 'package.json'))('playwright/test'); }
  catch { return createRequire(path.join(execSync('npm root -g').toString().trim(), 'x'))('playwright/test'); }
}
const { chromium, expect: baseExpect } = playwright();
const expect = baseExpect.configure({ timeout: 3000 });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
// Served under /AMCSavings/ as in production
const server = createServer(async (req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/AMCSavings\//, '') || 'index.html';
  const file = path.join(root, rel);
  try {
    if(!file.startsWith(root + path.sep)) throw new Error('outside');
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
});

async function runTest(browser, base, shots, suite, [name, body], index){
  const contexts = [], pages = [], errors = [];
  // open() gives a page on the app with the given saved data
  async function open({ movies, sub, key, phone, motion, tmdb, now = NOW } = {}){
    const context = await browser.newContext({
      viewport: phone ? { width: 390, height: 780 } : { width: 1200, height: 900 }, hasTouch: !!phone, isMobile: !!phone,
      reducedMotion: motion ? 'no-preference' : 'reduce', timezoneId: 'America/Denver', locale: 'en-US', acceptDownloads: true
    });
    contexts.push(context);
    context.setDefaultTimeout(3000);
    await mockNetwork(context, base, tmdb);
    await seed(context, { movies, sub, key });
    const page = await context.newPage();
    pages.push(page);
    page.on('pageerror', e => errors.push(e.message));
    await page.clock.setFixedTime(new Date(now));
    await page.goto(base);
    return page;
  }
  try {
    await body({ open, expect });
    if(errors.length) throw new Error('The page threw an error');
  } catch(e){
    const shot = path.join(shots, `${suite}-${index}.png`);
    const saved = await pages.at(-1)?.screenshot({ path: shot, timeout: 3000 }).then(() => shot, () => null);
    return { name, message: String(e?.message ?? e).replace(/\x1b\[[0-9;]*m/g, ''), errors, shot: saved };
  } finally {
    await Promise.all(contexts.map(c => c.close().catch(() => {})));
  }
}

async function runSuite(browser, base, shots, file){
  const started = Date.now(), suite = file.replace('.suite.mjs', ''), failures = [];
  let count = 0;
  try {
    const tests = (await import(pathToFileURL(path.join(dir, file)))).default;
    for(const test of tests){
      const failure = await runTest(browser, base, shots, suite, test, ++count);
      if(failure) failures.push(failure);
    }
  } catch(e){ failures.push({ name: 'the suite could not run', message: String(e?.stack ?? e), errors: [] }); }
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`${failures.length ? 'FAIL' : 'ok  '} ${suite.padEnd(10)} ${count ? `${count - failures.length}/${count} tests` : 'did not run'}  ${secs}s`);
  return { suite, failures };
}

let browser;
try {
  const files = (await readdir(dir)).filter(f => f.endsWith('.suite.mjs') && f.includes(process.argv[2] ?? '')).sort();
  if(!files.length) throw new Error(`No suite matches "${process.argv[2]}"`);
  const started = Date.now();
  await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${server.address().port}/AMCSavings/`;
  browser = await chromium.launch();
  const shots = await mkdtemp(path.join(tmpdir(), 'amcsavings-tests-'));
  const results = await Promise.all(files.map(f => runSuite(browser, base, shots, f)));
  const failed = results.flatMap(r => r.failures.map(f => ({ ...f, suite: r.suite })));
  for(const f of failed){
    console.log(`\n--- ${f.suite}: ${f.name}\n${f.message}`);
    if(f.errors.length) console.log(`Page errors:\n  ${f.errors.join('\n  ')}`);
    if(f.shot) console.log(`Screenshot: ${f.shot}`);
  }
  console.log(`\n${failed.length ? `${failed.length} failed` : 'all passed'} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  if(failed.length) process.exitCode = 1;
} catch(e){
  console.error(e?.stack ?? e);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.close();
}
