// The fonts: fonts.css holds Google's rules, so its list is asked for only when an address in there stops working.
// The other suites run without any font, as on a phone that lost its connection.
import { mv } from './fixtures.mjs';

const LIST = 'https://fonts.googleapis.com/**', FILES = 'https://fonts.gstatic.com/**';
const NEW = 'https://fonts.gstatic.com/made-up/new-address.woff2';
// A made-up font in which every letter is a box
const box = { contentType: 'font/woff2', headers: { 'access-control-allow-origin': '*' }, body: Buffer.from(
  'd09GMgABAAAAAAEQAAoAAAAAAxQAAADGAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAABmAAgXAKOEABNgIkAwYLBgAEIAUyByAbYQIAjsM4FvyRJm6UePj+3jz3vpdauDSxdMDQWkotwIvwxyOQ8YxveBtnCRDW0+MWWCBx1ALgCAOhFgccXC96OuiN7nZCKkTsE5VsRVuPyhyA9RTzvsscVP8AOGcTBdMektUvahX47nYxDwr117sUElQk+jEIqCBErUM9I4rDpt3gGASCgwlHdsZW/vtL+YPP5cueQ6KTDYoEQZnrQrYcOoyOAADE945AqgKk6dKMIuqA0Mv99DSq15Ybr7YdOfHk0p57BQAAAAA=', 'base64') };

export default [
  ['the app draws while Google never answers for its list of fonts', async ({ open, expect }) => {
    const page = await open({ movies: [mv()] });
    await page.route(LIST, () => {});
    await page.reload({ waitUntil: 'commit' });
    // The fake clock empties performance.getEntries, but an observer still hears of the first picture
    await page.waitForFunction(() => new Promise(ok => new PerformanceObserver(paints => {
      if(paints.getEntriesByName('first-contentful-paint').length) ok(true);
    }).observe({ type: 'paint', buffered: true })));
    await expect(page.locator('#statMovies')).toHaveText('1');
  }],

  ['a font address that stopped working makes the app ask Google for the list', async ({ open, expect }) => {
    const page = await open({ movies: [mv()] });
    const lists = page.locator('link[href*="fonts.googleapis.com"]'), files = [];
    await page.route(LIST, route => route.fulfill({ contentType: 'text/css', body: `@font-face{font-family:'Archivo Black'; src:url(${NEW})}` }));
    await page.route(FILES, route => {
      const url = route.request().url();
      files.push(url);
      return route.fulfill(url.includes('/archivoblack/') ? { status: 404 } : box);
    });
    await page.reload();
    await page.evaluate(() => document.fonts.ready);
    expect(files.length).toBeGreaterThan(0);
    await expect(lists).toHaveCount(0); // most fonts are not in use yet, which is no reason to ask
    await page.click('#wrappedBtn');
    await expect.poll(() => files).toContain(NEW);
    await expect(lists).toHaveCount(1);
  }]
];
