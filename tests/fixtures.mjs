// Made-up data and a stand-in for the outside world, shared by the suites
export const NOW = '2031-08-20T14:00:00';

export const FILMS = [
  { id: 901, title: 'The Paper Lighthouse', release_date: '2031-08-08', runtime: 104, vote_average: 7.3, genres: ['Drama'], director: 'Ottoline Marsh' },
  { id: 902, title: 'Paper Comets', release_date: '2029-02-14', runtime: 131, vote_average: 6.1, genres: ['Animation', 'Family'], director: 'Bram Okafor' }
];

let serial = 0;
export const mv = (fields = {}) => ({
  id: `t${++serial}`, title: `Feature ${serial}`, date: '2031-07-09', time: '', price: 9.4, fee: 0, theater: '',
  seatRow: '', seatNumber: null, posterPath: '', director: '', genres: [], runtime: null, rating: null, releaseDate: '', ...fields
});
export const period = (start, price = 31.4, end = '') => ({ start, end, price });

// Everything but the local server is blocked, except TMDB, which answers from FILMS.
// tmdb: { status } makes it fail, { gate } holds its answers until that promise resolves.
export async function mockNetwork(context, base, { status = 200, gate } = {}){
  const origin = new URL(base).origin;
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkaPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if(url.origin === origin || url.protocol === 'blob:') return route.continue();
    if(url.host === 'image.tmdb.org') return route.fulfill({ contentType: 'image/png', body: png });
    if(url.host !== 'api.themoviedb.org') return route.abort();
    await gate;
    if(status !== 200) return route.fulfill({ status, json: {} });
    const [, id, credits] = url.pathname.match(/\/movie\/(\d+)(\/credits)?$/) || [];
    const film = FILMS.find(f => String(f.id) === id);
    let json;
    if(url.pathname.endsWith('/search/movie')){
      const q = url.searchParams.get('query').toLowerCase();
      json = { results: FILMS.filter(f => f.title.toLowerCase().includes(q)).map(f => ({ ...f, poster_path: `/p${f.id}.png` })) };
    } else if(credits) json = { crew: [{ job: 'Director', name: film.director }] };
    else json = { ...film, poster_path: `/p${film.id}.png`, genres: film.genres.map(name => ({ name })) };
    return route.fulfill({ json, headers: { 'access-control-allow-origin': '*' } });
  });
}

// Puts the saved data in place before the app's first load only, so a reload keeps what the app saved
export async function seed(context, { movies, sub, key }){
  await context.addInitScript(data => {
    if(sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    for(const [k, v] of data) localStorage.setItem(k, v);
  }, [
    movies && ['alist_ledger_movies', JSON.stringify(movies)],
    sub && ['alist_ledger_subscription', JSON.stringify({ periods: sub })],
    key && ['alist_ledger_tmdb_key', key]
  ].filter(Boolean));
}

export const saved = (page, name = 'movies') => page.evaluate(n => JSON.parse(localStorage.getItem(`alist_ledger_${n}`)), name);
