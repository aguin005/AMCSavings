// Logging a movie: saving a stub, what the form refuses, and the ticket that tears
import { NOW, period, saved } from './fixtures.mjs';

export default [
  ['a filled form becomes a stub that survives a reload', async ({ open, expect }) => {
    const page = await open();
    await page.fill('#movieTitle', 'Gravel Orchard');
    await page.fill('#movieTheater', 'Quillfeather 9');
    await page.fill('#movieDate', '2031-08-03');
    await page.fill('#seatRow', 'h7');
    await page.fill('#moviePrice', '13.70');
    await page.click('#addMovieBtn');
    await expect(page.locator('#addMovieBtn')).toHaveText('Added ✓');
    await expect(page.locator('#movieTitle')).toHaveValue('');
    await expect(page.locator('#movieTheater')).toHaveValue('Quillfeather 9');
    await page.reload();
    await expect(page.locator('.stub-title')).toHaveText('Gravel Orchard');
    await expect(page.locator('.stub-where')).toHaveText('Quillfeather 9');
    await expect(page.locator('.stub-fields')).toContainText('Aug 3');
    await expect(page.locator('.stub-fields')).toContainText('H7');
    await expect(page.locator('.stub .val')).toHaveText('$13.70');
    await expect(page.locator('#movieTheater')).toHaveValue('Quillfeather 9');
  }],

  ['a missing price or a bad seat is refused and marked', async ({ open, expect }) => {
    const page = await open();
    const error = page.locator('#formError');
    await page.click('#addMovieBtn');
    await expect(error).toHaveText('Enter what the ticket would have cost.');
    await expect(page.locator('#moviePrice')).toBeFocused();
    await page.fill('#moviePrice', '9.40');
    await expect(error).toBeHidden();
    await page.fill('#seatRow', 'AB');
    await page.click('#addMovieBtn');
    await expect(error).toContainText('seat row');
    await page.fill('#seatRow', 'C');
    await page.fill('#seatNumber', '61');
    await page.click('#addMovieBtn');
    await expect(error).toContainText('from 1 to 60');
    await expect(page.locator('#seatNumber')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('.stub')).toHaveCount(0);
  }],

  ['a two-digit year is refused until fixed', async ({ open, expect }) => {
    const page = await open();
    await page.fill('#moviePrice', '9.40');
    await page.fill('#movieDate', '0031-08-03');
    await page.click('#addMovieBtn');
    await expect(page.locator('#formError')).toContainText('four-digit year');
    await expect(page.locator('#movieDate')).toBeFocused();
    await page.fill('#movieDate', '2031-08-03');
    await page.click('#addMovieBtn');
    await expect(page.locator('.stub')).toHaveCount(1);
  }],

  ['with no room left to save, the form says so and keeps what was typed', async ({ open, expect }) => {
    const page = await open({ sub: [period('2031-08-01')] });
    await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
    await page.fill('#movieTitle', 'Gravel Orchard');
    await page.fill('#moviePrice', '13.70');
    await page.click('#addMovieBtn');
    await expect(page.locator('#formError')).toContainText('Not saved: this browser has no room left');
    await expect(page.locator('#movieTitle')).toHaveValue('Gravel Orchard');
    await expect(page.locator('#addMovieBtn')).toHaveText('Add Ticket Stub');
    await page.fill('#periodPrice0', '40');
    await page.click('#saveSubBtn');
    await expect(page.locator('#cyclesHint')).toContainText('Not saved');
    await page.click('#settingsBtn');
    await page.click('[data-theme-value="dark"]');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  }],

  ['with saved data blocked, the app still works and says nothing is kept', async ({ open, expect }) => {
    const page = await open();
    await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { get(){ throw new DOMException('denied', 'SecurityError'); } }));
    await page.reload();
    await expect(page.locator('#formError')).toContainText('blocking saved data');
    await expect(page.locator('.period')).toHaveCount(1);
    await page.fill('#movieTitle', 'Gravel Orchard');
    await page.fill('#moviePrice', '13.70');
    await page.click('#addMovieBtn');
    await expect(page.locator('.stub-title')).toHaveText('Gravel Orchard');
    await expect(page.locator('#formError')).toContainText('blocking saved data');
  }],

  ['Enter saves, and a second tap on the emptied form is ignored', async ({ open, expect }) => {
    const page = await open();
    await page.fill('#moviePrice', '7.15');
    await page.press('#moviePrice', 'Enter');
    await expect(page.locator('.stub-title')).toHaveText('Untitled');
    await page.keyboard.press('Escape');
    await expect(page.locator('.tk-layer')).toHaveCount(0);
    await page.click('#addMovieBtn');
    await expect(page.locator('#formError')).toBeHidden();
    await expect(page.locator('.stub')).toHaveCount(1);
  }],

  ['the ticket waits through a tap and tears when its stub is dragged', async ({ open, expect }) => {
    const page = await open({ motion: true });
    await page.fill('#movieTitle', 'Gravel Orchard');
    await page.fill('#moviePrice', '13.70');
    await page.click('#addMovieBtn');
    const ticket = page.locator('.tk');
    await expect(page.locator('.tk-main-part .tk-title')).toHaveText('Gravel Orchard');
    await expect(page.locator('.tk-hint')).toHaveClass(/tk-hint-on/);
    await page.mouse.click(20, 20);
    await expect(ticket).toBeVisible();
    const box = await ticket.boundingBox();
    const x = box.x + box.width * 0.85, y = box.y + box.height * 0.4;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 180, y + 260, { steps: 6 });
    await page.mouse.up();
    await expect(page.locator('.tk-layer')).toHaveCount(0);
    expect(await saved(page)).toHaveLength(1);
  }],

  ['once the stub is torn off, the page works while the ticket is still there', async ({ open, expect }) => {
    const page = await open({ phone: true, motion: true });
    await page.clock.pauseAt(NOW); // the ticket moves only in runFor, so it can't leave early on a slow machine
    await page.fill('#movieTitle', '🎬 Night');
    await page.fill('#moviePrice', '13.70');
    await page.tap('#addMovieBtn');
    await page.clock.runFor(700);
    await expect(page.locator('.tk-main-part .tk-poster span')).toHaveText('🎬N');
    const box = await page.locator('.tk').boundingBox();
    const x = box.x + box.width * 0.85, y = box.y + box.height * 0.4;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 170, { steps: 6 });
    await page.mouse.up();
    await page.tap('.tk-main-part .tk-title'); // the ticket takes this tap, not the form behind it
    await page.tap('[data-tab-btn="stubs"]');
    await expect(page.locator('#stubsPanel')).toBeVisible();
    await page.clock.runFor(1500);
    await expect(page.locator('.tk-layer')).toHaveCount(0);
  }]
];
