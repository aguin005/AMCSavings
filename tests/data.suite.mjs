// Ticket stubs (edit, remove, undo) and moving your data with Export and Import Backup
import { readFile } from 'node:fs/promises';
import { mv, period, saved } from './fixtures.mjs';

const two = () => [mv({ id: 'a', title: 'Alder', date: '2031-04-02' }), mv({ id: 'b', title: 'Birch', date: '2031-06-05', theater: 'Quillfeather 9' })];

async function importBackup(page, data){
  await page.click('#settingsBtn');
  await page.setInputFiles('#importFile', { name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
}
const backup = { app: 'alist-savings', version: 1, exportedAt: '2031-08-01T12:00:00Z', tmdbKey: 'from-backup',
  movies: [mv({ id: 'c', title: 'Cedar' })], subscription: { periods: [period('2031-08-01', 26)] } };

export default [
  ['Edit and Cancel move the outline without drawing the list again', async ({ open, expect }) => {
    const page = await open({ movies: two() });
    const outlined = page.locator('.stub.editing .stub-title');
    const drawn = await page.evaluateHandle(() => [...document.querySelectorAll('#stubList .stub')]);
    await page.click('[aria-label="Edit Alder"]');
    await expect(outlined).toHaveText(['Alder']);
    await page.click('[aria-label="Edit Birch"]');
    await expect(outlined).toHaveText(['Birch']);
    await page.click('#cancelEditBtn');
    await expect(outlined).toHaveCount(0);
    expect(await drawn.evaluate(stubs => stubs.every(s => s.isConnected))).toBe(true);
    await page.click('[aria-label="Edit Birch"]');
    await page.click('[aria-label="Remove Alder"]');
    await expect(outlined).toHaveText(['Birch']);
  }],

  ['a large price fits on its stub', async ({ open, expect }) => {
    const page = await open({ phone: true, movies: [mv({ price: 12345.67 }), mv({ price: 9.4 })] });
    for(const width of [390, 320]){
      await page.setViewportSize({ width, height: 700 });
      await page.tap('[data-tab-btn="stubs"]');
      const sizes = await page.evaluate(() => [...document.querySelectorAll('.stub-amount')].map(box => {
        const range = document.createRange();
        range.selectNodeContents(box.querySelector('.val'));
        return Math.round(box.clientWidth - range.getBoundingClientRect().width);
      }));
      expect(Math.min(...sizes)).toBeGreaterThanOrEqual(0);
    }
  }],

  ['a redraw makes no new formatter per price or date', async ({ open, expect }) => {
    const page = await open({ movies: [mv({ id: 'a', title: 'Alder', date: '2031-04-02', price: 1234.5, fee: 1 }), mv({ id: 'b', title: 'Birch', date: '2029-09-09', price: 7 }), mv({ id: 'c', title: 'Cedar' })] });
    await page.evaluate(() => {
      window.made = [];
      for(const [on, name] of [[Number.prototype, 'toLocaleString'], [Date.prototype, 'toLocaleDateString']]){
        const plain = on[name];
        on[name] = function(locale, options){ if(options) window.made.push(name + ' ' + JSON.stringify(options)); return plain.call(this, locale, options); };
      }
    });
    await page.click('[aria-label="Remove Cedar"]');
    await expect(page.locator('.stub-amount .val')).toHaveText(['$1,235.50', '$7.00']);
    await expect(page.locator('.stub-fields div:first-child dd')).toHaveText(['Apr 2', 'Sep 9, 2029']);
    expect(await page.evaluate(() => window.made)).toEqual([]);
  }],
  ['editing a stub changes it in place, and Cancel leaves it alone', async ({ open, expect }) => {
    const page = await open({ movies: two() });
    const titles = page.locator('.stub-title');
    await expect(titles).toHaveText(['Birch', 'Alder']);
    await page.click('[aria-label="Edit Alder"]');
    await expect(page.locator('#editBannerText')).toHaveText('Editing "Alder"');
    await expect(page.locator('#moviePrice')).toHaveValue('9.4');
    await page.fill('#movieTitle', 'Never saved');
    await page.click('#cancelEditBtn');
    await expect(titles).toHaveText(['Birch', 'Alder']);
    await page.click('[aria-label="Edit Alder"]');
    await page.fill('#movieDate', '2031-07-30');
    await page.click('#addMovieBtn');
    await expect(titles).toHaveText(['Alder', 'Birch']);
    await expect(page.locator('#addMovieBtn')).toHaveText('Saved ✓');
    await expect(page.locator('.tk-layer')).toHaveCount(0);
    expect((await saved(page)).map(m => m.id)).toEqual(['a', 'b']);
  }],

  ['a removed stub can be brought back with Undo', async ({ open, expect }) => {
    const page = await open({ movies: two() });
    await page.click('[aria-label="Remove Birch"]');
    await expect(page.locator('.stub-title')).toHaveText(['Alder']);
    await expect(page.locator('#statMovies')).toHaveText('1');
    await expect(page.locator('.undo-toast')).toContainText('Removed “Birch”');
    await page.click('.undo-toast button');
    await expect(page.locator('.stub-title')).toHaveText(['Birch', 'Alder']);
    await expect(page.locator('.undo-toast')).toBeHidden();
    expect((await saved(page)).map(m => m.id)).toEqual(['a', 'b']);
  }],

  ['Remove, Undo and Save leave the other stubs in the page', async ({ open, expect }) => {
    const page = await open({ movies: [...two(), mv({ id: 'c', title: 'Cedar', date: '2031-05-05' })] });
    const others = await page.evaluateHandle(() => ['a', 'b'].map(id => document.querySelector(`.stub[data-id="${id}"]`)));
    const shows = async (...titles) => {
      await expect(page.locator('.stub-title')).toHaveText(titles);
      expect(await others.evaluate(stubs => stubs.every(s => s.isConnected))).toBe(true);
    };
    await page.click('[aria-label="Remove Cedar"]');
    await shows('Birch', 'Alder');
    await page.click('.undo-toast button');
    await shows('Birch', 'Cedar', 'Alder');
    await page.click('[aria-label="Edit Cedar"]');
    await page.fill('#movieTitle', 'Cypress');
    await page.click('#addMovieBtn');
    await shows('Birch', 'Cypress', 'Alder');
    await page.click('[aria-label="Edit Alder"]');
    await page.click('#addMovieBtn');
    await shows('Birch', 'Cypress', 'Alder');
    await expect(page.locator('.stub.editing')).toHaveCount(0);
  }],

  ['a poster that could not load is tried again at the next redraw', async ({ open, expect }) => {
    const page = await open({ movies: [...two(), mv({ id: 'c', title: 'Cedar', posterPath: '/c.png' })] });
    const poster = page.locator('.stub-poster img');
    await poster.dispatchEvent('error');
    await expect(poster).toHaveCount(0);
    await page.click('[aria-label="Remove Alder"]');
    await expect(poster).toHaveCount(1);
  }],

  ['without a connection no broken pictures show, in the lists or in Wrapped', async ({ open, expect }) => {
    const page = await open({ key: 'made-up-key' });
    await page.route('https://image.tmdb.org/**', route => route.abort());
    await page.evaluate(movies => localStorage.setItem('alist_ledger_movies', JSON.stringify(movies)),
      ['Alder', 'Birch'].map(title => mv({ title, date: '2031-06-05', posterPath: `/${title}.png` })));
    await page.reload();
    await page.fill('#movieTitle', 'paper');
    await expect(page.locator('.dd-item .dd-noimg')).toHaveCount(2);
    await page.click('.dd-item >> nth=0');
    await expect(page.locator('#selectedMeta')).toContainText('104 min');
    await expect(page.locator('#selectedMeta img')).toHaveCount(0);
    await page.click('#monthChart [data-key="2031-06"]');
    await expect(page.locator('#monthDetail .bar-detail-noposter')).toHaveCount(2);
    await page.click('#wrappedBtn');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.wr-poster')).toHaveText('A');
  }],

  ['Export Backup downloads movies, billing and the key', async ({ open, expect }) => {
    const page = await open({ movies: two(), sub: [period('2031-08-01')], key: 'made-up-key' });
    await page.click('#settingsBtn');
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#exportBtn')]);
    expect(download.suggestedFilename()).toBe('alist-savings-backup-2031-08-20.json');
    const file = JSON.parse(await readFile(await download.path(), 'utf8'));
    expect(file.movies.map(m => m.title)).toEqual(['Alder', 'Birch']);
    expect(file.subscription.periods).toEqual([period('2031-08-01')]);
    expect(file.tmdbKey).toBe('made-up-key');
    await expect(page.locator('#dataStatus')).toContainText('Saved a backup with 2 movies');
  }],

  ['Merge keeps both sets of movies and this device\'s billing', async ({ open, expect }) => {
    const page = await open({ movies: two(), sub: [period('2031-07-01')], key: 'mine' });
    await importBackup(page, backup);
    await expect(page.locator('.import-counts')).toHaveText('1 movie · 1 billing period');
    await page.click('[data-import="merge"]');
    await expect(page.locator('#dataStatus')).toHaveText('Merged. This device now has 3 movies, 1 of them new.');
    await expect(page.locator('.stub')).toHaveCount(3);
    await expect(page.locator('#statSubCost')).toHaveText('$62.80');
    await expect(page.locator('#tmdbKey')).toHaveValue('mine');
  }],

  ['Replace matches the backup, and Cancel changes nothing', async ({ open, expect }) => {
    const page = await open({ movies: two(), sub: [period('2031-07-01')] });
    await importBackup(page, backup);
    await page.click('[data-import="cancel"]');
    await expect(page.locator('#importReview')).toBeHidden();
    await expect(page.locator('.stub')).toHaveCount(2);
    await page.setInputFiles('#importFile', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
    await page.click('[data-import="replace"]');
    await expect(page.locator('.stub-title')).toHaveText(['Cedar']);
    await expect(page.locator('#statSubCost')).toHaveText('$26.00');
    await expect(page.locator('#tmdbKey')).toHaveValue('from-backup');
  }],

  ['the tabs work with the menu open, right after an import', async ({ open, expect }) => {
    const page = await open({ phone: true, movies: two(), sub: [period('2031-07-01')] });
    await page.tap('#settingsBtn');
    await page.setInputFiles('#importFile', { name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
    await page.tap('[data-import="replace"]');
    await expect(page.locator('#dataStatus')).toContainText('Imported.');
    for(const tab of ['stubs', 'stats', 'savings', 'home']){
      if(!await page.locator('#settingsDropdown').isVisible()) await page.tap('#settingsBtn');
      await page.tap(`[data-tab-btn="${tab}"]`);
      await expect(page.locator('body')).toHaveAttribute('data-active-tab', tab);
      await expect(page.locator('#settingsDropdown')).toBeHidden();
    }
  }],

  ['a backup there is no room for leaves everything as it was', async ({ open, expect }) => {
    const page = await open({ movies: two(), sub: [period('2031-07-01')] });
    await importBackup(page, backup);
    await page.evaluate(() => {
      const plain = Storage.prototype.setItem;
      Storage.prototype.setItem = function(k, v){ if(k.endsWith('subscription')) throw new DOMException('full', 'QuotaExceededError'); return plain.call(this, k, v); };
    });
    await page.click('[data-import="replace"]');
    await expect(page.locator('#dataStatus')).toContainText('no room left');
    expect((await saved(page)).map(m => m.title)).toEqual(['Alder', 'Birch']);
    await expect(page.locator('[data-import="replace"]')).toBeVisible();
  }],

  ['a file that is not a backup is turned away', async ({ open, expect }) => {
    const page = await open({ movies: two() });
    await importBackup(page, { movies: [] });
    await expect(page.locator('#dataStatus')).toContainText("That file isn't an A-List Savings backup");
    await expect(page.locator('.stub')).toHaveCount(2);
  }]
];
