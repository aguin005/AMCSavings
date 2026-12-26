// The Stats panels: Movies by Month, When You Watch, Where You Watch and the Seat Heatmap
import { mv } from './fixtures.mjs';

const seen = () => [
  mv({ title: 'Older', date: '2030-11-05', time: '10:30', theater: 'Quillfeather 9', seatRow: 'B', seatNumber: 3 }),
  mv({ title: 'First', date: '2031-03-04', time: '19:10', theater: 'Marmot Plaza 4', seatRow: 'F', seatNumber: 7 }),
  mv({ title: 'Second', date: '2031-03-18', time: '19:45', theater: 'marmot  plaza 4', seatRow: 'F', seatNumber: 7 }),
  mv({ title: 'Third', date: '2031-05-01', time: '00:15', theater: 'Marmot Plaza 4', seatRow: 'D', seatNumber: 12 })
];

export default [
  ['Movies by Month counts each year and lists a tapped month', async ({ open, expect }) => {
    const page = await open({ movies: seen() });
    const march = page.locator('#monthChart [data-key="2031-03"]');
    await expect(page.locator('#yearLabel')).toHaveText('2031 · 3 movies');
    await expect(march).toHaveAccessibleName('March 2031: 2 movies');
    await march.click();
    await expect(page.locator('#monthDetail .bar-detail-title')).toHaveText(['Second', 'First']);
    await page.click('#monthDetail .bar-detail-close');
    await expect(page.locator('#monthDetail')).toBeHidden();
    await page.click('#yearPrevBtn');
    await expect(page.locator('#yearLabel')).toHaveText('2030 · 1 movie');
    await expect(page.locator('#yearPrevBtn')).toBeDisabled();
  }],

  ['When You Watch names the favorite time and counts past midnight as late', async ({ open, expect }) => {
    const page = await open({ movies: seen() });
    const panel = page.locator('#showtimeStats');
    await expect(panel.locator('.highlight-name')).toHaveText('Evening');
    await expect(panel.locator('.highlight-detail')).toHaveText('2 of 4 showtimes are 5-9 PM · most often between 7 and 8 PM');
    await expect(panel.locator('.time-slot .num')).toHaveText(['1', '0', '2', '1']);
    await panel.locator('[data-key="24"]').click();
    await expect(panel.locator('.bar-detail-title')).toHaveText(['Third']);
    await page.keyboard.press('Escape');
    await expect(panel.locator('#hourDetail')).toBeHidden();
  }],

  ['Where You Watch merges spellings of a theater', async ({ open, expect }) => {
    const page = await open({ movies: [...seen(), mv()] });
    await expect(page.locator('#locationStats .highlight-name')).toHaveText('Marmot Plaza 4');
    await expect(page.locator('#locationStats .highlight-detail')).toHaveText('3 movies · $28.20 in tickets');
    await expect(page.locator('.loc-count')).toHaveText(['3', '1']);
    await expect(page.locator('#locationStats .hint')).toContainText('1 movie has no location yet');
  }],

  ['the Seat Heatmap shows repeat seats and switches theaters', async ({ open, expect }) => {
    const page = await open({ movies: seen() });
    const map = page.locator('#seatMap');
    await expect(map.locator('.seat-caption')).toHaveText('Marmot Plaza 4 · 3 seats logged · rows A-F, seats 1-12');
    await expect(map.locator('[title="Seat F7: 2 movies"]')).toHaveAttribute('data-level', '4');
    await expect(map.locator('[title="Seat D12: 1 movie"]')).toHaveAttribute('data-level', '2');
    await expect(map.locator('.seat-chip')).toHaveText(['F7 2 movies', 'D12 1 movie']);
    await page.click('#seatTheater');
    await page.click('#seatTheaterList >> text=Quillfeather 9');
    await expect(map.locator('.seat-caption')).toContainText('Quillfeather 9 · 1 seat logged · rows A-B, seats 1-3');
  }],

  ['with nothing logged every panel says what to do', async ({ open, expect }) => {
    const page = await open();
    await expect(page.locator('#monthChart')).toContainText('No dated movies logged yet');
    await expect(page.locator('#showtimeStats')).toContainText('Add a showtime');
    await expect(page.locator('#locationStats')).toContainText('Log a movie with its theater');
    await expect(page.locator('#seatMap')).toContainText('Add the row and seat number');
    await expect(page.locator('#headlineSub')).toHaveText('log a movie to get started');
    await expect(page.locator('#wrappedBtn')).toBeHidden();
  }]
];
