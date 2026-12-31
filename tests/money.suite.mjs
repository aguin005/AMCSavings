// Billing periods, the savings headline and Savings by Month. The clock reads August 20, 2031.
import { mv, period, saved } from './fixtures.mjs';

export default [
  ['a billing period is charged monthly once saved', async ({ open, expect }) => {
    const page = await open();
    await page.fill('#periodStart0', '2031-05-10');
    await page.fill('#periodPrice0', '31.40');
    await expect(page.locator('#periodSummary0')).toHaveText('4 cycles · $125.60 · active');
    await expect(page.locator('#cyclesHint')).toContainText('Not saved yet.');
    await page.click('#saveSubBtn');
    await expect(page.locator('#statSubCost')).toHaveText('$125.60');
    await page.reload();
    await expect(page.locator('#periodStart0')).toHaveValue('2031-05-10');
    await page.fill('#periodEnd0', '2031-06-30');
    await expect(page.locator('#periodSummary0')).toHaveText('2 cycles · $62.80');
  }],

  ['a price without a From date is not dropped with a "Saved"', async ({ open, expect }) => {
    const page = await open();
    await page.fill('#periodPrice0', '27.99');
    await page.click('#saveSubBtn');
    await expect(page.locator('#cyclesHint')).toHaveText('Not saved: pick a From date for period 1.');
    await expect(page.locator('#periodStart0')).toBeFocused();
    await expect(page.locator('#periodPrice0')).toHaveValue('27.99');
    await page.fill('#periodStart0', '2031-08-01');
    await page.click('#saveSubBtn');
    await expect(page.locator('#statSubCost')).toHaveText('$27.99');
    await page.fill('#periodStart0', ''); // clearing the date still removes the last period
    await page.click('#saveSubBtn');
    expect((await saved(page, 'subscription')).periods).toEqual([]);
  }],

  ['a period that starts on the 31st is billed on the last day of a short month', async ({ open, expect }) => {
    const page = await open({ sub: [period('2031-01-31', 20)], now: '2031-06-30T12:00:00' });
    await expect(page.locator('#periodSummary0')).toHaveText('6 cycles · $120.00 · active');
  }],

  ['periods can be added, warn when they overlap, and be removed', async ({ open, expect }) => {
    const page = await open({ sub: [period('2031-01-05', 27, '2031-03-31')] });
    await page.click('#addPeriodBtn');
    await page.fill('#periodStart1', '2031-03-05');
    await expect(page.locator('#cyclesHint')).toContainText('Periods 1 and 2 overlap');
    await page.fill('#periodStart1', '2031-07-05');
    await expect(page.locator('#cyclesHint')).not.toContainText('overlap');
    await page.click('#saveSubBtn');
    await expect(page.locator('#statSubCost')).toHaveText('$135.00');
    await page.click('[data-remove="0"]');
    await page.click('#saveSubBtn');
    await expect(page.locator('#statSubCost')).toHaveText('$54.00');
    expect((await saved(page, 'subscription')).periods).toHaveLength(1);
  }],

  ['the headline says how far behind, then even, then ahead', async ({ open, expect }) => {
    const page = await open({ sub: [period('2031-08-01', 28.2)], movies: [mv({ price: 9.4 })] });
    await expect(page.locator('#headlineKick')).toHaveText('You are behind');
    await expect(page.locator('#headlineNumber')).toHaveText('−$18.80');
    await expect(page.locator('#headlineSub')).toHaveText('2 more movies to break even');
    for(const price of ['9.40', '9.40']){
      await page.fill('#moviePrice', price);
      await page.click('#addMovieBtn');
      await page.keyboard.press('Escape');
    }
    await expect(page.locator('#headlineKick')).toHaveText('You have saved');
    await expect(page.locator('#headlineNumber')).toHaveText('$0.00');
    await expect(page.locator('#headlineCalc')).toHaveText('$28.20 tickets − $28.20 membership');
    await page.fill('#moviePrice', '5');
    await page.click('#addMovieBtn');
    await expect(page.locator('#headlineNumber')).toHaveText('$5.00');
    await expect(page).toHaveTitle('$5.00 saved | AMC Savings');
  }],

  ['Savings by Month weighs tickets against bills, year by year', async ({ open, expect }) => {
    const movies = [
      mv({ title: 'Winter Kite', date: '2030-12-18', price: 40 }),
      mv({ title: 'July One', date: '2031-07-02', price: 22, fee: 2 }),
      mv({ title: 'July Two', date: '2031-07-21', price: 19 })
    ];
    const page = await open({ movies, sub: [period('2030-12-15', 31.4)] });
    await expect(page.locator('#savingsYearLabel')).toHaveText('2031');
    await expect(page.locator('#savingsSummary')).toContainText('-$208.20');
    await expect(page.locator('#savingsSummary')).toContainText('1 month ahead · 7 behind · best: July, +$11.60');
    await page.click('#savingsChart [data-key="2031-07"]');
    await expect(page.locator('#savingsDetail .bar-detail-title')).toHaveText(['July Two', 'July One']);
    await expect(page.locator('#savingsDetail .sv-breakdown')).toContainText('$43.00 · 2 movies');
    await expect(page.locator('#savingsDetail .sv-breakdown')).toContainText('-$31.40 · 1 bill');
    await page.click('#savingsPrevBtn');
    await expect(page.locator('#savingsSummary')).toContainText('+$8.60');
    await expect(page.locator('#savingsPrevBtn')).toBeDisabled();
  }],

  ['a new bill shows when the app is reopened on a later day', async ({ open, expect }) => {
    const page = await open({ sub: [period('2031-07-25')] });
    await expect(page.locator('#statSubCost')).toHaveText('$31.40');
    await page.clock.setFixedTime(new Date('2031-08-25T09:00:00'));
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow')));
    await expect(page.locator('#statSubCost')).toHaveText('$62.80');
  }],

  ['the first movie of a new year moves both charts to that year, unless another was picked', async ({ open, expect }) => {
    const page = await open({ movies: [mv({ date: '2031-12-20' }), mv({ date: '2030-05-02' })], now: '2032-01-06T12:00:00' });
    const years = async (...texts) => {
      await expect(page.locator('#yearLabel')).toHaveText(texts[0]);
      await expect(page.locator('#savingsYearLabel')).toHaveText(texts[1]);
    };
    const add = async () => {
      await page.fill('#movieDate', '2032-01-06');
      await page.fill('#moviePrice', '9.40');
      await page.click('#addMovieBtn');
      await page.keyboard.press('Escape');
    };
    await years('2031 · 1 movie', '2031');
    await add();
    await years('2032 · 1 movie', '2032');
    await page.click('#yearPrevBtn');
    await page.click('#savingsPrevBtn');
    await add();
    await years('2031 · 1 movie', '2031');
    await page.click('#yearNextBtn');
    await years('2032 · 2 movies', '2031');
  }]
];
