// The wall of posters on the Stubs tab, and a poster that opens into its ticket
import { mv, period, saved } from './fixtures.mjs';

const reels = (n, fields = {}) => Array.from({ length: n }, (_, i) => mv({ title: `Reel ${i + 1}`, posterPath: `/r${i + 1}.png`, runtime: 100, theater: 'Marmot Plaza 4', ...fields,
  date: new Date(Date.UTC(2031, 7, 18 - i * 6)).toISOString().slice(0, 10) })); // Reel 1 is the newest
const openWall = async (page) => { await page.tap('[data-tab-btn="stubs"]'); await page.tap('.tab-head .wall-btn'); };
const spots = (page) => page.locator('.wall-spot button');
const look = (page) => page.locator('.look');
const title = (page) => page.locator('.look-ticket:not([inert]) .stub-title');
// Nothing moves any more: the opened poster is where it was going
const still = (page) => page.evaluate(async () => {
  const where = () => [...document.querySelectorAll('.look-poster')].map(el => el.style.transform).join() + document.querySelector('.look').hidden;
  for(let was = '', same = 0; same < 4; ){ await new Promise(requestAnimationFrame); const now = where(); same = now === was ? same + 1 : 0; was = now; }
});
const drag = async (page, dx, dy, steps = 8) => {
  await page.mouse.move(195, 250);
  await page.mouse.down();
  await page.mouse.move(195 + dx, 250 + dy, { steps });
  await page.waitForTimeout(120); // it stops before it lets go
  await page.mouse.up();
  await still(page);
};

export default [
  ['the stubs fold into a wall, and the choice is remembered', async ({ open, expect }) => {
    const page = await open({ phone: true, motion: true, movies: [...reels(4), mv({ title: 'Last Year', date: '2030-12-30' }), mv({ title: 'Some Day', date: '' })] });
    await page.tap('[data-tab-btn="stubs"]');
    const button = page.locator('.tab-head .wall-btn');
    await expect(button).toHaveAttribute('aria-label', 'Show all posters');
    await button.tap();
    await expect(page.locator('.stub').first()).toBeHidden();
    await expect(spots(page)).toHaveCount(6);
    expect(await page.locator('.wall-month').allTextContents()).toEqual(['Aug', '', '', 'Jul', 'Dec 2030', 'No date']);
    expect(await spots(page).evaluateAll(els => els.map(el => el.getAttribute('aria-label')))).toEqual(
      ['Reel 1, Aug 18, 2031', 'Reel 2, Aug 12, 2031', 'Reel 3, Aug 6, 2031', 'Reel 4, Jul 31, 2031', 'Last Year, Dec 30, 2030', 'Some Day']);
    await page.reload();
    await expect(spots(page).first()).toBeVisible();
    await expect(button).toHaveAttribute('aria-label', 'Show ticket stubs');
    for(let i = 0; i < 4; i++) await button.tap(); // turned around in the middle
    await button.tap();
    await expect(page.locator('.stub')).toHaveCount(6);
    await expect(page.locator('.stub').first()).toBeVisible();
    await expect(spots(page).first()).toBeHidden();
    await expect(page.locator('.print')).toHaveCount(0);
    await expect(page.locator('.stub-sheet')).toHaveCount(0);
    await page.reload();
    await expect(page.locator('.stub').first()).toBeVisible();
  }],

  ['on a computer the button is on the panel, and without movies there is none', async ({ open, expect }) => {
    const page = await open({ movies: reels(3) });
    await expect(page.locator('.tab-head .wall-btn')).toBeHidden();
    await page.click('#stubsPanel .wall-btn');
    await spots(page).nth(1).click();
    await expect(title(page)).toHaveText('Reel 2');
    const reached = []; // Tab goes round the open movie, not the page behind it
    for(let i = 0; i < 6; i++) reached.push(await page.evaluate(() => document.activeElement.getAttribute('aria-label') || document.activeElement.textContent)), await page.keyboard.press('Tab');
    expect(reached).toEqual(['Put it back', 'Previous movie', 'Next movie', 'Edit Reel 2', 'Remove Reel 2', 'Put it back']);
    await page.keyboard.press('ArrowRight');
    await expect(title(page)).toHaveText('Reel 3');
    await page.keyboard.press('ArrowRight'); // the last one
    await expect(title(page)).toHaveText('Reel 3');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(title(page)).toHaveText('Reel 1');
    await page.keyboard.press('Escape');
    await expect(look(page)).toBeHidden();
    await expect(spots(page).first()).toBeFocused();
    const empty = await open({ phone: true });
    await empty.tap('[data-tab-btn="stubs"]');
    await expect(empty.locator('#stubList .empty-state')).toBeVisible();
    for(const button of await empty.locator('.wall-btn').all()) await expect(button).toBeHidden();
  }],

  ['a movie without a picture is a ticket with its title', async ({ open, expect }) => {
    const page = await open({ phone: true, movies: [mv({ title: 'No Poster Here' }), mv({ title: 'Gone Astray', posterPath: '/gone.png', date: '2031-07-08' }), mv({ title: 'Here It Is', posterPath: '/here.png', date: '2031-07-07' })] });
    await page.route('**/gone.png', route => route.abort());
    await openWall(page);
    const papers = page.locator('.wall-spot .paper');
    await expect(page.locator('.wall-spot img')).toHaveCount(1);
    await expect(page.locator('.wall-spot img')).toHaveCSS('opacity', '1');
    await expect(papers.nth(0)).toHaveText('No Poster Here');
    await expect(papers.nth(1)).toHaveText('Gone Astray');
    const sizes = await papers.locator('span').evaluateAll(els => els.map(el => [parseFloat(getComputedStyle(el).fontSize), el.scrollWidth - el.clientWidth]));
    for(const [size, over] of sizes){ expect(size).toBeGreaterThanOrEqual(12); expect(over).toBeLessThanOrEqual(0); }
    await spots(page).nth(1).tap();
    await expect(page.locator('.look-poster .paper').first()).toBeVisible();
    await expect(title(page)).toHaveText('Gone Astray');
  }],

  ['posters load as they come into view', async ({ open, expect }) => {
    const page = await open({ phone: true, movies: reels(300) });
    const asked = new Set();
    page.on('request', r => { if(r.url().includes('image.tmdb.org')) asked.add(r.url()); });
    await openWall(page);
    await expect(spots(page)).toHaveCount(300);
    await expect(page.locator('.wall-spot img').nth(20)).toHaveCSS('opacity', '1');
    await page.waitForTimeout(300);
    expect(asked.size).toBeLessThan(200);
    const last = page.locator('.wall-spot img').last();
    await last.scrollIntoViewIfNeeded();
    await expect(last).toHaveCSS('opacity', '1');
  }],

  ['a poster opens into its ticket and goes back to its place', async ({ open, expect }) => {
    const page = await open({ phone: true, motion: true, movies: reels(12) });
    await openWall(page);
    await page.waitForTimeout(700);
    const place = spots(page).nth(6);
    const ways = {
      cross: () => page.tap('.look-close'),
      beside: () => page.touchscreen.tap(30, 745),
      back: () => page.goBack(),
      pull: () => drag(page, 10, 170)
    };
    for(const [way, close] of Object.entries(ways)){
      await place.tap();
      await expect(title(page)).toHaveText('Reel 7');
      await still(page);
      await expect(look(page)).toHaveAttribute('aria-label', 'Reel 7');
      await expect(place).toHaveCSS('visibility', 'hidden'); // it is up here now
      await close();
      await expect(look(page), way).toBeHidden();
      await expect(place).toHaveCSS('visibility', 'visible');
      expect(await page.evaluate(() => document.querySelectorAll('.look-poster').length)).toBe(0);
      await expect.poll(() => page.evaluate(() => Boolean(history.state && history.state.poster))).toBe(false);
    }
  }],

  ['a swipe goes one movie on, and one that stops early changes nothing', async ({ open, expect }) => {
    const page = await open({ phone: true, motion: true, movies: reels(5) });
    await openWall(page);
    await spots(page).nth(1).tap();
    await still(page);
    await drag(page, -40, 0);
    await expect(title(page)).toHaveText('Reel 2');
    await drag(page, 0, 60); // not far enough to put it back
    await expect(look(page)).toBeVisible();
    await expect(title(page)).toHaveText('Reel 2');
    await drag(page, -170, 10);
    await expect(title(page)).toHaveText('Reel 3');
    await drag(page, 170, 10);
    await drag(page, 170, 10);
    await drag(page, 170, 10); // past the first
    await expect(title(page)).toHaveText('Reel 1');
    const cdp = await page.context().newCDPSession(page), touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y]) => ({ x, y })) });
    for(const [x0, type] of [[300, 'touchCancel'], [10, 'touchEnd']]){ // a call comes in, and the phone's own swipe from its edge
      await touch('touchStart', [x0, 250]);
      for(let i = 1; i <= 8; i++) await touch('touchMove', [x0 === 10 ? 10 + i * 30 : 300 - i * 25, 250]);
      await touch(type);
      await still(page);
      await expect(title(page)).toHaveText('Reel 1');
    }
    await touch('touchStart', [300, 250]); // and with a real finger it stays under it, then goes on
    const at = () => page.evaluate(() => Math.max(...[...document.querySelectorAll('.look-poster')].map(el => el.getBoundingClientRect()).filter(r => r.left < 195 && r.right > 60).map(r => r.left)));
    await touch('touchMove', [290, 250]);
    await page.waitForTimeout(60);
    const from = await at();
    for(let i = 1; i <= 6; i++) await touch('touchMove', [290 - i * 10, 250]);
    await page.waitForTimeout(60);
    expect(from - await at()).toBeGreaterThan(40);
    for(let i = 1; i <= 10; i++) await touch('touchMove', [230 - i * 10, 250]);
    await touch('touchEnd');
    await still(page);
    await expect(title(page)).toHaveText('Reel 2');
    expect(await saved(page)).toHaveLength(5);
  }],

  ['it goes back to the movie it ended on, also far down the wall', async ({ open, expect }) => {
    const page = await open({ phone: true, motion: true, movies: reels(150) });
    await openWall(page);
    await page.waitForTimeout(700);
    const at = (i) => spots(page).nth(i);
    await at(99).scrollIntoViewIfNeeded();
    await at(99).tap();
    await still(page);
    for(let i = 0; i < 20; i++) await page.keyboard.press('ArrowRight');
    await expect(title(page)).toHaveText('Reel 120');
    await still(page);
    expect(await page.locator('.look-poster').count()).toBeLessThan(6); // only the nearest few are in the page
    await page.tap('.look-close');
    await expect(look(page)).toBeHidden();
    await page.waitForTimeout(200);
    const box = await at(119).boundingBox();
    expect(box.y).toBeGreaterThan(0);
    expect(box.y + box.height).toBeLessThan(700);
  }],

  ['removed from its ticket, with Undo', async ({ open, expect }) => {
    const movies = reels(4), page = await open({ phone: true, motion: true, movies, sub: [period('2031-06-02')] });
    const total = await page.locator('#statTicketValue').textContent();
    await openWall(page);
    await page.waitForTimeout(700);
    await spots(page).nth(1).tap();
    await still(page);
    await page.locator('.look-ticket:not([inert]) .stub-del').dblclick(); // the second tap is not for the next one
    await expect(title(page)).toHaveText('Reel 3');
    expect((await saved(page)).map(m => m.title)).toEqual(['Reel 1', 'Reel 3', 'Reel 4']);
    await expect(spots(page)).toHaveCount(3);
    await page.tap('.undo-toast button');
    await expect(title(page)).toHaveText('Reel 2');
    expect(await saved(page)).toEqual(movies);
    await still(page);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await still(page);
    await page.locator('.look-ticket:not([inert]) .stub-del').tap(); // the last one: the one before it comes back in
    await expect(title(page)).toHaveText('Reel 3');
    await still(page);
    await page.tap('.look-close');
    await expect(look(page)).toBeHidden();
    await page.tap('.undo-toast button'); // also once it is closed
    await expect(spots(page)).toHaveCount(4);
    expect(await saved(page)).toEqual(movies);
    await page.tap('[data-tab-btn="home"]');
    await expect(page.locator('#statTicketValue')).toHaveText(total);

    const one = await open({ phone: true, movies: reels(1) });
    await openWall(one);
    await spots(one).first().tap();
    await one.locator('.look-ticket .stub-del').tap();
    await expect(look(one)).toBeHidden();
    await expect(one.locator('#stubList .empty-state')).toBeVisible();
    await one.tap('.undo-toast button');
    await expect(spots(one).first()).toBeVisible();
  }],

  ['edited from its ticket', async ({ open, expect }) => {
    const page = await open({ phone: true, motion: true, movies: reels(8) });
    await openWall(page);
    await spots(page).nth(2).tap();
    await still(page);
    await page.locator('.look-ticket:not([inert]) .stub-edit').tap();
    await expect(page.locator('#editBannerText')).toHaveText('Editing "Reel 3"');
    await expect(page.locator('#movieTitle')).toHaveValue('Reel 3');
    await expect(look(page)).toHaveCount(1); // and nothing of it is left over the form
    await expect(look(page)).toBeHidden();
    await page.fill('#movieTitle', 'Reel Three');
    await page.tap('#addMovieBtn');
    await page.tap('[data-tab-btn="stubs"]');
    await expect(spots(page).nth(2)).toHaveAttribute('aria-label', /^Reel Three, /);
    expect((await saved(page)).map(m => m.title)).toContain('Reel Three');
  }],

  ['a poster on a stub opens too, and the first time a few words tell how it moves', async ({ open, expect }) => {
    const page = await open({ phone: true, motion: true, movies: reels(5) }), hint = page.locator('.look-hint.on');
    await page.tap('[data-tab-btn="stubs"]');
    await page.waitForTimeout(500);
    await page.locator('.stub-poster').nth(1).tap();
    await expect(hint).toHaveText('Swipe for more, pull down to put it back');
    await still(page);
    await drag(page, -170, 0);
    await expect(hint).toHaveCount(0);
    await page.tap('.look-close');
    await expect(look(page)).toBeHidden();
    await expect(page.locator('.stub').first()).toBeVisible();
    await page.locator('.stub-poster').nth(0).tap();
    await expect(title(page)).toHaveText('Reel 1');
    expect(await hint.count()).toBe(0);
    await page.setViewportSize({ width: 780, height: 390 }); // turned sideways: the ticket is beside the poster
    await still(page);
    const [poster, ticket] = await Promise.all(['.look-poster', '.look-ticket'].map(s => page.locator(`${s}:visible`).first().boundingBox()));
    expect(ticket.x).toBeGreaterThan(poster.x + poster.width);
    expect(poster.y + poster.height).toBeLessThan(390);
  }]
];
