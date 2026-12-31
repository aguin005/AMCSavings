// Movie search: the API key, picking a result, and answers that fail or arrive late
import { saved } from './fixtures.mjs';

const type = (page, text) => page.locator('#movieTitle').pressSequentially(text);

export default [
  ['a picked movie brings its details onto the stub', async ({ open, expect }) => {
    const page = await open({ key: 'made-up-key' });
    await type(page, 'paper');
    await expect(page.locator('.dd-item .dd-title')).toHaveText(['The Paper Lighthouse', 'Paper Comets']);
    await page.click('.dd-item >> nth=0');
    await expect(page.locator('#movieTitle')).toHaveValue('The Paper Lighthouse');
    await expect(page.locator('#selectedMeta')).toContainText('Dir. Ottoline Marsh · Drama · 104 min · ★ 7.3 · 2031');
    await page.fill('#moviePrice', '9.40');
    await page.click('#addMovieBtn');
    await expect(page.locator('.stub-meta')).toContainText('104 min');
    await expect(page.locator('.stub-poster img')).toHaveAttribute('src', /image\.tmdb\.org.*p901\.png/);
    await expect(page.locator('#statHours')).toHaveText('1h 44m');
  }],

  ['arrow keys and Enter pick a result, and clear drops it', async ({ open, expect }) => {
    const page = await open({ key: 'made-up-key' });
    await type(page, 'paper');
    await expect(page.locator('.dd-item')).toHaveCount(2);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.locator('#selectedMeta')).toContainText('Bram Okafor');
    await expect(page.locator('.stub')).toHaveCount(0);
    await page.click('#clearMetaBtn');
    await expect(page.locator('#selectedMeta')).toBeHidden();
    await page.fill('#moviePrice', '9.40');
    await page.click('#addMovieBtn');
    await expect(page.locator('.stub-title')).toHaveText('Paper Comets');
    expect((await saved(page))[0].director).toBe('');
  }],

  ['the arrow keys keep the highlighted result in view', async ({ open, expect }) => {
    const page = await open({ key: 'made-up-key' });
    const results = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, title: `Paper ${i}`, release_date: '2031-01-01' }));
    await page.route('**/search/movie**', route => route.fulfill({ json: { results }, headers: { 'access-control-allow-origin': '*' } }));
    await type(page, 'paper');
    await expect(page.locator('.dd-item')).toHaveCount(8);
    const inView = () => page.evaluate(() => {
      const list = document.querySelector('#titleDropdown').getBoundingClientRect(), item = document.querySelector('.dd-item.active').getBoundingClientRect();
      return item.top >= list.top - 1 && item.bottom <= list.bottom + 1;
    });
    for(const key of [...Array(8).fill('ArrowDown'), ...Array(7).fill('ArrowUp')]){
      await page.keyboard.press(key);
      expect(await inView()).toBe(true);
    }
    await expect(page.locator('.dd-item.active')).toHaveText(/Paper 0/);
  }],

  ['without a key it says so, and a key saved in the menu turns search on', async ({ open, expect }) => {
    const page = await open();
    await type(page, 'paper');
    await expect(page.locator('.dd-empty')).toContainText('Add a TMDB API key in the ☰ menu');
    await page.click('#settingsBtn');
    await page.fill('#tmdbKey', '  made-up-key ');
    await page.click('#saveKeyBtn');
    await expect(page.locator('#saveKeyBtn')).toHaveText('Saved ✓');
    await page.reload();
    await expect(page.locator('#tmdbKey')).toHaveValue('made-up-key');
    await type(page, 'comets');
    await expect(page.locator('.dd-title')).toHaveText('Paper Comets');
  }],

  ['a rejected key is explained and the movie can still be logged', async ({ open, expect }) => {
    const page = await open({ key: 'wrong', tmdb: { status: 401 } });
    await type(page, 'paper');
    await expect(page.locator('.dd-empty')).toContainText('TMDB rejected the API key');
    await page.fill('#moviePrice', '9.40');
    await page.click('#addMovieBtn');
    await expect(page.locator('.stub-title')).toHaveText('paper');
  }],

  ['an answer that arrives after you move on does not reopen the list', async ({ open, expect }) => {
    let release;
    const page = await open({ key: 'made-up-key', tmdb: { gate: new Promise(r => { release = r; }) } });
    const asked = page.waitForRequest(/search\/movie/);
    await type(page, 'paper');
    await asked;
    await page.click('#moviePrice');
    const answered = page.waitForResponse(/search\/movie/);
    release();
    await (await answered).finished();
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    await expect(page.locator('#titleDropdown')).toBeHidden();
  }]
];
