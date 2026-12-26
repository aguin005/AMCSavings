// The theater list, the showtime picker and the fee picker under the form
import { mv, saved } from './fixtures.mjs';

const history = () => [
  mv({ theater: 'Quillfeather 9', time: '19:20', fee: 1.35, date: '2031-06-02' }),
  mv({ theater: 'Marmot Plaza 4', time: '19:20', fee: 1.35, date: '2031-06-09' }),
  mv({ theater: 'Marmot Plaza 4', time: '13:05', fee: 0.85, date: '2031-06-16' })
];

export default [
  ['saved theaters are offered most visited first, narrowed as you type', async ({ open, expect }) => {
    const page = await open({ movies: history() });
    const names = page.locator('#theaterList .pick-label');
    await expect(page.locator('#movieTheater')).toHaveValue('Marmot Plaza 4');
    await page.click('#movieTheater');
    await expect(names).toHaveText(['Marmot Plaza 4', 'Quillfeather 9']);
    await page.fill('#movieTheater', 'quill');
    await expect(names).toHaveText(['Quillfeather 9', '+ Add “quill” as a new theater']);
    await page.click('#theaterList .pick-item >> nth=0');
    await expect(page.locator('#movieTheater')).toHaveValue('Quillfeather 9');
    await page.click('#theaterClear');
    await expect(page.locator('#movieTheater')).toHaveValue('');
    await expect(names).toHaveCount(2);
  }],

  ['a showtime can be tapped in as hour, minute and AM or PM', async ({ open, expect }) => {
    const page = await open();
    await page.click('#movieTimeBtn');
    await page.click('#timePanel [data-hour="11"]');
    await page.click('#timePanel [data-pm="0"]');
    await page.click('#timePanel [data-minute="45"]');
    await expect(page.locator('#timePanel')).toBeHidden();
    await expect(page.locator('#movieTimeText')).toHaveText('11:45 AM');
    await page.fill('#moviePrice', '9.40');
    await page.click('#addMovieBtn');
    await expect(page.locator('.stub-fields')).toContainText('11:45 AM');
    expect((await saved(page))[0].time).toBe('11:45');
  }],

  ['usual showtimes are one tap, and Clear and Escape work', async ({ open, expect }) => {
    const page = await open({ movies: history() });
    const panel = page.locator('#timePanel');
    await page.click('#movieTimeBtn');
    await expect(panel.locator('[data-usual]')).toHaveText(['1:05 PM', '7:20 PM']);
    await panel.locator('[data-usual="19:20"]').click();
    await expect(page.locator('#movieTimeText')).toHaveText('7:20 PM');
    await page.click('#movieTimeBtn');
    await panel.locator('[data-action="clear"]').click();
    await expect(page.locator('#movieTimeText')).toHaveText('Pick a time');
    await page.click('#movieTimeBtn');
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(page.locator('#movieTimeBtn')).toBeFocused();
  }],

  ['a usual or common fee is one tap and counts toward the ticket', async ({ open, expect }) => {
    const page = await open({ movies: history() });
    await page.click('#movieFeeBtn');
    await expect(page.locator('#feePanel .time-usual [data-fee]')).toHaveText(['$0.85', '$1.35']);
    await page.click('#feePanel .fee-grid [data-fee="2.25"]');
    await expect(page.locator('#movieFeeText')).toHaveText('$2.25');
    await page.fill('#movieDate', '2031-08-12');
    await page.fill('#moviePrice', '9.40');
    await page.click('#addMovieBtn');
    await expect(page.locator('.stub >> nth=0').locator('.val')).toHaveText('$11.65');
    await expect(page.locator('.stub >> nth=0').locator('.stub-fee-note')).toHaveText('incl. $2.25 fee');
    await expect(page.locator('#movieFeeText')).toHaveText('Pick a fee');
  }],

  ['any other fee can be typed, or removed with No fee', async ({ open, expect }) => {
    const page = await open();
    await page.click('#movieFeeBtn');
    await page.fill('#feeOther', '3.65');
    await page.press('#feeOther', 'Enter');
    await expect(page.locator('#feePanel')).toBeHidden();
    await expect(page.locator('#movieFeeText')).toHaveText('$3.65');
    await expect(page.locator('.stub')).toHaveCount(0);
    await page.click('#movieFeeBtn');
    await page.click('#feePanel [data-action="clear"]');
    await expect(page.locator('#movieFeeText')).toHaveText('Pick a fee');
  }]
];
