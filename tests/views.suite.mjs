// Wrapped, the phone tabs and the choices in the menu
import { mv, period } from './fixtures.mjs';

const year = () => [
  mv({ title: 'Opening', date: '2031-01-09', time: '19:00', price: 20, theater: 'Marmot Plaza 4', runtime: 95, genres: ['Mystery'] }),
  mv({ title: 'Middle', date: '2031-04-10', time: '20:00', price: 20, theater: 'Marmot Plaza 4', runtime: 150, genres: ['Mystery'] }),
  mv({ title: 'Closing', date: '2031-04-11', time: '19:30', price: 20, theater: 'Marmot Plaza 4', runtime: 115, genres: ['Western'] })
];

export default [
  ['Wrapped tells the year slide by slide', async ({ open, expect }) => {
    const page = await open({ movies: year(), sub: [period('2031-08-01', 25)] });
    const slide = page.locator('.wr-content');
    await expect(page.locator('#wrappedBtn')).toContainText('2031 Wrapped');
    await page.click('#wrappedBtn');
    await expect(slide).toContainText('3 movies, one story');
    await page.keyboard.press('ArrowRight');
    await expect(slide).toContainText('The first movie you saw in 2031 Opening');
    await page.click('.wr-next', { position: { x: 20, y: 300 } });
    await expect(slide).toContainText('movies in theaters');
    await page.keyboard.press('ArrowRight');
    await expect(slide).toContainText('$60.00 worth of tickets for $25.00 in membership (1 monthly bill)');
    await page.keyboard.press('ArrowLeft');
    await expect(slide).toContainText('movies in theaters');
  }],

  ['the last slide sums up, saves a picture and can replay', async ({ open, expect }) => {
    const page = await open({ movies: year() });
    // Encoding the real 1080x1920 PNG takes seconds on a busy machine, so a 1x1 one stands in for it
    await page.evaluate(() => {
      const encode = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function(done, type){
        window.pictureSize = `${this.width}x${this.height}`;
        encode.call(document.createElement('canvas'), done, type);
      };
    });
    await page.click('#wrappedBtn');
    const total = await page.locator('.wr-progress span').count();
    for(let i = 1; i < total; i++) await page.keyboard.press('ArrowRight');
    await expect(page.locator('.wr-summary')).toContainText('Top genre');
    await expect(page.locator('.wr-summary')).toContainText('Marmot Plaza 4');
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-wrapped-action="save"]')]);
    expect(download.suggestedFilename()).toBe('amc-savings-wrapped-2031.png');
    expect(await page.evaluate(() => window.pictureSize)).toBe('1080x1920');
    await page.click('[data-wrapped-action="replay"]');
    await expect(page.locator('.wr-progress .done')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('#wrapped')).toBeHidden();
    await expect(page.locator('#wrappedBtn')).toBeFocused();
  }],

  ['the back button closes Wrapped and stays in the app', async ({ open, expect }) => {
    const page = await open({ phone: true, movies: year() });
    const story = page.locator('#wrapped'), steps = () => page.evaluate(() => Boolean(history.state && history.state.wrapped));
    await page.evaluate(() => window.scrollTo(0, 120));
    await page.tap('#wrappedBtn');
    await expect(story).toBeVisible();
    await page.goBack();
    await expect(story).toBeHidden();
    await expect(page.locator('#movieTitle')).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(120);
    await page.tap('#wrappedBtn'); // closing it with its own button leaves no step behind
    await page.tap('.wr-close');
    await expect(story).toBeHidden();
    await expect.poll(steps).toBe(false);
    await page.evaluate(() => { for(const el of ['#wrappedBtn', '.wr-close', '#wrappedBtn']) document.querySelector(el).click(); }); // faster than the browser goes back
    await expect.poll(steps).toBe(true);
    await expect(story).toBeVisible();
    await page.goBack();
    await expect(story).toBeHidden();
  }],

  ['a phone shows one tab at a time and keeps it over a reload', async ({ open, expect }) => {
    const page = await open({ phone: true, movies: year() });
    const form = page.locator('#boxOfficePanel'), stubs = page.locator('#stubsPanel');
    await expect(form).toBeVisible();
    await expect(stubs).toBeHidden();
    await page.tap('[data-tab-btn="stubs"]');
    await expect(stubs).toBeVisible();
    await expect(form).toBeHidden();
    await expect(page.locator('#tabTitle')).toHaveText('Ticket Stubs');
    await page.reload();
    await expect(page.locator('[data-tab-btn="stubs"]')).toHaveAttribute('aria-current', 'page');
    await page.tap('[aria-label="Edit Middle"]');
    await expect(form).toBeVisible();
    await expect(page.locator('#movieTitle')).toHaveValue('Middle');
  }],

  ['dark mode and the tear sound choice are remembered', async ({ open, expect }) => {
    const page = await open();
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'light');
    await page.click('#settingsBtn');
    await expect(page.locator('[data-sound-value="on"]')).toHaveAttribute('aria-pressed', 'true');
    await page.click('[data-theme-value="dark"]');
    await page.click('[data-sound-value="off"]');
    await page.reload();
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('[data-sound-value="off"]')).toHaveAttribute('aria-pressed', 'true');
  }],

  ['the menu closes with Escape or a click outside', async ({ open, expect }) => {
    const page = await open();
    const menu = page.locator('#settingsDropdown'), button = page.locator('#settingsBtn');
    await button.click();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(menu).not.toHaveClass(/open/);
    await expect(button).toBeFocused();
    await button.click();
    await page.click('.title');
    await expect(button).toHaveAttribute('aria-expanded', 'false');
  }]
];
