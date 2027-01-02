// Replay your year: holding the big screen and sliding shows what the totals were on any day of the last 12 months
import { mv, period, saved } from './fixtures.mjs';

const TOTALS = ['#headlineNumber', '#headlineCalc', '#statMovies', '#statHours', '#statTicketValue', '#statSubCost'];
const read = (page, ids = TOTALS) => page.evaluate(ids => ids.map(id => document.querySelector(id).textContent), ids);
const kick = (page) => page.locator('#headlineKick').textContent();
// A point on the screen, 0 at the start of the year and 1 today
const spot = async (page, u) => {
  const b = await page.locator('.screen').boundingBox();
  return [b.x + b.width * (10 + u * 580) / 600, b.y + b.height * 0.6];
};
const slideTo = async (page, u) => page.mouse.move(...await spot(page, u), { steps: 4 });
const hold = async (page, u) => { await page.mouse.move(...await spot(page, u)); await page.mouse.down(); };
// The numbers have caught up with the hand
const settled = async (page) => { for(let was = ''; ; ){ await page.waitForTimeout(90); const now = (await read(page)).join() + await kick(page); if(now === was) return; was = now; } };
const replaying = (page) => page.locator('.screen.replaying');
// A finger, for what the browser itself does with a touch
async function finger(page){
  const cdp = await page.context().newCDPSession(page);
  return (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
}

// Two plans with a gap and a new price, a fee, two movies on one day, one from before the year, one with no date, one still to come
const PLANS = [period('2030-02-11', 14.3, '2030-11-20'), period('2031-01-31', 18.85, '2031-05-30'), period('2031-06-04', 20.1)];
const YEAR = () => [
  mv({ title: 'Long Ago', date: '2030-03-02', price: 12.5, runtime: 90 }), mv({ title: 'October Glass', date: '2030-10-19', price: 14.25, fee: 1.99, runtime: 101 }),
  mv({ title: 'First of Two', date: '2031-02-08', time: '13:00', price: 9.75, runtime: 84 }), mv({ title: 'Second of Two', date: '2031-02-08', time: '20:00', price: 16.4, fee: 2.29, runtime: 133 }),
  mv({ title: 'Spring Tide', date: '2031-04-30', price: 15.1, runtime: null }), mv({ title: 'June Bug', date: '2031-06-04', price: 18.35, runtime: 99 }),
  mv({ title: 'Nobody Knows When', date: '', price: 11.11, runtime: 77 }), mv({ title: 'Still to Come', date: '2031-09-01', price: 13.13, runtime: 120 }),
  ...Array.from({ length: 10 }, (_, i) => mv({ title: `Extra ${i}`, date: `2031-07-${10 + i * 2}`, price: 15.49, fee: 1.99, runtime: 100 + i }))
];

export default [
  ['any day shows what the app showed on that day', async ({ open, expect }) => {
    const movies = YEAR(), page = await open({ movies, sub: PLANS, phone: true }), days = [];
    await hold(page, 0.97);
    for(const u of [0.95, 0.93, 0.86, 0.78, 0.7, 0.5, 0.46, 0.3, 0.2, 0.12, 0]){
      await slideTo(page, u);
      await settled(page);
      days.push({ at: await kick(page), totals: await read(page), film: await page.locator('#headlineSub').textContent() });
    }
    await page.mouse.up();
    expect(days.some(d => d.at.startsWith('Behind on'))).toBe(true);
    for(const { at, totals, film } of days){
      const date = new Date(`${at.replace(/^(Saved by|Behind on) /, '')}${/\d{4}$/.test(at) ? '' : ', 2031'} 12:00`);
      const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      const then = movies.filter(m => m.date && m.date <= iso);
      const old = await open({ movies: then, sub: PLANS, phone: true, now: `${iso}T12:00:00` });
      expect([iso, ...await read(old)]).toEqual([iso, ...totals]);
      expect(film).toBe([...then].sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)).at(-1).title);
    }
    expect(days.at(-1).at).toContain('August 21, 2030'); // the left end is twelve months back
  }],

  ['letting go brings today back and saves nothing', async ({ open, expect }) => {
    const movies = YEAR(), page = await open({ movies, sub: PLANS, phone: true, motion: true });
    const rest = [...TOTALS, '#headlineKick', '#headlineSub'], today = await read(page, rest), looks = () => page.evaluate(() => ['.trend-art', '.year-art', '.year-film'].map(s => getComputedStyle(document.querySelector(s)).opacity));
    const size = await page.locator('.marquee').boundingBox();
    expect(await looks()).toEqual(['0.7', '0', '0']);
    await hold(page, 0.9);
    await slideTo(page, 0.2);
    await expect.poll(looks).toEqual(['0', '1', '1']);
    await expect(page.locator('#headlineKick')).toHaveText(/^(Saved by|Behind on) November 2, 2030$/);
    expect(await page.locator('.marquee').boundingBox()).toEqual(size); // nothing around it moves
    await page.mouse.up();
    await expect.poll(() => read(page, rest)).toEqual(today);
    await expect.poll(looks).toEqual(['0.7', '0', '0']);
    expect(await page.locator('#headlineNumber').getAttribute('style')).toBe(`--len: ${today[0].length};`);
    expect(await saved(page)).toEqual(movies);
    expect((await saved(page, 'subscription')).periods).toEqual(PLANS);
  }],

  ['it can be caught on its way back, and a tap does nothing', async ({ open, expect }) => {
    const page = await open({ movies: YEAR(), sub: PLANS, phone: true, motion: true });
    await hold(page, 0.5);
    await page.mouse.up();
    await page.waitForTimeout(300);
    expect(await replaying(page).count()).toBe(0);
    await hold(page, 0.8);
    await slideTo(page, 0.1);
    await expect(page.locator('#headlineKick')).toHaveText(/September/);
    await page.mouse.up();
    await page.waitForTimeout(150);
    await hold(page, 0.5); // no waiting this time
    await expect(page.locator('#headlineKick')).toHaveText(/February/);
    await page.mouse.up();
    await expect(page.locator('#headlineKick')).toHaveText('You have saved');
  }],

  ['a finger still scrolls the page by the screen', async ({ open, expect }) => {
    const page = await open({ movies: YEAR(), sub: PLANS, phone: true }), touch = await finger(page);
    const [x, y] = await spot(page, 0.5);
    await touch('touchStart', [x, y]);
    for(let i = 1; i <= 8; i++) await touch('touchMove', [x + i, y - i * 15]);
    expect(await replaying(page).count()).toBe(0);
    await touch('touchEnd');
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(60);
    await page.evaluate(() => scrollTo(0, 0));
    // Held first, then up: the page scrolls and today is back
    await touch('touchStart', [x, y]);
    await expect(replaying(page)).toHaveCount(1);
    for(let i = 1; i <= 8; i++) await touch('touchMove', [x, y - i * 15]);
    await expect(replaying(page)).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(60);
    await touch('touchEnd');
    expect(await kick(page)).toBe('You have saved');
  }],

  ['sideways it keeps the finger, also when that wanders, and the edge of the phone is left alone', async ({ open, expect }) => {
    const page = await open({ movies: YEAR(), sub: PLANS, phone: true }), touch = await finger(page);
    const [x, y] = await spot(page, 0.9);
    await touch('touchStart', [x, y]);
    for(let i = 1; i <= 8; i++) await touch('touchMove', [x - i * 20, y - i * 8]);
    await expect(replaying(page)).toHaveCount(1);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await touch('touchCancel'); // a call comes in
    await expect(replaying(page)).toHaveCount(0);
    expect(await kick(page)).toBe('You have saved');
    await touch('touchStart', [18, y]);
    for(let i = 1; i <= 8; i++) await touch('touchMove', [18 + i * 20, y]);
    expect(await replaying(page).count()).toBe(0);
    await touch('touchEnd');
  }],

  ['a phone turned sideways, or a change meanwhile, ends it', async ({ open, expect }) => {
    const page = await open({ movies: YEAR(), sub: PLANS, phone: true, motion: true });
    const rest = [...TOTALS, '#headlineKick', '#headlineSub'], today = await read(page, rest);
    await hold(page, 0.9);
    await slideTo(page, 0.3);
    await expect(replaying(page)).toHaveCount(1);
    await page.setViewportSize({ width: 780, height: 390 });
    await expect(replaying(page)).toHaveCount(0);
    expect(await read(page, rest)).toEqual(today);
    await slideTo(page, 0.5);
    expect(await replaying(page).count()).toBe(0); // not before the next touch
    await page.mouse.up();
    await hold(page, 0.9);
    await slideTo(page, 0.3);
    await expect(replaying(page)).toHaveCount(1);
    await page.evaluate(() => document.querySelector('#stubList [data-del]').click());
    await expect(replaying(page)).toHaveCount(0);
    await page.mouse.up();
    await expect(page.locator('#statMovies')).toHaveText('17');
    await expect(page.locator('#headlineKick')).toHaveText(/^You /);
  }],

  ['nothing to play: the screen stays as it is', async ({ open, expect }) => {
    for(const movies of [[], [mv({ date: '' }), mv({ date: '2031-08-29' })]]){
      const page = await open({ movies, sub: PLANS });
      const before = await read(page);
      await hold(page, 0.8);
      await slideTo(page, 0.2);
      await page.waitForTimeout(300);
      expect(await replaying(page).count()).toBe(0);
      expect(await read(page)).toEqual(before);
      await page.mouse.up();
    }
  }],

  ['one movie, and a year that has just begun', async ({ open, expect }) => {
    const one = await open({ movies: [mv({ title: 'The Only One', date: '2031-08-20', price: 16.5 })] });
    await hold(one, 0.9);
    await slideTo(one, 0.3);
    await expect(one.locator('#headlineKick')).toHaveText('Saved by August 15');
    await expect(one.locator('#headlineSub')).toHaveText('before your first movie');
    expect(await read(one)).toEqual(['$0.00', '$0.00 tickets \u2212 $0.00 membership', '0', '0h', '$0.00', '$0.00']);
    await slideTo(one, 1);
    await expect(one.locator('#headlineKick')).toHaveText('Today');
    await expect(one.locator('#headlineSub')).toHaveText('The Only One');
    await expect(one.locator('#headlineNumber')).toHaveText('$16.50');

    const january = await open({ movies: YEAR(), sub: PLANS, now: '2032-01-02T09:00:00' });
    await hold(january, 0.9);
    await slideTo(january, 0);
    await expect(january.locator('#headlineKick')).toHaveText(/January 3, 2031/);
    await slideTo(january, 0.5);
    await expect(january.locator('#headlineKick')).toHaveText(/July \d+, 2031/);
  }],

  ['the posters come from where the stubs have them, and a missing one leaves the lit screen', async ({ open, expect }) => {
    const movies = YEAR().map((m, i) => ({ ...m, posterPath: i === 5 ? '' : `/p${i}.png` }));
    const page = await open({ movies, sub: PLANS, phone: true }), pictures = page.locator('.year-film img.on');
    expect(await page.locator('.year-film img').count()).toBe(0); // not before they are asked for
    await hold(page, 0.9);
    await expect(pictures).toHaveAttribute('src', /^https:\/\/image\.tmdb\.org\/t\/p\/w342\/p\d+\.png$/);
    await slideTo(page, 0.8); // the one without a poster
    await expect(page.locator('#headlineSub')).toHaveText('June Bug');
    await expect(pictures).toHaveCount(0);
    await page.mouse.up();
  }],

  ['it shows itself once, in a quiet moment, and the words go with the first touch', async ({ open, expect }) => {
    const words = (page) => page.locator('.screen.hinting');
    const page = await open({ movies: YEAR(), sub: PLANS, phone: true, motion: true });
    await expect(words(page)).toHaveCount(1, { timeout: 6000 });
    await expect(replaying(page)).toHaveCount(1); // a little by itself
    await expect(replaying(page)).toHaveCount(0, { timeout: 5000 });
    await expect(words(page)).toHaveCount(1);
    await page.mouse.click(200, 700);
    await expect(words(page)).toHaveCount(0);
    await page.reload();
    await page.waitForTimeout(3600);
    expect(await words(page).count()).toBe(0);

    const calm = await open({ movies: YEAR(), sub: PLANS, phone: true });
    await expect(words(calm)).toHaveCount(1, { timeout: 6000 });
    expect(await replaying(calm).count()).toBe(0); // only the words

    const used = await open({ movies: YEAR(), sub: PLANS, phone: true });
    await hold(used, 0.9);
    await slideTo(used, 0.5);
    await used.mouse.up();
    await used.waitForTimeout(3600);
    expect(await words(used).count()).toBe(0);
  }]
];
