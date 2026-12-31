// What moves: pressed buttons, tabs, stubs that close the gap, bars, totals that roll, and what is left after it
import { mv, period, saved } from './fixtures.mjs';

const many = (n) => Array.from({ length: n }, (_, i) => mv({ title: `Reel ${i}`, date: `2031-0${1 + i % 8}-${10 + i % 18}`, price: 10 }));
const tab = (page, id) => page.tap(`[data-tab-btn="${id}"]`);
const still = (page) => page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect.getComputedTiming().iterations === Infinity));

export default [
  ['a button gives while it is held', async ({ open, expect }) => {
    const page = await open({ motion: true });
    const button = page.locator('#addMovieBtn');
    await button.scrollIntoViewIfNeeded();
    const box = await button.boundingBox();
    const scale = () => button.evaluate(el => Number(getComputedStyle(el).scale) || 1);
    await page.mouse.move(box.x + 30, box.y + 10);
    await page.mouse.down();
    await expect.poll(scale).toBeLessThan(0.98);
    await page.mouse.move(box.x + 30, box.y - 60);
    await page.mouse.up();
    await expect.poll(scale).toBe(1);
  }],

  ['a tab slides in without widening the page, and keeps its place', async ({ open, expect }) => {
    const page = await open({ phone: true, motion: true, movies: many(40) });
    const widths = await page.evaluate(async () => {
      const seen = new Set();
      for(const id of ['savings', 'stats', 'stubs', 'home', 'stubs']){
        document.querySelector(`[data-tab-btn="${id}"]`).click();
        for(let i = 0; i < 6; i++) await new Promise(requestAnimationFrame).then(() => seen.add(document.documentElement.scrollWidth));
      }
      return [...seen];
    });
    expect(widths).toEqual([390]);
    await expect(page.locator('.stub.later')).toHaveCount(0); // all of them get drawn
    await page.evaluate(() => window.scrollTo(0, 2600));
    await still(page);
    const top = () => page.evaluate(() => [...document.querySelectorAll('.stub')].map(el => [el.dataset.id, Math.round(el.getBoundingClientRect().top)]).find(s => s[1] > 0));
    const before = await top();
    await tab(page, 'home');
    await tab(page, 'stubs');
    await still(page);
    expect(await top()).toEqual(before);
  }],

  ['removed stubs leave nothing behind, focus goes on to the next, and Undo brings one back', async ({ open, expect }) => {
    const page = await open({ phone: true, motion: true, movies: many(8) });
    await tab(page, 'stubs');
    const names = () => page.locator('.stub-title').allTextContents(), all = await names();
    for(let i = 0; i < 3; i++) await page.evaluate(() => document.querySelectorAll('#stubList .stub-del')[1].click()); // faster than the stubs move
    await expect(page.locator('.stub')).toHaveCount(5); // also the copies that slide out
    expect(await names()).toEqual([all[0], ...all.slice(4)]);
    await expect(page.locator('.stub-del').nth(1)).toBeFocused();
    await page.tap('.undo-toast button');
    await expect(page.locator('.undo-toast')).toBeHidden();
    await still(page);
    expect(await names()).toEqual([all[0], ...all.slice(3)]);
    expect(await saved(page)).toHaveLength(6);
  }],

  ['edit and remove can be tapped just outside their icons', async ({ open, expect }) => {
    const page = await open({ phone: true, movies: many(1) });
    await tab(page, 'stubs');
    const hit = () => page.evaluate(() => ['.stub-edit', '.stub-del'].map(name => {
      const el = document.querySelector(name), r = el.getBoundingClientRect(), x = r.left + r.width / 2;
      return [r.top - 2, r.bottom + 2].every(y => document.elementFromPoint(x, y) === el);
    }));
    await expect.poll(hit).toEqual([true, true]);
  }],

  ['the savings roll once the ticket is gone, from behind to ahead', async ({ open, expect }) => {
    const page = await open({ motion: true, movies: [mv({ price: 10 })], sub: [period('2031-08-01', 25)] });
    const total = page.locator('#headlineNumber'), wrap = page.locator('#headlineWrap');
    await expect(total).toHaveText('\u2212$15.00');
    await page.fill('#moviePrice', '30');
    await page.press('#moviePrice', 'Enter');
    await expect(page.locator('.tk')).toBeVisible();
    await expect(page.locator('#headlineKick')).toHaveText('You have saved');
    await expect(total).toHaveText('\u2212$15.00'); // it waits
    await page.keyboard.press('Escape');
    await expect(total).toHaveText('$15.00');
    await expect(total).not.toHaveClass(/negative/);
    await expect(wrap).toHaveAttribute('data-trend', 'up');
    await expect(page.locator('#statMovies')).toHaveText('2');
  }],

  ['a ticket can be put away without dragging, as with VoiceOver', async ({ open, expect }) => {
    const page = await open({ phone: true, motion: true });
    await page.fill('#movieTitle', 'Gravel Orchard');
    await page.fill('#moviePrice', '13.70');
    await page.tap('#addMovieBtn');
    const away = page.getByRole('button', { name: 'Added Gravel Orchard. Put the ticket away' });
    await expect(away).toBeFocused();
    await away.evaluate(el => el.click()); // VoiceOver's double tap
    await expect(page.locator('.tk-layer')).toHaveCount(0);
    await expect(page.locator('#addMovieBtn')).toBeFocused();
  }],

  ['search results open above the tab bar', async ({ open, expect }) => {
    const page = await open({ phone: true, motion: true, key: 'k' });
    await page.fill('#movieTitle', 'paper');
    await expect(page.locator('.dd-item')).toHaveCount(2);
    const gap = () => page.evaluate(() => document.querySelector('#tabbar').getBoundingClientRect().top - document.querySelector('#titleDropdown').getBoundingClientRect().bottom);
    await expect.poll(gap).toBeGreaterThan(0);
    await expect(page.locator('label[for="movieTitle"]')).toBeInViewport();
  }],

  ['bars keep their place on the zero line from year to year', async ({ open, expect }) => {
    const page = await open({ phone: true, motion: true, movies: [mv({ date: '2030-03-05', price: 60 }), mv({ date: '2031-03-05', price: 5 })], sub: [period('2030-01-01', 20)] });
    await tab(page, 'savings');
    await page.tap('#savingsPrevBtn');
    expect(await page.evaluate(() => document.querySelector('#savingsChart').getAnimations({ subtree: true }).length)).toBeGreaterThan(0);
    await still(page);
    const off = await page.evaluate(() => {
      const zero = document.querySelector('.sv-zero').getBoundingClientRect().top;
      return [...document.querySelectorAll('.sv-bar')].map(b => { const r = b.getBoundingClientRect(); return Math.abs((b.classList.contains('loss') ? r.top : r.bottom) - zero); });
    });
    expect(Math.max(...off)).toBeLessThan(1.1);
  }],

  ['with Reduce Motion nothing slides', async ({ open, expect }) => {
    const page = await open({ phone: true, movies: many(6), sub: [period('2031-01-01')] });
    const sliding = () => page.evaluate(() => document.getAnimations().filter(a => !a.transitionProperty && a.effect.getKeyframes().some(k => k.transform && k.transform !== 'none')).length);
    await tab(page, 'stubs');
    expect(await sliding()).toBe(0);
    await page.tap('.stub-del >> nth=0');
    expect(await sliding()).toBe(0);
    await expect(page.locator('.stub')).toHaveCount(5);
    await tab(page, 'savings');
    await page.tap('#savingsChart .bar-hit >> nth=0');
    expect(await sliding()).toBe(0);
    await tab(page, 'home');
    await expect(page.locator('#statMovies')).toHaveText('5');
  }]
];
