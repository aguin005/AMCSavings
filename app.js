(function(){
  // The page and this script are cached separately, so right after an update a browser can pair
  // an old cached page with this script. Reload once to get the matching page rather than run
  // against markup this script doesn't know. Keep BUILD equal to data-build in index.html.
  const BUILD = '29';
  try {
    if(document.documentElement.getAttribute('data-build') !== BUILD){
      // A reload has just re-checked the page with the server, so another one can't help
      const nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
      if((!nav || nav.type !== 'reload') && sessionStorage.getItem('alist_build_reload') !== BUILD){
        sessionStorage.setItem('alist_build_reload', BUILD);
        location.reload();
        return;
      }
    } else {
      sessionStorage.removeItem('alist_build_reload');
    }
  } catch(e){ /* sessionStorage blocked: carry on without the safety reload */ }

  const LS_MOVIES = 'alist_ledger_movies';
  const LS_SUB = 'alist_ledger_subscription';
  const LS_KEY = 'alist_ledger_tmdb_key';
  const LS_THEME = 'alist_ledger_theme';
  const TMDB_BASE = 'https://api.themoviedb.org/3';
  const TMDB_IMG = 'https://image.tmdb.org/t/p/w200';
  const DEFAULT_MONTHLY_PRICE = 23.95;

  // A browser set to block all cookies refuses even to read saved data. The app then runs from memory and says so.
  let store, storeOff = false;
  try { (store = window.localStorage).getItem(LS_MOVIES); }
  catch(e){
    const memory = new Map();
    storeOff = true;
    store = { getItem: (k) => memory.has(k) ? memory.get(k) : null, setItem: (k, v) => memory.set(k, v) };
  }
  const STORE_OFF = 'This browser is blocking saved data, so your movies are gone when you close this page. Allow cookies for this site to keep them.';
  const STORE_FULL = 'Not saved: this browser has no room left for more. Free up some space and try again.';
  // Returns false when there is no room left
  function remember(key, value){
    try { store.setItem(key, value); return true; }
    catch(e){ return false; }
  }

  const $ = (id) => document.getElementById(id);
  const MONEY = new Intl.NumberFormat('en-US', {minimumFractionDigits:2, maximumFractionDigits:2});
  const fmtMoney = (n) => `$${MONEY.format(n)}`;
  // Adding up prices leaves crumbs like -0.00000000000001, enough to turn breaking even into being behind, so a
  // result is rounded to the cent before it is compared to zero (and || 0 turns a leftover -0 into 0)
  const toCents = (n) => Math.round(n * 100) / 100 || 0;
  const fmtHours = (totalMinutes) => {
    const h = Math.floor(totalMinutes / 60);
    const m = Math.round(totalMinutes % 60);
    return m ? `${h}h ${m}m` : `${h}h`;
  };
  const fmtTime = (hhmm) => {
    const [h, m] = hhmm.split(':').map(Number);
    return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  };
  const signed = (n) => `${n < 0 ? '\u2212' : ''}${fmtMoney(Math.abs(n))}`;
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  // ===== Motion =====
  // Things slide from where they were to where they belong, and a change halfway through a slide goes on from there.
  // With Reduce Motion everything is simply in its new place.
  const calmMotion = () => !document.body.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const scrollSoftly = () => calmMotion() ? 'auto' : 'smooth';
  const SETTLE = 'cubic-bezier(0.25, 1.15, 0.4, 1)';
  const inSight = (r) => r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
  document.addEventListener('touchstart', () => {}, { passive: true }); // without this iPhone Safari never shows a button as pressed

  // Makes a change and lets everything it pushes aside slide over. pushed() lists what may move.
  const slides = new WeakMap(); // element -> the slide it is in
  function glide(pushed, change){
    if(calmMotion()){ change(); return; }
    const from = new Map(pushed().map(el => [el, el.getBoundingClientRect()]));
    change();
    const now = pushed();
    now.forEach(el => { if(slides.has(el)) slides.get(el).cancel(); });
    const shift = new Map(now.map(el => {
      const a = from.get(el), b = el.getBoundingClientRect();
      return [el, a && a.height && (inSight(a) || inSight(b)) ? a.top - b.top : 0];
    }));
    shift.forEach((dy, el) => {
      let up = el.parentElement;
      while(up && !shift.has(up)) up = up.parentElement;
      if(up) dy -= shift.get(up); // it already rides along with that one
      if(Math.abs(dy) >= 1) slides.set(el, el.animate([{ transform: `translateY(${dy}px)`, zIndex: 1 }, { transform: 'none', zIndex: 1 }], { duration: 360, easing: SETTLE })); // over what it uncovers
    });
  }
  // Something new comes in from the side given in px (0 for in place). Something removed leaves a copy that goes out
  // that way, behind whatever takes its place.
  function comeIn(el, x = 0, delay = 0){
    if(!el || calmMotion()) return;
    el.animate([{ opacity: 0, transform: `translateX(${x}px)` }, { opacity: 1, transform: 'none' }], { duration: 260, delay, easing: 'ease-out', fill: 'backwards' });
  }
  function goOut(el, x){
    if(calmMotion()) return;
    const r = el.getBoundingClientRect(), copy = el.cloneNode(true);
    if(!inSight(r)) return;
    copy.setAttribute('aria-hidden', 'true');
    copy.inert = true;
    copy.style.cssText = `position:fixed; left:${r.left}px; top:${r.top}px; width:${r.width}px; height:${r.height}px; margin:0; z-index:-1; pointer-events:none;`;
    copy.style.setProperty('--notch', getComputedStyle(el).getPropertyValue('--notch'));
    el.closest('.panel').append(copy);
    copy.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${x}px)` }], { duration: 200, easing: 'ease-in', fill: 'forwards' })
      .finished.then(() => copy.remove(), () => copy.remove());
  }

  // A total rolls from what it was to what it is, once it can be seen: not under a ticket, off the screen or in
  // another tab. begin() runs as the roll starts.
  let tkActive = null; // the ticket on the screen, while there is one
  const totals = new Map(); // element -> { at: the number it shows, to, write, begin, raf }
  function setTotal(el, to, write, begin){
    const first = !totals.has(el), t = totals.get(el) || {};
    if(first) totals.set(el, t);
    if(first && totalWatch) totalWatch.observe(el);
    cancelAnimationFrame(t.raf);
    if(first || calmMotion() || !totalWatch) t.at = to;
    Object.assign(t, { to, write, begin, raf: 0 });
    write(t.at);
    if(t.at !== to) queueMicrotask(rollTotals); // after whatever saved the movie has put its ticket up
    else if(begin) begin();
  }
  function rollTotals(){
    if(tkActive) return;
    totals.forEach((t, el) => {
      if(t.at === t.to || t.raf) return;
      const r = el.getBoundingClientRect(), middle = (r.top + r.bottom) / 2;
      if(!r.height || middle < 0 || middle > window.innerHeight) return;
      const from = t.at, start = performance.now();
      const step = () => {
        const u = Math.min(1, (performance.now() - start) / 800);
        t.at = u < 1 ? from + (t.to - from) * (1 - (1 - u) ** 4) : t.to;
        t.write(t.at);
        t.raf = u < 1 ? requestAnimationFrame(step) : 0;
      };
      t.raf = requestAnimationFrame(step);
      if(t.begin) t.begin();
    });
  }
  const totalWatch = window.IntersectionObserver ? new IntersectionObserver(rollTotals, { threshold: [0, 0.5, 1] }) : null;

  let selectedMovie = null; // holds TMDB metadata for the movie currently in the form
  let searchDebounce = null;
  let searchSeq = 0;  // bumped to make any pending or in-flight title search stale
  let pickSeq = 0;    // bumped to make a pending search pick's details stale
  let activeSuggestions = [];
  let activeIndex = -1;
  const searchCache = new Map();  // query (lowercased) -> results array
  const detailCache = new Map();  // tmdb id -> detail object

  let editingId = null;         // id of the stub loaded into the form for editing
  let preEditTheater = null;    // theater field value to restore once editing ends
  let seatTheaterKey = null;    // theater currently shown in the seat heatmap
  let subDraft = [];            // billing periods being edited, saved on "Save Subscription Info"

  function getTmdbKey(){ return (store.getItem(LS_KEY) || '').trim(); }

  $('settingsBtn').addEventListener('click', () => {
    const dd = $('settingsDropdown');
    const isOpen = dd.classList.toggle('open');
    $('settingsBtn').setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    if(isOpen && pendingImport) renderImportReview(); // this device's movies may have changed since the file was picked
  });
  function closeSettings(returnFocus){
    if(!$('settingsDropdown').classList.contains('open')) return;
    $('settingsDropdown').classList.remove('open');
    $('settingsBtn').setAttribute('aria-expanded', 'false');
    if(returnFocus) $('settingsBtn').focus();
  }
  // pointerdown too: iPhone Safari often sends no click to the page for taps on plain, non-button areas
  ['pointerdown', 'click'].forEach(type => document.addEventListener(type, (e) => {
    if(!e.target.closest('#settingsDropdown') && !e.target.closest('#settingsBtn')) closeSettings(false);
  }));
  document.addEventListener('keydown', (e) => { if(e.key === 'Escape') closeSettings(true); });

  function getTheme(){
    const stored = store.getItem(LS_THEME);
    return stored === 'dark' ? 'dark' : 'light'; // light is the default
  }
  function applyTheme(theme){
    document.documentElement.setAttribute('data-theme', theme);
    // Browser bar color matches the top of the page (same values as the early script in index.html)
    document.querySelector('meta[name="theme-color"]').setAttribute('content', theme === 'dark' ? '#000000' : '#F2F2F4');
    document.querySelectorAll('#themeToggle .theme-toggle-btn').forEach(btn => {
      const on = btn.getAttribute('data-theme-value') === theme;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  document.querySelectorAll('#themeToggle .theme-toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const theme = btn.getAttribute('data-theme-value');
      remember(LS_THEME, theme);
      // The whole page fades from one theme to the other together (where the browser can: Safari 18 and up)
      if(!document.startViewTransition || calmMotion()){ applyTheme(theme); return; }
      const root = document.documentElement.classList;
      root.add('theme-fading'); // the colors change at once under the fade
      document.startViewTransition(() => applyTheme(theme)).finished.finally(() => root.remove('theme-fading'));
    });
  });
  applyTheme(getTheme());

  $('saveKeyBtn').addEventListener('click', () => {
    $('saveKeyBtn').textContent = remember(LS_KEY, $('tmdbKey').value.trim()) ? 'Saved ✓' : 'No room left';
    setTimeout(() => $('saveKeyBtn').textContent = 'Save Key', 1200);
  });
  (function initKeyField(){ $('tmdbKey').value = getTmdbKey(); })();

  async function searchMovies(query){
    const key = getTmdbKey();
    if(!key || !query.trim()) return [];
    const cacheKey = query.trim().toLowerCase();
    if(searchCache.has(cacheKey)) return searchCache.get(cacheKey);
    const url = `${TMDB_BASE}/search/movie?api_key=${encodeURIComponent(key)}&query=${encodeURIComponent(query)}&include_adult=false`;
    let res;
    try {
      res = await fetch(url);
    } catch(networkErr){
      throw new Error('NETWORK: Could not reach TMDB. Check your connection, or an ad blocker may be stopping the search.');
    }
    if(!res.ok){
      if(res.status === 401){
        throw new Error('AUTH: TMDB rejected the API key. Check the key in the ☰ menu, or it may not be active yet.');
      }
      throw new Error(`HTTP: TMDB returned an error (status ${res.status}).`);
    }
    const data = await res.json();
    const results = (data.results || []).slice(0, 8);
    searchCache.set(cacheKey, results);
    return results;
  }

  // Returns null when TMDB can't be reached or answers with an error; only a good answer is cached,
  // so picking the same movie again tries again
  async function fetchMovieDetail(id){
    if(detailCache.has(id)) return detailCache.get(id);
    const key = getTmdbKey();
    let detail, credits = {};
    try {
      const [detailRes, creditsRes] = await Promise.all([
        fetch(`${TMDB_BASE}/movie/${id}?api_key=${encodeURIComponent(key)}`),
        fetch(`${TMDB_BASE}/movie/${id}/credits?api_key=${encodeURIComponent(key)}`)
      ]);
      if(!detailRes.ok) return null;
      detail = await detailRes.json();
      if(creditsRes.ok) credits = await creditsRes.json(); // without credits there's just no director
    } catch(e){
      return null;
    }
    const director = (credits.crew || []).find(c => c.job === 'Director');
    const result = {
      tmdbId: id,
      title: detail.title || '',
      posterPath: detail.poster_path || '',
      releaseDate: detail.release_date || '',
      runtime: detail.runtime || null,
      genres: (detail.genres || []).map(g => g.name),
      rating: detail.vote_average || null,
      director: director ? director.name : ''
    };
    detailCache.set(id, result);
    return result;
  }

  function renderDropdown(results){
    activeSuggestions = results;
    activeIndex = -1;
    const dd = $('titleDropdown');
    if(!results.length){
      dd.innerHTML = getTmdbKey()
        ? '<div class="dd-empty">No matches found.</div>'
        : '<div class="dd-empty">Add a TMDB API key in the ☰ menu to search for movies.</div>';
      showDropdown();
      return;
    }
    dd.innerHTML = results.map((r, i) => {
      const year = (r.release_date || '').slice(0,4);
      const img = r.poster_path
        ? `<img src="${TMDB_IMG}${r.poster_path}" alt="" loading="lazy">`
        : `<div class="dd-noimg"></div>`;
      return `<div class="dd-item" data-index="${i}">
        ${img}
        <div>
          <div class="dd-title">${escapeHtml(r.title)}</div>
          <div class="dd-year">${year || '—'}</div>
        </div>
      </div>`;
    }).join('');
    showDropdown();
    dd.querySelectorAll('.dd-item').forEach(el => {
      el.addEventListener('click', () => selectSuggestion(Number(el.getAttribute('data-index'))));
    });
  }

  // On a phone the results would open behind the tab bar or the keyboard, so the page moves up to show them
  function showDropdown(){
    const dd = $('titleDropdown'), vv = window.visualViewport;
    dd.classList.add('open');
    const viewTop = vv ? vv.offsetTop : 0;
    const viewBottom = Math.min(viewTop + (vv ? vv.height : window.innerHeight), tabbarTop()) - 12;
    const field = $('movieTitle').getBoundingClientRect(), room = field.top - viewTop - 32; // keeps the field's label in view
    const by = Math.max(0, Math.min(field.bottom + dd.offsetHeight - viewBottom, room));
    if(by > 1) window.scrollBy({ top: by, behavior: scrollSoftly() });
  }

  function renderDropdownError(message){
    const dd = $('titleDropdown');
    dd.innerHTML = `<div class="dd-empty" style="color:var(--red-dark);">${escapeHtml(message)}</div>`;
    showDropdown();
    activeSuggestions = []; // so Enter can't pick a suggestion that is no longer shown
    activeIndex = -1;
  }

  // A poster that can't load, as without a connection, gives way to the stand-in of a movie without one, not a
  // broken picture (the ticket stubs and the ticket that tears do this themselves)
  document.addEventListener('error', (e) => {
    const img = e.target;
    if(!img.closest || !img.closest('.dd-item, .selected-meta, .bar-detail-list, #wrapped')) return;
    const blank = document.createElement('span');
    blank.className = img.closest('.dd-item') ? 'dd-noimg' : img.closest('.bar-detail-list') ? 'bar-detail-noposter' : img.closest('.wr-poster') ? 'wr-poster-blank' : '';
    blank.setAttribute('aria-hidden', 'true');
    blank.textContent = img.dataset.initials || '';
    if(img.closest('.selected-meta')) img.remove();
    else img.replaceWith(blank);
  }, true);

  function cancelPendingSearch(){
    clearTimeout(searchDebounce);
    searchSeq++;
  }

  function closeDropdown(){
    $('titleDropdown').classList.remove('open');
    $('titleDropdown').innerHTML = '';
  }

  async function selectSuggestion(index){
    const picked = activeSuggestions[index];
    if(!picked) return;
    cancelPendingSearch(); // a search still running for the typed text would reopen the list
    closeDropdown();
    $('movieTitle').value = picked.title;
    // Switch to what the search already knows right away (poster, year, rating), so saving before the
    // full details load, or if they never do, keeps those instead of nothing or the old movie's
    selectedMovie = {
      tmdbId: picked.id,
      title: picked.title || '',
      posterPath: picked.poster_path || '',
      releaseDate: picked.release_date || '',
      runtime: null,
      genres: [],
      rating: picked.vote_average || null,
      director: ''
    };
    renderSelectedMeta();
    const seq = ++pickSeq;
    const detail = await fetchMovieDetail(picked.id);
    // A slow answer is ignored once a newer pick, a save, another stub, or add-mode typing replaced it
    if(seq !== pickSeq || !detail) return;
    selectedMovie = detail;
    renderSelectedMeta();
  }

  // What the form's own changes push down or pull up
  const formRows = () => [...$('boxOfficePanel').children, $('subPanel')];
  function renderSelectedMeta(){
    const box = $('selectedMeta'), shown = box.style.display !== 'none';
    if(!shown && !selectedMovie) return;
    glide(formRows, drawSelectedMeta);
    if(!shown && box.style.display !== 'none') comeIn(box, 0, 100); // once the fields have made room
  }
  function drawSelectedMeta(){
    const box = $('selectedMeta');
    if(!selectedMovie){
      box.style.display = 'none';
      box.innerHTML = '';
      return;
    }
    const m = selectedMovie;
    const img = m.posterPath ? `<img src="${TMDB_IMG}${m.posterPath}" alt="" loading="lazy">` : '';
    const bits = [];
    if(m.director) bits.push(`<strong>Dir.</strong> ${escapeHtml(m.director)}`);
    if(m.genres.length) bits.push(escapeHtml(m.genres.join(', ')));
    if(m.runtime) bits.push(`${m.runtime} min`);
    if(m.rating) bits.push(`★ ${m.rating.toFixed(1)}`);
    if(m.releaseDate) bits.push(m.releaseDate.slice(0,4));
    if(!img && !bits.length){ // nothing to show, so no empty box with a lone "clear"
      box.style.display = 'none';
      box.innerHTML = '';
      return;
    }
    box.style.display = 'flex';
    box.innerHTML = `${img}<div class="selected-meta-text">${bits.join(' · ')}</div>
      <button type="button" class="selected-meta-clear" id="clearMetaBtn">clear</button>`;
    $('clearMetaBtn').addEventListener('click', () => {
      pickSeq++; // details still loading must not bring it back
      selectedMovie = null;
      renderSelectedMeta();
    });
  }

  $('movieTitle').addEventListener('input', () => {
    // Typing invalidates a previous pick, but a stub being edited keeps its details
    // until another movie is picked from search or "clear" is pressed
    if(!editingId){
      selectedMovie = null;
      pickSeq++;
      renderSelectedMeta();
    }
    const query = $('movieTitle').value;
    cancelPendingSearch();
    if(!query.trim()){ closeDropdown(); return; }
    const seq = searchSeq;
    searchDebounce = setTimeout(async () => {
      try {
        const results = await searchMovies(query);
        if(seq !== searchSeq) return; // newer typing, a pick, or a save made this search stale
        renderDropdown(results);
      } catch(err){
        console.error('TMDB search failed:', err);
        if(seq !== searchSeq) return;
        renderDropdownError(err.message.replace(/^(NETWORK|AUTH|HTTP): /, ''));
      }
    }, 350);
  });

  $('movieTitle').addEventListener('keydown', (e) => {
    const dd = $('titleDropdown');
    if(!dd.classList.contains('open')) return;
    const items = dd.querySelectorAll('.dd-item');
    const showActive = () => {
      items.forEach((el,i) => el.classList.toggle('active', i === activeIndex));
      const el = items[activeIndex];
      if(el) dd.scrollTop = Math.min(el.offsetTop, Math.max(dd.scrollTop, el.offsetTop + el.offsetHeight - dd.clientHeight)); // the list scrolls, not the page
    };
    if(e.key === 'ArrowDown'){
      e.preventDefault();
      activeIndex = Math.min(activeIndex + 1, items.length - 1);
      showActive();
    } else if(e.key === 'ArrowUp'){
      e.preventDefault();
      activeIndex = Math.max(activeIndex - 1, 0);
      showActive();
    } else if(e.key === 'Enter' && activeIndex >= 0){
      e.preventDefault();
      selectSuggestion(activeIndex);
    } else if(e.key === 'Escape'){
      closeDropdown();
    }
  });

  // Moving on to another field or button also drops a search that hasn't answered yet, so its list can't open over
  // what you're doing. A tap on an empty part of the page only closes the list: on a phone that puts the keyboard
  // away, and the results are still wanted.
  const inTitleSearch = (el) => Boolean(el.closest('#movieTitle, #titleDropdown'));
  ['pointerdown', 'click'].forEach(type => document.addEventListener(type, (e) => {
    if(inTitleSearch(e.target)) return;
    if(e.target.closest('input, button')) cancelPendingSearch();
    closeDropdown();
  }));
  document.addEventListener('focusin', (e) => { // reached with Tab, or Next on a phone's keyboard
    if(inTitleSearch(e.target)) return;
    cancelPendingSearch();
    closeDropdown();
  });

  function updateSubmitLabel(){
    $('addMovieBtn').textContent = editingId ? 'Save Changes' : 'Add Ticket Stub';
  }
  // Says why a stub wasn't saved, and marks and focuses the field to fix; an empty message clears it
  function showFormError(message, field){
    document.querySelectorAll('#boxOfficePanel [aria-invalid]').forEach(el => el.removeAttribute('aria-invalid'));
    const box = $('formError');
    if(box){
      box.textContent = message;
      box.hidden = !message;
    }
    if(field){
      field.setAttribute('aria-invalid', 'true');
      field.focus();
    }
  }
  $('boxOfficePanel').addEventListener('input', () => { if($('formError') && !$('formError').hidden) showFormError(''); });

  // Briefly confirms a save on the button itself, since on a phone the new stub is far down the page
  let submitFlashTimer = null;
  function flashSubmit(text){
    $('addMovieBtn').textContent = text;
    clearTimeout(submitFlashTimer);
    submitFlashTimer = setTimeout(updateSubmitLabel, 1400);
  }

  // iPhone Safari shows an empty date field as a blank box, so its box shows "Pick a date" until one is set
  function syncDateBoxes(){
    document.querySelectorAll('.date-box input[type=date]').forEach(input => {
      input.parentElement.classList.toggle('empty', !input.value);
    });
  }
  ['input', 'change'].forEach(type => document.addEventListener(type, (e) => {
    if(e.target.matches && e.target.matches('.date-box input[type=date]')) syncDateBoxes();
  }));
  window.addEventListener('pageshow', syncDateBoxes); // Back/Forward can bring back typed-in dates

  // Tickets print seats like "F12", so accept that typed straight into the row box
  function splitSeatInput(){
    const raw = $('seatRow').value;
    const match = /^\s*([A-Za-z]{1,2})\s*-?\s*(\d{1,2})\s*$/.exec(raw);
    if(match){
      $('seatRow').value = match[1].toUpperCase();
      $('seatNumber').value = match[2];
    } else {
      $('seatRow').value = raw.trim().toUpperCase();
    }
  }
  $('seatRow').addEventListener('change', splitSeatInput);

  function loadMovies(){
    try { return JSON.parse(store.getItem(LS_MOVIES)) || []; }
    catch(e){ return []; }
  }
  function saveMovies(movies){
    return remember(LS_MOVIES, JSON.stringify(movies));
  }
  function loadSub(){
    let raw;
    try { raw = JSON.parse(store.getItem(LS_SUB)); }
    catch(e){ raw = null; }
    return subFromRaw(raw);
  }
  function subFromRaw(raw){
    if(raw && Array.isArray(raw.periods)) return { periods: raw.periods };
    // Older saves held one monthly cost, assumed billed every month since a single start date
    if(raw && (raw.startDate || raw.monthlyCost != null)){
      return { periods: [{ start: raw.startDate || '', end: '', price: Number(raw.monthlyCost) || 0 }] };
    }
    return { periods: [] };
  }
  function saveSub(sub){
    return remember(LS_SUB, JSON.stringify(sub));
  }

  // Parses YYYY-MM-DD as a local date (new Date('YYYY-MM-DD') would read it as UTC midnight).
  // Returns null for anything that isn't a real date, and for years before 1900: typing "26" for the year on a
  // computer gives 0026, which Date would turn into 1926.
  function parseDate(str){
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str || '');
    if(!m || Number(m[1]) < 1900) return null;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d : null; // not Feb 31 or month 13
  }
  function billDateInMonth(year, month, day){
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    return new Date(year, month, Math.min(day, daysInMonth)); // Jan 31 bills on Feb 28
  }

  // Counts monthly bills from a period's start through its end (or today, if still active). For an earlier day than
  // today, give it as day.
  function periodCycles(period, day){
    const start = parseDate(period.start);
    if(!start) return { count: 0, last: null };
    const today = day ? new Date(day) : new Date();
    today.setHours(0, 0, 0, 0);
    const end = parseDate(period.end);
    if(period.end && !end) return { count: 0, last: null }; // a mistyped To date, not a period that is still active
    const limit = end && end < today ? end : today;
    if(start > limit) return { count: 0, last: null };
    let count = (limit.getFullYear() - start.getFullYear()) * 12 + (limit.getMonth() - start.getMonth());
    const billThisMonth = billDateInMonth(limit.getFullYear(), limit.getMonth(), start.getDate());
    if(limit >= billThisMonth) count += 1; // count the cycle billed in the limit's month once its day arrives
    const last = billDateInMonth(start.getFullYear(), start.getMonth() + count - 1, start.getDate());
    return { count, last };
  }

  function billDates(period){
    const start = parseDate(period.start);
    return Array.from({ length: periodCycles(period).count }, (_, k) => billDateInMonth(start.getFullYear(), start.getMonth() + k, start.getDate()));
  }

  function subscriptionCost(periods, day){
    return periods.reduce((sum, p) => sum + (parseFloat(p.price) || 0) * periodCycles(p, day).count, 0);
  }

  // The totals on the big screen and in the row below it, for these movies and the bills up to today (or up to day)
  function totalsOf(movies, periods, day){
    const tickets = movies.reduce((sum, m) => sum + Number(m.price || 0) + Number(m.fee || 0), 0);
    const paid = subscriptionCost(periods, day);
    return { movies: movies.length, minutes: movies.reduce((sum, m) => sum + (Number(m.runtime) || 0), 0), tickets, paid, net: toCents(tickets - paid) };
  }

  // Returns the draft indexes of the first two periods that bill the same stretch of time
  function findOverlap(periods){
    const spans = periods
      .map((p, i) => ({ i, start: parseDate(p.start), last: periodCycles(p).last }))
      .filter(s => s.start && s.last)
      .sort((a, b) => a.start - b.start);
    let reach = spans[0];
    for(let k = 1; k < spans.length; k++){
      if(spans[k].start <= reach.last) return [reach.i, spans[k].i].sort((a, b) => a - b);
      if(spans[k].last > reach.last) reach = spans[k];
    }
    return null;
  }

  // Drops untouched rows and sorts oldest first so the saved list reads in order
  function normalizePeriods(periods){
    return periods
      .filter(p => p.start || p.end)
      .map(p => ({ start: p.start || '', end: p.end || '', price: parseFloat(p.price) || 0 }))
      .sort((a, b) => (a.start || '9999').localeCompare(b.start || '9999'));
  }

  function initSubDraft(){
    subDraft = loadSub().periods.map(p => ({ ...p }));
    if(!subDraft.length) subDraft.push({ start: '', end: '', price: DEFAULT_MONTHLY_PRICE });
  }

  function renderPeriodEditor(){
    const list = $('periodList');
    list.innerHTML = subDraft.map((p, i) => `
      <div class="period">
        <div class="period-head">
          <span class="period-title">Period ${i + 1}</span>
          ${subDraft.length > 1 ? `<button type="button" class="period-remove" data-remove="${i}">Remove</button>` : ''}
        </div>
        <div class="row-2">
          <div class="field">
            <label for="periodStart${i}">From</label>
            <div class="date-box">
              <input type="date" id="periodStart${i}" data-index="${i}" data-field="start" value="${escapeAttr(p.start || '')}">
              <span class="date-placeholder" aria-hidden="true">Pick a date</span>
            </div>
          </div>
          <div class="field">
            <label for="periodEnd${i}">To</label>
            <div class="date-box">
              <input type="date" id="periodEnd${i}" data-index="${i}" data-field="end" value="${escapeAttr(p.end || '')}">
              <span class="date-placeholder" aria-hidden="true">Pick a date</span>
            </div>
          </div>
        </div>
        <div class="field">
          <label for="periodPrice${i}">Monthly price ($)</label>
          <input type="number" id="periodPrice${i}" data-index="${i}" data-field="price" step="0.01" min="0" inputmode="decimal" placeholder="${DEFAULT_MONTHLY_PRICE}" value="${escapeAttr(String(p.price ?? ''))}">
        </div>
        <div class="period-summary" id="periodSummary${i}"></div>
      </div>`).join('');

    list.querySelectorAll('[data-field]').forEach(input => {
      input.addEventListener('input', () => {
        const p = subDraft[Number(input.getAttribute('data-index'))], field = input.getAttribute('data-field');
        p[field] = input.value;
        p.priced = field === 'price'; // clearing the dates of a period is how the last one is removed, so that doesn't count
        updatePeriodSummaries();
      });
    });
    list.querySelectorAll('[data-remove]').forEach(btn => {
      btn.addEventListener('click', () => {
        subDraft.splice(Number(btn.getAttribute('data-remove')), 1);
        renderPeriodEditor();
      });
    });
    updatePeriodSummaries();
    syncDateBoxes();
  }

  function updatePeriodSummaries(){
    subDraft.forEach((p, i) => {
      const el = $(`periodSummary${i}`);
      if(!el) return;
      const start = parseDate(p.start);
      const end = parseDate(p.end);
      const { count } = periodCycles(p);
      if(p.start && !start) el.textContent = 'Check the From date: use a four-digit year.';
      else if(!start) el.textContent = 'Pick the date of your first bill in this period.';
      else if(p.end && !end) el.textContent = 'Check the To date: use a four-digit year.';
      else if(end && end < start) el.textContent = 'The To date is before the From date.';
      else if(!count) el.textContent = 'Starts in the future, so nothing billed yet.';
      else el.textContent = `${plural(count, 'cycle')} · ${fmtMoney(count * (parseFloat(p.price) || 0))}${p.end ? '' : ' · active'}`;
    });

    const hint = $('cyclesHint');
    const overlap = findOverlap(subDraft);
    const unsaved = JSON.stringify(normalizePeriods(subDraft)) !== JSON.stringify(normalizePeriods(loadSub().periods));
    const totalCycles = subDraft.reduce((sum, p) => sum + periodCycles(p).count, 0);
    let text = totalCycles
      ? `${plural(totalCycles, 'billing cycle')} so far · ${fmtMoney(subscriptionCost(subDraft))} total.`
      : '';
    if(overlap) text = `Periods ${overlap[0] + 1} and ${overlap[1] + 1} overlap, so those months are billed twice. ${text}`;
    if(unsaved) text = `${text} Not saved yet.`.trim();
    hint.textContent = text;
    hint.classList.toggle('hint-warn', Boolean(overlap));
  }

  $('addPeriodBtn').addEventListener('click', () => {
    const last = subDraft[subDraft.length - 1];
    subDraft.push({ start: '', end: '', price: last ? last.price : DEFAULT_MONTHLY_PRICE });
    renderPeriodEditor();
    $(`periodStart${subDraft.length - 1}`).focus();
  });

  function theaterKey(name){ return (name || '').trim().replace(/\s+/g, ' ').toLowerCase(); }

  // Groups movies by the theater they were watched at, most-visited first
  function computeLocationStats(movies){
    const theaters = new Map(); // theaterKey -> { key, name, count, value }
    let unset = 0;
    movies.forEach(m => {
      const key = theaterKey(m.theater);
      if(!key){ unset += 1; return; }
      const t = theaters.get(key) || { key, name: '', count: 0, value: 0 };
      t.name = m.theater.trim(); // most recently logged spelling wins
      t.count += 1;
      t.value += Number(m.price || 0) + Number(m.fee || 0);
      theaters.set(key, t);
    });
    const sorted = [...theaters.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    return { theaters: sorted, unset };
  }

  function renderLocationStats(movies){
    const box = $('locationStats');
    const { theaters, unset } = computeLocationStats(movies);
    if(!theaters.length){
      box.innerHTML = movies.length
        ? '<div class="empty-state">None of your movies have a location yet. Use Edit on a ticket stub to add the theater you saw it at.</div>'
        : '<div class="empty-state">Log a movie with its theater to see where you watch the most.</div>';
      return;
    }

    const topCount = theaters[0].count;
    const top = theaters.filter(t => t.count === topCount);
    let topName;
    let topDetail;
    if(top.length === 1){
      topName = escapeHtml(top[0].name);
      topDetail = `${plural(topCount, 'movie')} · ${fmtMoney(top[0].value)} in tickets`;
    } else {
      topName = top.length === 2
        ? `${escapeHtml(top[0].name)} &amp; ${escapeHtml(top[1].name)}`
        : `${top.length} theaters tied`;
      topDetail = `${plural(topCount, 'movie')} each`;
    }

    const rows = theaters.map(t => ({ name: t.name, count: t.count, isTop: t.count === topCount }));
    const max = topCount;

    box.innerHTML = `
      <div class="highlight">
        <div class="highlight-label">Most visited theater</div>
        <div class="highlight-name">${topName}</div>
        <div class="highlight-detail">${topDetail}</div>
      </div>
      <div class="loc-list">
        ${rows.map(r => `
          <div class="loc-row" title="${escapeAttr(r.name)}: ${plural(r.count, 'movie')}">
            <div class="loc-name">${escapeHtml(r.name)}</div>
            <div class="loc-bar-line">
              <div class="loc-bar${r.isTop ? ' top' : ''}" style="width:${(r.count / max) * 85}%"></div>
              <span class="loc-count">${r.count}</span>
            </div>
          </div>`).join('')}
      </div>
      ${unset ? `<div class="hint" style="margin-top:14px;">${plural(unset, 'movie')} ${unset === 1 ? 'has' : 'have'} no location yet. Use Edit on a ticket stub to add one.</div>` : ''}
    `;
  }

  // The biggest theater a seat can be in: rows A-Z then AA-ZZ (how theaters name rows past Z), seats 1-60.
  // That's 3,120 seats, about five times the largest AMC auditorium, and keeps the heatmap quick to draw.
  const SEAT_ROW_RE = /^([A-Z])\1?$/;
  const MAX_SEAT = 60;
  const isSeatInRange = (row, number) => SEAT_ROW_RE.test(row) && Number.isInteger(number) && number >= 1 && number <= MAX_SEAT;
  // A=1 ... Z=26, then AA=27, BB=28 ... ZZ=52; 0 for anything else
  function rowToIndex(letters){
    if(!SEAT_ROW_RE.test(letters)) return 0;
    return (letters.charCodeAt(0) - 64) + (letters.length === 2 ? 26 : 0);
  }
  function indexToRow(n){
    const letter = String.fromCharCode(64 + ((n - 1) % 26) + 1);
    return n > 26 ? letter + letter : letter;
  }
  function seatLabel(m){ return m.seatRow && m.seatNumber ? `${m.seatRow}${m.seatNumber}` : ''; }

  // Seat counts per theater; each grid spans row A..furthest row and seat 1..highest seat logged there.
  // Seats saved before the size limit that fall outside it are counted in outOfRange instead of drawn.
  function computeSeatData(movies){
    const byTheater = new Map();
    let outOfRange = 0;
    movies.forEach(m => {
      const key = theaterKey(m.theater);
      if(!key || !seatLabel(m)) return;
      if(!isSeatInRange(m.seatRow, Number(m.seatNumber))){ outOfRange += 1; return; }
      const t = byTheater.get(key) || { key, name: '', seats: new Map(), total: 0, maxRow: 0, maxSeat: 0 };
      t.name = m.theater.trim();
      t.seats.set(seatLabel(m), (t.seats.get(seatLabel(m)) || 0) + 1);
      t.total += 1;
      t.maxRow = Math.max(t.maxRow, rowToIndex(m.seatRow));
      t.maxSeat = Math.max(t.maxSeat, Number(m.seatNumber));
      byTheater.set(key, t);
    });
    const theaters = [...byTheater.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
    theaters.outOfRange = outOfRange;
    return theaters;
  }

  function renderSeatMap(movies){
    const theaters = computeSeatData(movies);
    const picker = $('seatTheaterWrap');
    const box = $('seatMap');
    const n = theaters.outOfRange;
    const outOfRangeNote = n
      ? `<div class="hint hint-warn" style="margin-top:12px;">${plural(n, 'seat')} ${n === 1 ? 'isn\'t' : 'aren\'t'} shown because ${n === 1 ? 'it\'s' : 'they\'re'} outside rows A-Z, AA-ZZ and seats 1-${MAX_SEAT}. Use Edit on ${n === 1 ? 'that ticket stub' : 'those ticket stubs'} to fix the seat.</div>`
      : '';
    if(!theaters.length){
      picker.style.display = 'none';
      seatTheaterKey = null;
      box.innerHTML = '<div class="empty-state">Add the row and seat number from your ticket when you log a theater movie to see where you sit the most.</div>' + outOfRangeNote;
      return;
    }

    if(!theaters.some(t => t.key === seatTheaterKey)) seatTheaterKey = theaters[0].key;
    // Only offer the picker once there's more than one theater to switch between
    picker.style.display = theaters.length > 1 ? '' : 'none';

    const t = theaters.find(x => x.key === seatTheaterKey);
    $('seatTheaterName').textContent = t.name;
    const max = Math.max(...t.seats.values());
    const lastRow = indexToRow(t.maxRow);
    const labelEvery = t.maxSeat > 20 ? 5 : t.maxSeat > 12 ? 2 : 1; // keep seat numbers from colliding

    let cells = `<div></div><div class="seat-screen" style="grid-column:2 / span ${t.maxSeat};">Screen</div>`;
    for(let r = 1; r <= t.maxRow; r++){
      const row = indexToRow(r);
      cells += `<div class="seat-row-label">${row}</div>`;
      for(let s = 1; s <= t.maxSeat; s++){
        const count = t.seats.get(`${row}${s}`) || 0;
        const level = count ? Math.max(1, Math.ceil((count / max) * 4)) : 0;
        cells += `<div class="seat-cell" data-level="${level}" title="Seat ${row}${s}${count ? `: ${plural(count, 'movie')}` : ''}"></div>`;
      }
    }
    cells += '<div></div>';
    for(let s = 1; s <= t.maxSeat; s++){
      cells += `<div class="seat-num-label">${s === 1 || s % labelEvery === 0 ? s : ''}</div>`;
    }

    const topSeats = [...t.seats.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], undefined, { numeric: true }))
      .slice(0, 6);

    box.innerHTML = `
      <div class="seat-caption">${escapeHtml(t.name)} · ${plural(t.total, 'seat')} logged · rows A-${lastRow}, seats 1-${t.maxSeat}</div>
      <div class="seat-scroll">
        <div class="seat-grid" style="grid-template-columns:22px repeat(${t.maxSeat}, minmax(10px, 26px));">${cells}</div>
      </div>
      <div class="seat-legend">
        <span>Fewer</span><i data-level="1"></i><i data-level="2"></i><i data-level="3"></i><i data-level="4"></i><span>More</span>
        <span class="seat-legend-note">most: ${plural(max, 'movie')} in one seat</span>
      </div>
      <div class="seat-top">
        <div class="seat-top-label">${max > 1 ? 'Most-used seats' : 'Seats logged'}</div>
        ${topSeats.map(([label, count]) => `<span class="seat-chip"><strong>${label}</strong> ${plural(count, 'movie')}</span>`).join('')}
      </div>
      <div class="hint">Row A is the front. The grid grows as you log seats further back or further along a row.</div>
      ${outOfRangeNote}
    `;
  }
  function highlightMatch(text, query){
    const i = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;
    if(i < 0) return escapeHtml(text);
    return escapeHtml(text.slice(0, i)) + '<mark>' + escapeHtml(text.slice(i, i + query.length)) + '</mark>' + escapeHtml(text.slice(i + query.length));
  }

  // A styled pop-up list under a field, shared by the Theater box and the Seat Heatmap theater button.
  // getOptions(query) returns [{ value, label, html?, meta?, selected?, isNew? }]; onChoose(option) runs on a pick.
  function makeListPicker(trigger, list, getOptions, onChoose){
    const LIST_MAX = 264; // tallest the list gets, in px
    let options = [];
    let active = -1;
    let openedAt = 0;
    const isOpen = () => list.classList.contains('open');
    // Scroll inside the list only (scrollIntoView would also scroll the page)
    function reveal(el, center){
      const top = el.offsetTop, bottom = top + el.offsetHeight;
      if(center) list.scrollTop = top - (list.clientHeight - el.offsetHeight) / 2;
      else if(top < list.scrollTop) list.scrollTop = top;
      else if(bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
    }
    // Keep the list on screen: scroll the page just enough to show it (when asked), and cap its height
    // to the visible space, which shrinks when a phone keyboard opens
    function fit(scrollPage){
      if(!isOpen()) return;
      const vv = window.visualViewport;
      const viewTop = vv ? vv.offsetTop : 0;
      const viewBottom = Math.min(viewTop + (vv ? vv.height : window.innerHeight), tabbarTop()); // above the tab bar
      const t = trigger.getBoundingClientRect();
      let by = 0; // how far the page is about to move up
      if(scrollPage){
        const overflow = t.bottom + 4 + Math.min(list.scrollHeight, LIST_MAX) + 12 - viewBottom;
        const left = document.documentElement.scrollHeight - window.innerHeight - window.scrollY;
        by = Math.max(0, Math.min(overflow, t.top - viewTop - 8, left));
        if(by) window.scrollBy({ top: by, behavior: scrollSoftly() });
      }
      list.style.maxHeight = Math.max(88, Math.min(LIST_MAX, viewBottom - (t.bottom - by) - 16)) + 'px';
    }
    // The keyboard appears just after focus, so re-fit then; later resizes (toolbars, zoom) only adjust the height
    if(window.visualViewport) window.visualViewport.addEventListener('resize', () => fit(Date.now() - openedAt < 1000));
    function draw(){
      list.innerHTML = options.map((o, i) => `
        <div class="pick-item${i === active ? ' active' : ''}${o.selected ? ' selected' : ''}${o.isNew ? ' is-new' : ''}"
          role="option" id="${list.id}-${i}" data-index="${i}" aria-selected="${o.selected ? 'true' : 'false'}">
          <span class="pick-label">${o.html || escapeHtml(o.label)}</span>
          ${o.meta ? `<span class="pick-meta">${escapeHtml(o.meta)}</span>` : ''}
        </div>`).join('');
      if(active >= 0){
        trigger.setAttribute('aria-activedescendant', `${list.id}-${active}`);
        if(isOpen()) reveal(list.children[active]);
      } else {
        trigger.removeAttribute('aria-activedescendant');
      }
    }
    function open(query){
      options = getOptions(query);
      if(!options.length){ close(); return; }
      // A button opens like a native select, on the current choice; a text box starts with nothing highlighted
      // so Enter still saves the form
      active = trigger.tagName === 'BUTTON' ? options.findIndex(o => o.selected) : -1;
      draw();
      list.classList.add('open');
      trigger.setAttribute('aria-expanded', 'true');
      openedAt = Date.now();
      fit(true);
      const current = list.querySelector('.active') || list.querySelector('.selected');
      if(current) reveal(current, true);
    }
    function close(){
      list.classList.remove('open');
      trigger.setAttribute('aria-expanded', 'false');
      trigger.removeAttribute('aria-activedescendant');
      active = -1;
    }
    function choose(index){
      const option = options[index];
      close();
      if(option) onChoose(option);
    }
    list.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus in the field while picking
    list.addEventListener('click', (e) => {
      const item = e.target.closest('.pick-item');
      if(item) choose(Number(item.getAttribute('data-index')));
    });
    trigger.addEventListener('keydown', (e) => {
      if(e.key === 'ArrowDown' || e.key === 'ArrowUp'){
        e.preventDefault();
        if(!isOpen()){
          open(trigger.tagName === 'INPUT' ? trigger.value : '');
          if(options.length && active < 0){
            active = Math.max(0, options.findIndex(o => o.selected));
            draw();
          }
          return;
        }
        const step = e.key === 'ArrowDown' ? 1 : -1;
        active = active < 0 ? (step > 0 ? 0 : options.length - 1) : (active + step + options.length) % options.length;
        draw();
      } else if((e.key === 'Enter' || (e.key === ' ' && trigger.tagName === 'BUTTON')) && isOpen() && active >= 0){
        e.preventDefault(); // also tells the form's Enter-to-save handler this key was used
        choose(active);
      } else if(e.key === 'Escape' && isOpen()){
        e.preventDefault();
        close();
      } else if(e.key === 'Tab'){
        close();
      }
    });
    // Leaving the field (like Next on a phone keyboard) closes the list; picks keep focus via mousedown above
    trigger.addEventListener('blur', close);
    // The list's wrapper holds the field and its own buttons (like the clear x), so clicks there aren't "outside"
    // pointerdown too: iPhone Safari often sends no click to the page for taps on plain, non-button areas
    const root = list.parentElement;
    ['pointerdown', 'click'].forEach(type => document.addEventListener(type, (e) => {
      if(isOpen() && !root.contains(e.target)) close();
    }));
    return { open, close, isOpen };
  }

  // Theater box: saved theaters, most visited first, narrowed to what's typed, plus the typed name if it's new
  const theaterPicker = makeListPicker($('movieTheater'), $('theaterList'), (query) => {
    const typed = (query || '').trim().replace(/\s+/g, ' ');
    const key = theaterKey(typed);
    const current = theaterKey($('movieTheater').value);
    const theaters = computeLocationStats(loadMovies()).theaters;
    const options = theaters
      .filter(t => !key || t.key.includes(key))
      .map(t => ({ value: t.name, label: t.name, html: highlightMatch(t.name, typed), meta: plural(t.count, 'movie'), selected: t.key === current }));
    if(key && theaters.length && !theaters.some(t => t.key === key)){
      options.push({ value: typed, label: typed, isNew: true, html: `+ Add &ldquo;${escapeHtml(typed)}&rdquo; as a new theater` });
    }
    return options;
  }, (option) => {
    $('movieTheater').value = option.value;
  });
  $('movieTheater').addEventListener('focus', () => theaterPicker.open('')); // show every saved theater first
  $('movieTheater').addEventListener('click', () => { if(!theaterPicker.isOpen()) theaterPicker.open(''); });
  $('movieTheater').addEventListener('input', () => theaterPicker.open($('movieTheater').value));
  $('theaterClear').addEventListener('mousedown', (e) => e.preventDefault()); // keep focus in the box
  $('theaterClear').addEventListener('click', () => {
    $('movieTheater').value = '';
    $('movieTheater').focus();
    theaterPicker.open('');
  });

  // Seat Heatmap theater button: same list, showing how many seats were logged at each theater
  const seatPicker = makeListPicker($('seatTheater'), $('seatTheaterList'), () =>
    computeSeatData(loadMovies()).map(t => ({ value: t.key, label: t.name, meta: plural(t.total, 'seat'), selected: t.key === seatTheaterKey })),
    (option) => {
      seatTheaterKey = option.value;
      renderSeatMap(loadMovies());
      $('seatTheater').focus();
    });
  $('seatTheater').addEventListener('click', () => seatPicker.isOpen() ? seatPicker.close() : seatPicker.open());

  // Showtime picker: hour and minute grids plus AM/PM, writing "HH:MM" into the hidden #movieTime
  let timePm = true;        // AM/PM to use before an hour is picked; most showtimes are in the evening
  let draftMinute = null;   // a minute picked before any hour
  const timeIsOpen = () => $('timePanel').classList.contains('open');

  function timeParts(){
    const v = $('movieTime').value;
    if(!/^\d{2}:\d{2}$/.test(v)) return null;
    const h = Number(v.slice(0, 2));
    return { hour: h % 12 || 12, minute: Number(v.slice(3)), pm: h >= 12 };
  }
  function setShowtime(value){
    $('movieTime').value = value || '';
    $('movieTimeText').textContent = value ? fmtTime(value) : 'Pick a time';
    $('movieTimeText').classList.toggle('time-placeholder', !value);
    syncTimePanel();
  }
  function setTimeParts(hour, minute, pm){
    const h24 = (hour % 12) + (pm ? 12 : 0);
    setShowtime(`${String(h24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`);
  }
  const setPressed = (btn, on) => {
    btn.classList.toggle('selected', Boolean(on));
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  };
  function syncTimePanel(){
    const panel = $('timePanel');
    const p = timeParts();
    const minute = p ? p.minute : draftMinute;
    panel.querySelectorAll('[data-hour]').forEach(b => setPressed(b, p && Number(b.dataset.hour) === p.hour));
    panel.querySelectorAll('[data-minute]').forEach(b => setPressed(b, minute !== null && Number(b.dataset.minute) === minute));
    panel.querySelectorAll('[data-pm]').forEach(b => setPressed(b, (b.dataset.pm === '1') === (p ? p.pm : timePm)));
    panel.querySelectorAll('[data-usual]').forEach(b => setPressed(b, $('movieTime').value === b.dataset.usual));
  }
  function openTimePanel(){
    // Usual times: the 4 most frequent (ties go to the most recently used), shown in time-of-day order
    const stats = {};
    loadMovies().forEach(m => {
      if(!/^\d{2}:\d{2}$/.test(m.time || '')) return;
      const s = stats[m.time] || (stats[m.time] = { count: 0, last: '' });
      s.count += 1;
      const when = `${m.date || ''} ${m.time}`;
      if(when > s.last) s.last = when;
    });
    const usual = Object.keys(stats)
      .sort((a, b) => stats[b].count - stats[a].count || stats[b].last.localeCompare(stats[a].last))
      .slice(0, 4)
      .sort((a, b) => showtimeHour(a) - showtimeHour(b) || a.localeCompare(b));
    const p = timeParts();
    timePm = p ? p.pm : true;
    draftMinute = null;
    const panel = $('timePanel');
    panel.innerHTML = `
      ${usual.length ? `<div class="time-head" id="timeUsualHead">Your usual times</div>
        <div class="time-usual" role="group" aria-labelledby="timeUsualHead">${usual.map(t => `<button type="button" class="time-chip" data-usual="${t}">${fmtTime(t)}</button>`).join('')}</div>` : ''}
      <div class="time-head" id="timeHourHead">Hour</div>
      <div class="time-grid" role="group" aria-labelledby="timeHourHead">${[...Array(12)].map((_, i) => `<button type="button" class="time-chip" data-hour="${i + 1}">${i + 1}</button>`).join('')}</div>
      <div class="time-head" id="timeMinuteHead">Minute</div>
      <div class="time-grid" role="group" aria-labelledby="timeMinuteHead">${[...Array(12)].map((_, i) => `<button type="button" class="time-chip" data-minute="${i * 5}">:${String(i * 5).padStart(2, '0')}</button>`).join('')}</div>
      <div class="time-foot">
        <div class="time-ampm" role="group" aria-label="AM or PM">
          <button type="button" class="time-chip" data-pm="0">AM</button>
          <button type="button" class="time-chip" data-pm="1">PM</button>
        </div>
        <button type="button" class="time-clear" data-action="clear">Clear</button>
        <button type="button" class="time-done" data-action="done">Done</button>
      </div>`;
    panel.classList.add('open');
    $('movieTimeBtn').setAttribute('aria-expanded', 'true');
    syncTimePanel();
    panel.scrollIntoView({ block: 'nearest', behavior: scrollSoftly() });
    (panel.querySelector('[data-hour].selected') || panel.querySelector('[data-hour]')).focus({ preventScroll: true });
  }
  function closeTimePanel(returnFocus){
    if(!timeIsOpen()) return;
    $('timePanel').classList.remove('open');
    $('movieTimeBtn').setAttribute('aria-expanded', 'false');
    if(returnFocus) $('movieTimeBtn').focus();
  }
  $('movieTimeBtn').addEventListener('click', () => timeIsOpen() ? closeTimePanel(true) : openTimePanel());
  // The panel's buttons are only restyled, never re-drawn, while it is open, so a click's target stays in the page
  $('timePanel').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if(!btn) return;
    const p = timeParts();
    if(btn.dataset.usual){
      setShowtime(btn.dataset.usual);
      closeTimePanel(true);
    } else if(btn.dataset.hour){
      const minuteFirst = !p && draftMinute !== null;
      setTimeParts(Number(btn.dataset.hour), p ? p.minute : (draftMinute ?? 0), p ? p.pm : timePm);
      draftMinute = null;
      if(minuteFirst) closeTimePanel(true); // hour and minute are both picked now
    } else if(btn.dataset.minute){
      if(p){
        setTimeParts(p.hour, Number(btn.dataset.minute), p.pm);
        closeTimePanel(true);
      } else {
        draftMinute = Number(btn.dataset.minute);
        syncTimePanel();
      }
    } else if(btn.dataset.pm){
      const pm = btn.dataset.pm === '1';
      if(p) setTimeParts(p.hour, p.minute, pm);
      else { timePm = pm; syncTimePanel(); }
    } else if(btn.dataset.action === 'clear'){
      draftMinute = null;
      setShowtime('');
      closeTimePanel(true);
    } else if(btn.dataset.action === 'done'){
      closeTimePanel(true);
    }
  });
  [$('timePanel'), $('movieTimeBtn')].forEach(el => el.addEventListener('keydown', (e) => {
    if(e.key === 'Escape' && timeIsOpen()){ e.preventDefault(); closeTimePanel(true); }
  }));
  ['pointerdown', 'click'].forEach(type => document.addEventListener(type, (e) => {
    if(timeIsOpen() && !e.target.closest('#timePanel, #movieTimeBtn')) closeTimePanel(false);
  }));
  // Tabbing (or any focus move) to something outside closes it, so it never hides the focused field.
  // focusin rather than focusout: Safari doesn't focus buttons on tap, so chip taps never trigger this.
  document.addEventListener('focusin', (e) => {
    if(timeIsOpen() && !e.target.closest('#timePanel, #movieTimeBtn')) closeTimePanel(false);
  });
  setShowtime($('movieTime').value); // in case the browser restored the hidden field on a reload

  // Convenience fee picker: your usual fees and some common amounts as chips, or any other amount, written into
  // the hidden #movieFee as dollars ("1.99"), or left empty for no fee
  const FEE_COMMON = [1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 3];
  // (an older cached page has a plain number box instead: then only its value is set)
  const feeIsOpen = () => !!$('feePanel') && $('feePanel').classList.contains('open');
  const feeKey = (n) => (Math.round(Number(n) * 100) / 100).toFixed(2);
  function setFee(value){
    const n = Number(value);
    const v = value === '' || value === null || value === undefined || !isFinite(n) || n <= 0 ? '' : feeKey(n);
    $('movieFee').value = v;
    if(!$('movieFeeText')) return;
    $('movieFeeText').textContent = v ? fmtMoney(Number(v)) : 'Pick a fee';
    $('movieFeeText').classList.toggle('time-placeholder', !v);
    syncFeePanel();
  }
  function syncFeePanel(){
    const v = $('movieFee').value;
    if($('feePanel')) $('feePanel').querySelectorAll('[data-fee]').forEach(b => setPressed(b, v !== '' && b.dataset.fee === v));
  }
  function openFeePanel(){
    // Usual fees: the 4 you've logged most (ties go to the most recently used), cheapest first
    const stats = {};
    loadMovies().forEach(m => {
      if(!(Number(m.fee) > 0)) return;
      const k = feeKey(m.fee), s = stats[k] || (stats[k] = { count: 0, last: '' });
      s.count += 1;
      if((m.date || '') > s.last) s.last = m.date || '';
    });
    const usual = Object.keys(stats)
      .sort((a, b) => stats[b].count - stats[a].count || stats[b].last.localeCompare(stats[a].last))
      .slice(0, 4)
      .sort((a, b) => Number(a) - Number(b));
    const chip = (k) => `<button type="button" class="time-chip" data-fee="${k}">${fmtMoney(Number(k))}</button>`;
    const v = $('movieFee').value;
    const panel = $('feePanel');
    panel.innerHTML = `
      ${usual.length ? `<div class="time-head" id="feeUsualHead">Your usual fees</div>
        <div class="time-usual" role="group" aria-labelledby="feeUsualHead">${usual.map(chip).join('')}</div>` : ''}
      <div class="time-head" id="feeCommonHead">Common fees</div>
      <div class="time-grid fee-grid" role="group" aria-labelledby="feeCommonHead">${FEE_COMMON.map(n => chip(feeKey(n))).join('')}</div>
      <label class="time-head" for="feeOther">Other amount</label>
      <div class="fee-other">
        <span aria-hidden="true">$</span>
        <input type="number" id="feeOther" placeholder="0.00" step="0.01" min="0" inputmode="decimal" autocomplete="off"
          value="${v && !usual.includes(v) && !FEE_COMMON.map(feeKey).includes(v) ? v : ''}">
      </div>
      <div class="time-foot">
        <button type="button" class="time-clear" data-action="clear">No fee</button>
        <button type="button" class="time-done" data-action="done">Done</button>
      </div>`;
    panel.classList.add('open');
    $('movieFeeBtn').setAttribute('aria-expanded', 'true');
    syncFeePanel();
    panel.scrollIntoView({ block: 'nearest', behavior: scrollSoftly() });
    (panel.querySelector('[data-fee].selected') || panel.querySelector('[data-fee]')).focus({ preventScroll: true });
  }
  function closeFeePanel(returnFocus){
    if(!feeIsOpen()) return;
    $('feePanel').classList.remove('open');
    $('movieFeeBtn').setAttribute('aria-expanded', 'false');
    if(returnFocus) $('movieFeeBtn').focus();
  }
  if($('movieFeeBtn') && $('feePanel')){
    $('movieFeeBtn').addEventListener('click', () => feeIsOpen() ? closeFeePanel(true) : openFeePanel());
    $('feePanel').addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if(!btn) return;
      if(btn.dataset.fee){
        setFee(btn.dataset.fee);
        closeFeePanel(true);
      } else if(btn.dataset.action === 'clear'){
        setFee('');
        closeFeePanel(true);
      } else if(btn.dataset.action === 'done'){
        closeFeePanel(true);
      }
    });
    // Typing another amount sets it as you go; Enter or Done puts the panel away
    $('feePanel').addEventListener('input', (e) => {
      if(e.target.id !== 'feeOther') return;
      const n = parseFloat(e.target.value);
      setFee(n > 0 ? n : '');
    });
    $('feePanel').addEventListener('keydown', (e) => {
      if(e.target.id === 'feeOther' && e.key === 'Enter'){ e.preventDefault(); closeFeePanel(true); }
    });
    [$('feePanel'), $('movieFeeBtn')].forEach(el => el.addEventListener('keydown', (e) => {
      if(e.key === 'Escape' && feeIsOpen()){ e.preventDefault(); closeFeePanel(true); }
    }));
    ['pointerdown', 'click'].forEach(type => document.addEventListener(type, (e) => {
      if(feeIsOpen() && !e.target.closest('#feePanel, #movieFeeBtn')) closeFeePanel(false);
    }));
    document.addEventListener('focusin', (e) => {
      if(feeIsOpen() && !e.target.closest('#feePanel, #movieFeeBtn')) closeFeePanel(false);
    });
    setFee($('movieFee').value); // in case the browser restored the hidden field on a reload
  }

  // ===== Tabs: on a phone the page is split into Home, Savings, Stats and Stubs, with a tab bar at the bottom =====
  // Each tab keeps its own scroll position, and tapping the open tab again goes back to its top. A reload stays on
  // the same tab; a new visit starts on Home. Wider screens show every panel at once, and the bar never shows.
  const TAB_TITLES = { home: 'Home', savings: 'Savings', stats: 'Stats', stubs: 'Ticket Stubs' };
  const SS_TAB = 'alist_ledger_tab';
  const tabsOn = window.matchMedia('(max-width: 800px)');
  const tabScroll = {};
  let currentTab = 'home';
  function showTab(id, opts = {}){
    if(!TAB_TITLES[id]) id = 'home';
    const prev = currentTab, moving = tabsOn.matches && prev !== id;
    if(moving) tabScroll[prev] = window.scrollY;
    currentTab = id;
    document.body.dataset.activeTab = id;
    if(moving && id === 'stubs' && !tabScroll.stubs && !opts.keepScroll && !wall.shown()) drawStubsLater();
    document.querySelectorAll('[data-tab]').forEach(el => el.classList.toggle('tab-off', el.dataset.tab !== id));
    document.querySelectorAll('[data-tab-btn]').forEach(b => {
      if(b.dataset.tabBtn === id) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    if($('tabTitle')) $('tabTitle').textContent = TAB_TITLES[id];
    try { sessionStorage.setItem(SS_TAB, id); } catch(e){ /* the tab just won't survive a reload */ }
    placeLens(id, prev !== id && !opts.keepScroll);
    if(moving && !opts.keepScroll) window.scrollTo(0, tabScroll[id] || 0);
    if(moving){ slideTabIn(id, prev); rollTotals(); }
  }
  // The new tab comes in from the side the droplet is heading for. Only what is on the screen moves.
  function slideTabIn(id, prev){
    if(calmMotion()) return;
    const order = Object.keys(TAB_TITLES), x = order.indexOf(id) > order.indexOf(prev) ? 28 : -28;
    const parts = { home: '.marquee > *, #boxOfficePanel', stubs: '.stub, .wall, #stubsPanel .empty-state' }[id] || `[data-tab="${id}"]`;
    document.querySelectorAll(`.tab-head > *, ${parts}`).forEach(el => {
      if(!inSight(el.getBoundingClientRect())) return;
      el.animate([{ transform: `translateX(${x}px)` }, { transform: 'none' }], { duration: 340, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' });
      el.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 140, easing: 'ease-out' });
    });
  }
  // A long list opens at once: the stubs far below the screen are drawn a few at a time after the slide
  function drawStubsLater(first = 12){
    const later = [...$('stubList').querySelectorAll('.stub')].slice(first);
    later.forEach(stub => stub.classList.add('later'));
    const more = () => { later.splice(0, 6).forEach(stub => stub.classList.remove('later')); if(later.length) requestAnimationFrame(more); };
    setTimeout(more, 400);
  }
  let lensSkipClick = 0; // a drag already picked the tab, so the click that follows it is ignored
  document.querySelectorAll('[data-tab-btn]').forEach(b => b.addEventListener('click', () => {
    if(Date.now() < lensSkipClick) return;
    if(b.dataset.tabBtn !== currentTab) showTab(b.dataset.tabBtn);
    else window.scrollTo({ top: 0, behavior: calmMotion() ? 'auto' : 'smooth' });
  }));

  // The liquid glass droplet behind the open tab. It glides to a new tab with a little stretch, like a drop of
  // water. Touch the bar and it lifts out as clear glass under your finger; drag it along and let go on a tab.
  // (An older cached page has no droplet, and its bar works as plain buttons.)
  const tabLens = $('tabbar') ? $('tabbar').querySelector('.tab-lens') : null;
  const lensBtn = (id) => document.querySelector(`[data-tab-btn="${id}"]`);
  function setLens(x, w){
    tabLens.style.width = w + 'px';
    tabLens.style.transform = `translateX(${x}px)`;
  }
  function placeLens(id, glide){
    const b = tabLens && lensBtn(id);
    if(!b || !b.offsetWidth) return; // wide screens hide the bar
    const bar = $('tabbar');
    if(!glide) bar.classList.add('no-anim');
    const from = tabLens.getBoundingClientRect().left;
    setLens(b.offsetLeft, b.offsetWidth);
    if(!glide){ void tabLens.offsetWidth; bar.classList.remove('no-anim'); return; }
    const dist = Math.abs(b.getBoundingClientRect().left - from);
    if(dist > 2 && tabLens.animate && !calmMotion() && !bar.classList.contains('lifted')){
      const stretch = Math.min(1.32, 1 + dist / 500); // the farther it goes, the more it stretches on the way
      tabLens.animate([{ scale: '1 1' }, { scale: `${stretch} ${2 - stretch}`, offset: 0.35 }, { scale: '1 1' }], { duration: 520, easing: 'ease-out' });
    }
  }
  if(tabLens){
    const bar = $('tabbar');
    let press = null;
    const btns = () => [...bar.querySelectorAll('[data-tab-btn]')];
    // The tab whose middle is nearest a point across the bar
    const tabAt = (clientX) => btns().reduce((best, b) => {
      const r = b.getBoundingClientRect(), d = Math.abs(clientX - (r.left + r.width / 2));
      return !best || d < best.d ? { b, d } : best;
    }, null).b;
    function follow(clientX){
      const r = bar.getBoundingClientRect(), w = tabLens.offsetWidth, grown = w * 0.08; // lifted, it is 16% wider
      const x = Math.min(Math.max(clientX - r.left - w / 2, 4 + grown), r.width - w - 4 - grown);
      tabLens.style.transform = `translateX(${x}px)`;
      const over = tabAt(clientX);
      btns().forEach(b => b.classList.toggle('under-lens', b === over));
      if(press && over !== press.over){ press.over = over; if(press.dragging) tkHaptic(6); }
    }
    function letGo(pick){
      if(!press) return;
      const p = press;
      press = null;
      bar.classList.remove('lifted', 'dragging');
      btns().forEach(b => b.classList.remove('under-lens'));
      if(pick && p.dragging){
        lensSkipClick = Date.now() + 400;
        const id = p.over.dataset.tabBtn;
        if(id !== currentTab) showTab(id);
        else placeLens(id, true);
      } else placeLens(currentTab, true);
    }
    bar.addEventListener('pointerdown', (e) => {
      if(e.button > 0 || !e.isPrimary) return;
      press = { id: e.pointerId, x0: e.clientX, dragging: false, over: tabAt(e.clientX) };
      bar.classList.add('lifted');
      follow(e.clientX);
    });
    bar.addEventListener('pointermove', (e) => {
      if(!press || e.pointerId !== press.id) return;
      if(!press.dragging && Math.abs(e.clientX - press.x0) > 6){
        press.dragging = true;
        bar.classList.add('dragging');
        try { bar.setPointerCapture(e.pointerId); } catch(err){ /* it still follows while over the bar */ }
      }
      if(press.dragging) follow(e.clientX);
    });
    bar.addEventListener('pointerup', (e) => { if(press && e.pointerId === press.id) letGo(true); });
    bar.addEventListener('pointercancel', () => letGo(false));
    bar.addEventListener('lostpointercapture', (e) => { if(e.target === bar && press && press.dragging) letGo(true); }); // not a button's
    // Keep it under the open tab when the bar changes size (a phone turned sideways, or the bar appearing)
    if(window.ResizeObserver) new ResizeObserver(() => { if(!press) placeLens(currentTab, false); }).observe(bar);
  }
  // Where the tab bar starts on screen, so lists and panels can stay above it
  function tabbarTop(){
    const bar = $('tabbar');
    return bar && tabsOn.matches ? bar.getBoundingClientRect().top : Infinity;
  }
  let savedTab = null;
  try { savedTab = sessionStorage.getItem(SS_TAB); } catch(e){ /* start on Home */ }
  showTab(savedTab || 'home', { keepScroll: true });

  const MONTH_LABELS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];

  // Movies by Month, Savings by Month and When You Watch: hover a bar (or reach it with Tab) for a quick look,
  // click or tap it to pin the details under the chart. bars holds each bar's details by its data-key:
  // { label, phrase, movies } plus, for a bar about money, tipValue and tipLines for the hover tip and
  // headingHtml and noteHtml for the pinned details.
  const barCharts = {
    month: { selected: null, bars: new Map(), detailId: 'monthDetail' },
    savings: { selected: null, bars: new Map(), detailId: 'savingsDetail' },
    hour: { selected: null, bars: new Map(), detailId: 'hourDetail' }
  };
  const TIP_MAX = 6; // titles listed in a hover tip before "+ N more"
  const newestFirst = (list) => [...list].sort((a, b) => `${b.date || ''} ${b.time || ''}`.localeCompare(`${a.date || ''} ${a.time || ''}`));
  const fmtDay = (iso, withYear) => {
    const d = parseDate(iso);
    return d ? d.toLocaleDateString('en-US', withYear ? { month: 'short', day: 'numeric', year: 'numeric' } : { weekday: 'short', month: 'short', day: 'numeric' }) : '';
  };

  // One chart column. A column with movies is a button; the whole column, not just the bar, is its target.
  // share is the bar's part of the tallest one, 0 to 1; the CSS turns it into a height that leaves room for the count
  function barColumn(chart, key, count, share, barClass, axisLabel, labelClass, name, peak){
    const inner = `<div class="month-bar-count">${count || ''}</div>
        <div class="month-bar${barClass}"${count ? ` style="--share:${share}"` : ''}></div>
        <div class="month-bar-label${labelClass}">${axisLabel}</div>`;
    return count
      ? `<button type="button" class="month-bar-col bar-hit${peak ? ' peak' : ''}" data-chart="${chart}" data-key="${key}" aria-expanded="false"
          aria-controls="${barCharts[chart].detailId}" aria-label="${escapeAttr(`${name}: ${plural(count, 'movie')}`)}">${inner}</button>`
      : `<div class="month-bar-col">${inner}</div>`;
  }

  // Marks the chosen bar, dims the rest, and fills in (or hides) the list under the chart
  function applyBarSelection(name){
    const chart = barCharts[name];
    const bar = chart.selected !== null ? chart.bars.get(chart.selected) : null;
    if(!bar) chart.selected = null; // its movies were deleted, moved, or are in another year
    const buttons = document.querySelectorAll(`.bar-hit[data-chart="${name}"]`);
    buttons.forEach(b => {
      const on = b.dataset.key === chart.selected;
      b.classList.toggle('selected', on);
      b.setAttribute('aria-expanded', on ? 'true' : 'false');
    });
    if(buttons.length) buttons[0].parentElement.classList.toggle('has-selection', Boolean(bar));
    const box = $(chart.detailId);
    if(!box) return;
    if(!bar){
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    box.hidden = false;
    box.innerHTML = `
      <div class="bar-detail-head">
        <div class="bar-detail-heading">${bar.headingHtml || `<strong>${plural(bar.movies.length, 'movie')}</strong> ${escapeHtml(bar.phrase)}`}</div>
        <button type="button" class="bar-detail-close" data-close="${name}" aria-label="Close this list">&times;</button>
      </div>
      ${bar.noteHtml || ''}
      <ul class="bar-detail-list">${bar.movies.map(m => {
        const poster = m.posterPath ? `<img src="${TMDB_IMG}${m.posterPath}" alt="" loading="lazy">` : '<span class="bar-detail-noposter"></span>';
        const meta = [fmtDay(m.date, name === 'hour'), m.time ? fmtTime(m.time) : '', m.theater || ''].filter(Boolean).map(escapeHtml).join(' · ');
        return `<li>${poster}<div class="bar-detail-text">
          <div class="bar-detail-title">${escapeHtml(m.title || 'Untitled')}</div>
          ${meta ? `<div class="bar-detail-meta">${meta}</div>` : ''}
        </div></li>`;
      }).join('')}</ul>`;
  }
  function selectBar(name, key){
    const chart = barCharts[name];
    chart.selected = chart.selected === key ? null : key;
    hideBarTip();
    const box = $(chart.detailId);
    // The list opens under its chart, and what is below makes room for it
    glide(() => [...document.querySelectorAll('.panel'), ...(box ? box.parentElement.children : [])].filter(el => el !== box), () => applyBarSelection(name));
    if(!chart.selected || !box) return;
    [...box.children].forEach(el => comeIn(el));
    box.scrollIntoView({ block: 'nearest', behavior: scrollSoftly() }); // on a phone the list can open below the screen
  }

  // The hover tip: one for both charts, built with textContent since titles are user data
  const barTip = document.createElement('div');
  barTip.className = 'bar-tip';
  barTip.setAttribute('role', 'tooltip');
  barTip.hidden = true;
  document.body.appendChild(barTip);
  let tipFor = null;
  function showBarTip(btn){
    const chart = barCharts[btn.dataset.chart];
    const bar = chart && chart.bars.get(btn.dataset.key);
    if(!bar){ hideBarTip(); return; }
    tipFor = btn;
    barTip.textContent = '';
    const add = (parent, tag, cls, text) => {
      const el = document.createElement(tag);
      if(cls) el.className = cls;
      el.textContent = text;
      parent.appendChild(el);
    };
    add(barTip, 'div', 'bar-tip-value', bar.tipValue || plural(bar.movies.length, 'movie'));
    add(barTip, 'div', 'bar-tip-label', bar.label);
    const list = document.createElement('ul');
    list.className = 'bar-tip-list';
    if(bar.tipLines) bar.tipLines.forEach(line => add(list, 'li', '', line));
    else {
      bar.movies.slice(0, TIP_MAX).forEach(m => add(list, 'li', '', m.title || 'Untitled'));
      if(bar.movies.length > TIP_MAX) add(list, 'li', 'bar-tip-more', `+ ${bar.movies.length - TIP_MAX} more`);
    }
    barTip.appendChild(list);
    if(chart.selected !== btn.dataset.key) add(barTip, 'div', 'bar-tip-hint', bar.tipLines ? 'Click for details' : 'Click for the full list');
    barTip.hidden = false;
    // Centered over the column, above its count (or its top), kept on screen; under the column if there's no room above
    const col = btn.getBoundingClientRect();
    const countTop = (btn.querySelector('.month-bar-count') || btn).getBoundingClientRect().top;
    const w = barTip.offsetWidth, h = barTip.offsetHeight;
    const left = Math.max(8, Math.min(col.left + col.width / 2 - w / 2, window.innerWidth - w - 8));
    const top = countTop - h - 6 >= 8 ? countTop - h - 6 : col.bottom + 6;
    barTip.style.left = `${left}px`;
    barTip.style.top = `${top}px`;
  }
  function hideBarTip(){
    tipFor = null;
    barTip.hidden = true;
  }
  const isFocusVisible = (el) => { try { return el.matches(':focus-visible'); } catch(e){ return true; } };
  ['monthPanel', 'savingsPanel', 'showtimeStats'].forEach(id => {
    const root = $(id);
    if(!root) return; // an older cached page without this panel's id
    // Mouse and pen only: a tap on a phone pins the list instead
    root.addEventListener('pointerover', (e) => {
      const btn = e.target.closest('.bar-hit');
      if(btn && btn !== tipFor && (e.pointerType === 'mouse' || e.pointerType === 'pen')) showBarTip(btn);
    });
    root.addEventListener('pointerout', (e) => {
      if(tipFor && e.target.closest('.bar-hit') === tipFor && !tipFor.contains(e.relatedTarget)) hideBarTip();
    });
    root.addEventListener('focusin', (e) => {
      const btn = e.target.closest('.bar-hit');
      if(btn && isFocusVisible(btn)) showBarTip(btn);
    });
    root.addEventListener('focusout', (e) => { if(e.target === tipFor) hideBarTip(); });
    root.addEventListener('click', (e) => {
      const close = e.target.closest('[data-close]');
      if(close){
        const name = close.dataset.close;
        const key = barCharts[name].selected;
        selectBar(name, key);
        const btn = document.querySelector(`.bar-hit[data-chart="${name}"][data-key="${key}"]`);
        if(btn) btn.focus({ preventScroll: true });
        return;
      }
      const btn = e.target.closest('.bar-hit');
      if(btn) selectBar(btn.dataset.chart, btn.dataset.key);
    });
    root.addEventListener('keydown', (e) => {
      if(e.key !== 'Escape') return;
      hideBarTip();
      const name = Object.keys(barCharts).find(n => barCharts[n].selected !== null && root.contains(document.querySelector(`.bar-hit[data-chart="${n}"]`)));
      if(!name) return;
      const key = barCharts[name].selected;
      selectBar(name, key);
      const btn = document.querySelector(`.bar-hit[data-chart="${name}"][data-key="${key}"]`);
      if(btn) btn.focus({ preventScroll: true });
    });
  });
  window.addEventListener('scroll', () => { if(tipFor) hideBarTip(); }, { passive: true });

  // A chart that changes, to another year or after a new movie, keeps its bars: each grows or sinks from the height
  // it had, and one that crosses the zero line starts from it
  function morphBars(chart, draw){
    const shapes = () => {
      const top = chart.getBoundingClientRect().top, zero = chart.querySelector('.sv-zero');
      return { zero: zero ? zero.getBoundingClientRect().top - top : 0, bars: [...chart.querySelectorAll('.month-bar-col')].map(col => {
        const bar = col.querySelector('.month-bar, .sv-bar');
        return bar && { bar, h: bar.getBoundingClientRect().height, down: bar.classList.contains('loss') };
      }) };
    };
    const old = !calmMotion() && inSight(chart.getBoundingClientRect()) ? shapes() : null;
    draw();
    if(!old || !old.bars.length) return;
    const now = shapes(), dy = old.zero - now.zero;
    let changed = false;
    now.bars.forEach((b, i) => {
      const was = old.bars[i];
      if(!b || !b.h) return;
      const k = was && was.down === b.down ? was.h / b.h : 0;
      if(Math.abs(k - 1) < 0.01 && Math.abs(dy) < 1) return;
      changed = true;
      const x = b.bar.classList.contains('sv-bar') ? 'translateX(-50%) ' : '', r = `4px ${k > 0.05 ? (4 / k).toFixed(2) : 80}px`;
      const round = b.down ? { borderBottomLeftRadius: r, borderBottomRightRadius: r } : { borderTopLeftRadius: r, borderTopRightRadius: r };
      b.bar.animate([{ transform: `${x}translateY(${dy}px) scaleY(${k})`, ...round }, { transform: `${x}translateY(0) scaleY(1)` }], { duration: 380, easing: SETTLE });
    });
    if(changed) chart.querySelectorAll('.month-bar-count, .sv-val').forEach(el => el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, delay: 160, fill: 'backwards' }));
  }

  let selectedYear = null; // currently displayed year in the month chart
  let pickedYear = null;   // the year chosen with the arrows; without one the newest year shows, also when it changes

  function computeYearData(movies){
    const byYear = {};
    const lists = {}; // year -> 12 arrays of that month's movies
    movies.forEach(m => {
      const d = parseDate(m.date);
      if(!d) return;
      const year = d.getFullYear(), monthIndex = d.getMonth();
      if(!byYear[year]){
        byYear[year] = new Array(12).fill(0);
        lists[year] = [...Array(12)].map(() => []);
      }
      byYear[year][monthIndex] += 1;
      lists[year][monthIndex].push(m);
    });
    const years = Object.keys(byYear).map(Number).sort((a, b) => b - a); // most recent first
    return { byYear, years, lists };
  }

  function renderMonthChart(movies){ morphBars($('monthChart'), () => drawMonthChart(movies)); }
  function drawMonthChart(movies){
    const { byYear, years, lists } = computeYearData(movies);
    const nav = $('yearNav');
    barCharts.month.bars = new Map();

    if(years.length === 0){
      $('monthChart').innerHTML = '<div class="empty-state">No dated movies logged yet. Add a "date seen" to see this chart.</div>';
      $('yearLabel').textContent = '—';
      nav.style.display = 'none';
      selectedYear = null;
      applyBarSelection('month');
      return;
    }

    selectedYear = years.includes(pickedYear) ? pickedYear : years[0]; // default to most recent year with data
    const idx = years.indexOf(selectedYear);
    const counts = byYear[selectedYear];
    const total = counts.reduce((s, c) => s + c, 0);
    const max = Math.max(...counts, 1);

    $('monthChart').innerHTML = counts.map((c, i) => {
      const key = `${selectedYear}-${String(i + 1).padStart(2, '0')}`;
      const name = `${MONTH_NAMES[i]} ${selectedYear}`;
      if(c) barCharts.month.bars.set(key, { label: name, phrase: `in ${name}`, movies: newestFirst(lists[selectedYear][i]) });
      return barColumn('month', key, c, c / max, c === max ? '' : ' muted', MONTH_LABELS[i], '', name, c === max);
    }).join('');
    applyBarSelection('month');

    $('yearLabel').textContent = `${selectedYear} · ${total} movie${total === 1 ? '' : 's'}`;

    // Only show the arrows at all once there's more than one year of data to switch between
    nav.style.display = years.length > 1 ? 'flex' : 'none';
    $('yearPrevBtn').disabled = idx >= years.length - 1; // already at the oldest year
    $('yearNextBtn').disabled = idx <= 0; // already at the newest year
  }

  $('yearPrevBtn').addEventListener('click', () => {
    const { years } = computeYearData(loadMovies());
    const idx = years.indexOf(selectedYear);
    if(idx < years.length - 1){
      pickedYear = years[idx + 1];
      renderMonthChart(loadMovies());
    }
  });
  $('yearNextBtn').addEventListener('click', () => {
    const { years } = computeYearData(loadMovies());
    const idx = years.indexOf(selectedYear);
    if(idx > 0){
      pickedYear = idx > 1 ? years[idx - 1] : null;
      renderMonthChart(loadMovies());
    }
  });

  // Savings by Month: each month's ticket value minus the membership bills dated in it.
  // Bars above the zero line are months you came out ahead, below it months the membership cost more.
  let savingsYear = null; // year shown in the savings chart
  let pickedSavingsYear = null; // like pickedYear
  const signedMoney = (n) => `${n > 0 ? '+' : n < 0 ? '-' : ''}${fmtMoney(Math.abs(n))}`;
  const signedWhole = (n) => `${n > 0 ? '+' : n < 0 ? '-' : ''}$${Math.round(Math.abs(n)).toLocaleString('en-US')}`;

  // Every membership bill so far, by month: 'YYYY-MM' -> { count, cost }
  function billsByMonth(periods){
    const months = new Map();
    periods.forEach(p => {
      billDates(p).forEach(d => {
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        const b = months.get(key) || { count: 0, cost: 0 };
        b.count += 1;
        b.cost += parseFloat(p.price) || 0;
        months.set(key, b);
      });
    });
    return months;
  }

  function computeSavings(movies, periods, year){
    const bills = billsByMonth(periods);
    const tickets = new Map(); // 'YYYY-MM' -> { value, movies }
    movies.forEach(m => {
      if(!parseDate(m.date)) return;
      const key = m.date.slice(0, 7);
      const t = tickets.get(key) || { value: 0, movies: [] };
      t.value += Number(m.price || 0) + Number(m.fee || 0);
      t.movies.push(m);
      tickets.set(key, t);
    });
    const years = [...new Set([...bills.keys(), ...tickets.keys()].map(k => Number(k.slice(0, 4))))].sort((a, b) => b - a);
    if(year === null || !years.includes(year)) year = years[0] ?? null;
    let running = 0;
    const months = MONTH_NAMES.map((name, i) => {
      const key = `${year}-${String(i + 1).padStart(2, '0')}`;
      const t = tickets.get(key) || { value: 0, movies: [] };
      const b = bills.get(key) || { count: 0, cost: 0 };
      const net = toCents(t.value - b.cost);
      running = toCents(running + net);
      return { i, key, name: `${name} ${year}`, tickets: t.value, movies: t.movies, bills: b.cost, billCount: b.count,
        net, running, hasData: t.movies.length > 0 || b.count > 0 };
    });
    return { years, year, months };
  }

  function renderSavingsChart(movies, periods){ if($('savingsChart')) morphBars($('savingsChart'), () => drawSavingsChart(movies, periods)); }
  function drawSavingsChart(movies, periods){
    const box = $('savingsChart');
    const { years, year, months } = computeSavings(movies, periods, pickedSavingsYear);
    savingsYear = year;
    barCharts.savings.bars = new Map();
    const nav = $('savingsNav');
    if(!years.length){
      $('savingsSummary').innerHTML = '';
      box.innerHTML = '<div class="empty-state">Log a movie or add a billing period to see how much you save each month.</div>';
      box.style.height = '';
      nav.style.display = 'none';
      applyBarSelection('savings');
      return;
    }

    const active = months.filter(m => m.hasData);
    const total = toCents(active.reduce((s, m) => s + m.net, 0));
    const ahead = active.filter(m => m.net > 0).length;
    const behind = active.filter(m => m.net < 0).length;
    const best = active.reduce((b, m) => !b || m.net > b.net ? m : b, null);
    const worst = active.reduce((w, m) => !w || m.net < w.net ? m : w, null);
    const billed = months.some(m => m.billCount);
    $('savingsSummary').innerHTML = `
      <div class="highlight">
        <div class="highlight-label">${year} net</div>
        <div class="highlight-name">${signedMoney(total)}</div>
        <div class="highlight-detail">${plural(ahead, 'month')} ahead · ${behind} behind${best && best.net > 0 ? ` · best: ${MONTH_NAMES[best.i]}, ${signedMoney(best.net)}` : ''}</div>
      </div>`;

    // One scale for both directions: the zero line sits where the tallest gain and the deepest loss meet
    const PLOT = 140, TOP = 20, BOTTOM = 20, AXIS = 24;
    const height = TOP + PLOT + BOTTOM + AXIS;
    const maxGain = Math.max(0, ...active.map(m => m.net));
    const maxLoss = Math.max(0, ...active.map(m => -m.net));
    const span = maxGain + maxLoss || 1;
    const zeroY = TOP + (maxGain + maxLoss ? PLOT * maxGain / span : PLOT / 2);
    const now = new Date();
    box.style.height = `${height}px`;
    box.innerHTML = `<div class="sv-zero" style="top:${zeroY}px" aria-hidden="true"></div>` + months.map(m => {
      const future = year > now.getFullYear() || (year === now.getFullYear() && m.i > now.getMonth());
      const label = `<span class="month-bar-label sv-label${future && !m.hasData ? ' future' : ''}">${MONTH_LABELS[m.i]}</span>`;
      if(!m.hasData) return `<div class="month-bar-col sv-col">${label}</div>`;
      const h = m.net ? Math.max(3, PLOT * Math.abs(m.net) / span) : 2;
      const up = m.net >= 0;
      const place = (offset) => up ? `bottom:${height - zeroY + offset}px` : `top:${zeroY + offset}px`;
      // Only the best and worst months get a number on the chart; every month's is in its tip
      const tagged = (m === best && m.net > 0) || (m === worst && m.net < 0);
      barCharts.savings.bars.set(m.key, {
        label: m.name,
        movies: newestFirst(m.movies),
        tipValue: signedMoney(m.net),
        tipLines: [
          `Tickets ${fmtMoney(m.tickets)} · ${plural(m.movies.length, 'movie')}`,
          m.billCount ? `Membership -${fmtMoney(m.bills)}${m.billCount > 1 ? ` · ${m.billCount} bills` : ''}` : 'No membership bill',
          `${year} so far ${signedMoney(m.running)}`
        ],
        headingHtml: `<strong>${signedMoney(m.net)}</strong> in ${m.name}`,
        noteHtml: `<dl class="sv-breakdown">
          <div><dt>Tickets</dt><dd>${fmtMoney(m.tickets)} · ${plural(m.movies.length, 'movie')}</dd></div>
          <div><dt>Membership</dt><dd>${m.billCount ? `-${fmtMoney(m.bills)} · ${plural(m.billCount, 'bill')}` : 'No bill this month'}</dd></div>
          <div><dt>${year} so far</dt><dd>${signedMoney(m.running)}</dd></div>
        </dl>`
      });
      return `<button type="button" class="month-bar-col sv-col bar-hit" data-chart="savings" data-key="${m.key}" aria-expanded="false"
          aria-controls="savingsDetail" aria-label="${escapeAttr(`${m.name}: ${signedMoney(m.net)}`)}">
        ${tagged ? `<span class="sv-val" style="${place(h + 3)}">${signedWhole(m.net)}</span>` : ''}
        <span class="sv-bar ${m.net > 0 ? 'gain' : m.net < 0 ? 'loss' : 'even'}" style="${place(0)}; height:${h}px"></span>
        ${label}
      </button>`;
    }).join('');
    applyBarSelection('savings');
    $('savingsHint').textContent = billed ? '' : `No membership bills in ${year}. Add your billing periods under Subscription Details to subtract them.`;

    $('savingsYearLabel').textContent = year;
    const idx = years.indexOf(year);
    nav.style.display = years.length > 1 ? 'flex' : 'none';
    $('savingsPrevBtn').disabled = idx >= years.length - 1;
    $('savingsNextBtn').disabled = idx <= 0;
  }
  [['savingsPrevBtn', 1], ['savingsNextBtn', -1]].forEach(([id, step]) => {
    if(!$(id)) return;
    $(id).addEventListener('click', () => {
      const { years } = computeSavings(loadMovies(), loadSub().periods, savingsYear);
      const next = years[years.indexOf(savingsYear) + step];
      if(next === undefined) return;
      pickedSavingsYear = next === years[0] ? null : next;
      renderSavingsChart(loadMovies(), loadSub().periods);
    });
  });

  // Showtimes before 5 AM count toward the night before, so a 12:30 AM show sits after 11 PM
  const DAY_START_HOUR = 5;
  const TIME_SLOTS = [
    { name: 'Morning', range: 'before 12 PM', until: 12 },
    { name: 'Afternoon', range: '12-5 PM', until: 17 },
    { name: 'Evening', range: '5-9 PM', until: 21 },
    { name: 'Late night', range: '9 PM and later', until: 24 + DAY_START_HOUR }
  ];

  function showtimeHour(time){
    if(!/^\d{2}:\d{2}/.test(time || '')) return null;
    const h = Number(time.slice(0, 2));
    return h < DAY_START_HOUR ? h + 24 : h;
  }
  function fmtHour(h){
    const hh = h % 24;
    return `${hh % 12 || 12} ${hh < 12 ? 'AM' : 'PM'}`;
  }
  // "7 and 8 PM", or "11 AM and 12 PM" when the hour crosses noon or midnight
  function fmtHourSpan(h){
    const [startNum, startPeriod] = fmtHour(h).split(' ');
    const end = fmtHour(h + 1);
    return end.endsWith(startPeriod) ? `${startNum} and ${end}` : `${fmtHour(h)} and ${end}`;
  }

  function renderShowtimeStats(movies){
    const box = $('showtimeStats');
    const hours = movies.map(m => showtimeHour(m.time)).filter(h => h !== null);
    if(!hours.length){
      box.innerHTML = movies.length
        ? '<div class="empty-state">None of your movies have a showtime yet. Use Edit on a ticket stub to add one.</div>'
        : '<div class="empty-state">Add a showtime when you log a movie to see what time you like to watch.</div>';
      barCharts.hour.selected = null;
      return;
    }

    const counts = {};
    hours.forEach(h => { counts[h] = (counts[h] || 0) + 1; });
    const byHour = {};
    movies.forEach(m => {
      const h = showtimeHour(m.time);
      if(h !== null) (byHour[h] = byHour[h] || []).push(m);
    });
    const slotCounts = TIME_SLOTS.map(() => 0);
    hours.forEach(h => { slotCounts[TIME_SLOTS.findIndex(s => h < s.until)] += 1; });

    const topSlotCount = Math.max(...slotCounts);
    const topSlots = TIME_SLOTS.filter((s, i) => slotCounts[i] === topSlotCount);
    const peakCount = Math.max(...Object.values(counts));
    const peakHours = Object.keys(counts).map(Number).filter(h => counts[h] === peakCount);

    const favorite = topSlots.length > 2 ? 'No favorite yet' : topSlots.map(s => s.name).join(' & ');
    const details = [topSlots.length === 1
      ? `${topSlotCount} of ${plural(hours.length, 'showtime')} ${topSlotCount === 1 ? 'is' : 'are'} ${topSlots[0].range}`
      : `${plural(topSlotCount, 'showtime')} each`];
    if(peakHours.length === 1 && peakCount > 1) details.push(`most often between ${fmtHourSpan(peakHours[0])}`);

    // Always cover 10 AM to 11 PM so the axis stays put, stretching for earlier or later shows
    const first = Math.min(10, ...hours);
    const last = Math.max(23, ...hours);
    barCharts.hour.bars = new Map();
    let cols = '';
    for(let h = first; h <= last; h++){
      const c = counts[h] || 0;
      const hh = h % 24;
      const name = `Between ${fmtHourSpan(h)}`;
      if(c) barCharts.hour.bars.set(String(h), { label: name, phrase: `between ${fmtHourSpan(h)}`, movies: newestFirst(byHour[h]) });
      cols += barColumn('hour', h, c, c / peakCount, c === peakCount ? '' : ' muted', `${hh % 12 || 12}${hh < 12 ? 'a' : 'p'}`, (h - first) % 2 ? ' alt' : '', name, c === peakCount);
    }

    const missing = movies.length - hours.length;
    box.innerHTML = `
      <div class="highlight">
        <div class="highlight-label">Favorite time to watch</div>
        <div class="highlight-name">${favorite}</div>
        <div class="highlight-detail">${details.join(' · ')}</div>
      </div>
      <div class="month-chart hour-chart">${cols}</div>
      <div id="hourDetail" class="bar-detail" hidden></div>
      <div class="time-slots">
        ${TIME_SLOTS.map((s, i) => `
          <div class="time-slot${slotCounts[i] === topSlotCount ? ' top' : ''}">
            <span class="num">${slotCounts[i]}</span>
            <span class="lbl">${s.name}</span>
            <span class="range">${s.range}</span>
          </div>`).join('')}
      </div>
      ${missing ? `<div class="hint" style="margin-top:14px;">${plural(missing, 'movie')} ${missing === 1 ? 'has' : 'have'} no showtime yet. Use Edit on a ticket stub to add one.</div>` : ''}
    `;
    applyBarSelection('hour');
  }

  // Money animation around the total: green and rising when ahead, red and falling when behind.
  // The chart line redraws whenever the total changes, like a stock tick.
  let shownTrend = null;
  function showTrend(trend, net){
    const wrap = $('headlineWrap');
    const key = `${trend} ${net.toFixed(2)}`;
    if(!wrap || key === shownTrend) return;
    shownTrend = key;
    $('headlineNumber').classList.toggle('gain', trend === 'up');
    wrap.setAttribute('data-trend', 'none');
    void wrap.offsetWidth; // let the browser see the reset, so the draw-in animation starts over
    wrap.setAttribute('data-trend', trend);
  }

  function render(){
    const movies = loadMovies();
    const sub = loadSub();
    replay.reset(movies);

    const { tickets: ticketValue, paid: subCost, net, minutes: totalMinutes } = totalsOf(movies, sub.periods);
    const moviesMissingRuntime = movies.filter(m => !m.runtime).length;

    const total = (id, value, text) => setTotal($(id), value, (v) => { $(id).textContent = text(v); });
    total('statMovies', movies.length, Math.round);
    total('statHours', totalMinutes, (v) => fmtHours(Math.round(v)));
    $('statHours').title = moviesMissingRuntime
      ? `${moviesMissingRuntime} logged movie(s) have no runtime data (not matched to a TMDB title), so this is a minimum.`
      : '';
    total('statTicketValue', ticketValue, fmtMoney);
    total('statSubCost', subCost, fmtMoney);
    renderMonthChart(movies);
    renderSavingsChart(movies, sub.periods);
    renderShowtimeStats(movies);
    renderLocationStats(movies);
    renderSeatMap(movies);

    const headline = $('headlineNumber');
    const headlineSub = $('headlineSub');
    const headlineCalc = $('headlineCalc');
    const headlineKick = $('headlineKick'); // not on a page from before the cinema style
    const calc = `${fmtMoney(ticketValue)} tickets \u2212 ${fmtMoney(subCost)} membership`;
    let kick;
    if(movies.length === 0){
      kick = 'Your savings';
      headlineSub.textContent = 'log a movie to get started';
      headlineCalc.textContent = '';
    } else if(net >= 0){
      kick = 'You have saved';
      headlineSub.textContent = headlineKick ? 'vs. paying per ticket' : 'saved vs. paying per ticket';
      headlineCalc.textContent = calc;
    } else {
      kick = 'You are behind';
      // How many more movies at your average ticket price would cover the gap
      // (counted in whole cents, so a gap of exactly one ticket is one movie)
      const ticketCents = Math.round(ticketValue * 100);
      const toGo = ticketCents > 0 ? Math.ceil(Math.round(-net * 100) * movies.length / ticketCents) : 0;
      const ask = toGo ? `${plural(toGo, 'more movie')} to break even` : 'watch a few more to catch up';
      headlineSub.textContent = headlineKick ? ask : `behind, ${ask}`;
      headlineCalc.textContent = calc;
    }
    if(headlineKick) headlineKick.textContent = kick;
    // Rolling past zero, the number turns from orange to white on the way
    const headlineText = (v) => movies.length === 0 ? '$0' : signed(v);
    setTotal(headline, net, (v) => {
      const text = headlineText(toCents(v));
      headline.textContent = text;
      headline.classList.toggle('negative', toCents(v) < 0);
      headline.style.setProperty('--len', Math.max(text.length, headlineText(net).length)); // the CSS sizes the number to fit the screen
    }, () => showTrend(movies.length === 0 ? 'none' : (net >= 0 ? 'up' : 'down'), net));

    document.title = movies.length && net >= 0 ? `${fmtMoney(net)} saved | AMC Savings` : 'AMC Savings';
    renderWrappedButton(movies);

    // Render stubs, newest first
    const list = $('stubList');
    if(movies.length === 0){
      list.innerHTML = '<div class="empty-state">No movies logged yet. Add your first ticket stub in the Box Office Window.</div>';
      wall.draw([]);
      return;
    }
    const sorted = newestFirst(movies);
    // A poster without a picture is tinted by the time of day, in the colors Wrapped uses for it
    const tints = { Morning: ['#FF4D1F', '#FFB020', '#FFF59A'], Afternoon: ['#FF4D1F', '#FFB020', '#FFF59A'],
      Evening: ['#7B3DFF', '#FF3DB4', '#FFA27A'], 'Late night': ['#4B2BFF', '#B44DFF', '#FF8BF0'] };
    const thisYear = new Date().getFullYear();
    const stubDate = (iso) => {
      const d = parseDate(iso);
      if(!d) return '';
      return `${MONTH_LABELS[d.getMonth()]} ${d.getDate()}${d.getFullYear() === thisYear ? '' : `, ${d.getFullYear()}`}`;
    };
    const htmls = sorted.map(m => {
      const title = m.title || 'Untitled';
      const hour = showtimeHour(m.time);
      const tint = hour === null ? null : tints[TIME_SLOTS.find(s => hour < s.until).name];
      const tintStyle = tint ? ` style="--p1:${tint[0]}; --p2:${tint[1]}; --p3:${tint[2]}"` : '';
      const picture = m.posterPath ? `<img src="${TMDB_IMG}${m.posterPath}" alt="" loading="lazy">` : '';
      const metaBits = [];
      if(m.runtime) metaBits.push(`${m.runtime} min`);
      if(m.rating) metaBits.push(`\u2605 ${Number(m.rating).toFixed(1)}`);
      if(m.director) metaBits.push(`Dir. ${m.director}`);
      if(m.genres && m.genres.length) metaBits.push(m.genres.join(', '));
      const meta = escapeHtml(metaBits.join(' \u00B7 '));
      const amount = fmtMoney(Number(m.price || 0) + Number(m.fee || 0)); // its length sizes it, so a long one fits the stub
      const fields = [['Date', stubDate(m.date) || 'No date'], ['Time', m.time ? fmtTime(m.time) : ''], ['Seat', seatLabel(m)]]
        .filter(f => f[1]).map(([k, v]) => `<div><dt>${k}</dt><dd>${escapeHtml(v)}</dd></div>`).join('');
      return `
      <div class="stub" data-id="${m.id}">
        <div class="stub-main">
          <div class="stub-poster"${tintStyle} aria-hidden="true"><span>${escapeHtml(title)}</span>${picture}</div>
          <div class="stub-info">
            <div class="stub-title">${escapeHtml(title)}</div>
            ${m.theater ? `<div class="stub-where">${escapeHtml(m.theater)}</div>` : ''}
            ${meta ? `<div class="stub-meta" title="${escapeAttr(metaBits.join(' \u00B7 '))}">${meta}</div>` : ''}
            <dl class="stub-fields">${fields}</dl>
          </div>
        </div>
        <div class="stub-amount">
          <span class="stub-admit">Admit one</span>
          <span class="val" style="--len:${amount.length}">${amount}</span>
          ${m.fee ? `<span class="stub-fee-note">incl. ${fmtMoney(Number(m.fee))} fee</span>` : ''}
          <span class="stub-barcode" aria-hidden="true"></span>
          <div class="stub-actions">
            <button type="button" class="stub-edit" data-edit="${m.id}" aria-label="${escapeAttr(`Edit ${title}`)}" title="Edit"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.5 4.5l4 4-11 11h-4v-4z"/><path d="M13 7l4 4"/></svg></button>
            <button type="button" class="stub-del" data-del="${m.id}" aria-label="${escapeAttr(`Remove ${title}`)}" title="Remove"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4l.8-12M10 11v6M14 11v6"/></svg></button>
          </div>
        </div>
      </div>
    `;
    });
    // A stub that has not changed stays in the page: laying out 100 of them again takes a noticeable moment
    const kept = [], fresh = document.createElement('div');
    [...list.children].forEach(el => {
      const i = htmls.indexOf(el.drawnFrom, kept.length); // below the last one kept, so the order stays right
      if(i < 0) el.remove();
      else kept[i] = el;
    });
    fresh.innerHTML = htmls.filter((html, i) => !kept[i]).join('');
    // No connection: the tinted stand-in shows instead of a broken picture, and the next redraw tries again
    fresh.querySelectorAll('.stub-poster img').forEach(img => img.addEventListener('error', () => { img.closest('.stub').drawnFrom = ''; img.remove(); }));

    fresh.querySelectorAll('[data-edit]').forEach(btn => {
      btn.addEventListener('click', () => startEdit(btn.getAttribute('data-edit')));
    });
    fresh.querySelectorAll('[data-del]').forEach(btn => {
      btn.addEventListener('click', () => {
        const stub = btn.closest('.stub'), place = [...list.children].indexOf(stub);
        if(!removeMovie(btn.getAttribute('data-del'))) return;
        // A keyboard or VoiceOver goes on from the stub that took its place
        const next = list.children[Math.min(place, list.children.length - 1)];
        (next.querySelector('[data-del]') || undoToast.querySelector('button')).focus({ preventScroll: true });
      });
    });

    htmls.forEach((html, i) => {
      if(kept[i]) return;
      fresh.firstElementChild.drawnFrom = html;
      list.insertBefore(fresh.firstElementChild, list.children[i]);
    });
    wall.draw(sorted);
    markEditing();
  }

  const stubsShown = () => [...$('stubList').children];
  const stubOf = (id) => stubsShown().find(el => el.dataset.id === String(id));
  // Draws again after a stub came or went, and lets the others slide to their new places, as stubs or on the wall
  const redrawStubs = () => wall.shown() ? wall.regroup(render) : glide(stubsShown, render);

  // From a stub, or from the ticket of an opened poster
  function removeMovie(id){
    const movies = loadMovies();
    const index = movies.findIndex(m => String(m.id) === String(id));
    if(index < 0) return false;
    const [removed] = movies.splice(index, 1);
    saveMovies(movies);
    goOut(stubOf(id), 40);
    if(String(id) === String(editingId)){
      resetMovieForm();
      exitEdit();
    }
    redrawStubs();
    offerUndo(removed, index);
    return true;
  }

  // Remove takes one tap, so for a few seconds it can be taken back
  const undoToast = document.createElement('div');
  undoToast.className = 'undo-toast';
  undoToast.setAttribute('role', 'status');
  undoToast.hidden = true;
  document.body.appendChild(undoToast);
  let undoTimer = null;
  function offerUndo(movie, index){
    undoToast.textContent = '';
    const message = document.createElement('span');
    message.textContent = `Removed \u201C${movie.title || 'Untitled'}\u201D`;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Undo';
    button.addEventListener('click', () => {
      const movies = loadMovies();
      if(!movies.some(m => String(m.id) === String(movie.id))) movies.splice(Math.min(index, movies.length), 0, movie);
      saveMovies(movies);
      hideUndo();
      redrawStubs();
      if(wall.bringBack(movie.id)) return;
      if(wall.shown()) comeIn(wall.spotOf(movie.id));
      else comeIn(stubOf(movie.id), 40); // from the side it left by
    });
    undoToast.append(message, button);
    undoToast.hidden = false;
    clearTimeout(undoTimer);
    undoTimer = setTimeout(hideUndo, 7000);
  }
  function hideUndo(){
    clearTimeout(undoTimer);
    undoToast.hidden = true; // its words stay, so it leaves as it was
  }

  function escapeHtml(str){
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }
  function escapeAttr(str){ return escapeHtml(str).replace(/"/g, '&quot;'); }

  function resetMovieForm(){
    cancelPendingSearch();
    pickSeq++;
    showFormError('');
    $('movieTitle').value = '';
    $('movieDate').value = '';
    syncDateBoxes();
    setShowtime('');
    closeTimePanel(false);
    $('moviePrice').value = '';
    setFee('');
    closeFeePanel(false);
    $('seatRow').value = '';
    $('seatNumber').value = '';
    selectedMovie = null;
    renderSelectedMeta();
  }

  // Loads a logged movie into the Box Office Window so its details (like location or seat) can be changed
  function startEdit(id){
    const m = loadMovies().find(x => String(x.id) === String(id));
    if(!m) return;
    if(!editingId) preEditTheater = $('movieTheater').value;
    cancelPendingSearch();
    pickSeq++;
    showFormError('');
    editingId = m.id;
    $('movieTitle').value = m.title || '';
    $('movieDate').value = m.date || '';
    syncDateBoxes();
    setShowtime(m.time || '');
    $('moviePrice').value = m.price || '';
    setFee(m.fee || '');
    $('movieTheater').value = m.theater || '';
    $('seatRow').value = m.seatRow || '';
    $('seatNumber').value = m.seatNumber || '';
    const hasMeta = m.posterPath || m.director || m.runtime || m.rating || m.releaseDate || (m.genres && m.genres.length);
    selectedMovie = hasMeta ? {
      title: m.title || '',
      posterPath: m.posterPath || '',
      director: m.director || '',
      genres: m.genres || [],
      runtime: m.runtime || null,
      rating: m.rating || null,
      releaseDate: m.releaseDate || ''
    } : null;
    closeDropdown();
    renderSelectedMeta();
    glide(formRows, () => {
      $('editBannerText').textContent = `Editing "${m.title || 'Untitled'}"`;
      $('editBanner').style.display = 'flex';
    });
    updateSubmitLabel();
    markEditing();
    showTab('home', { keepScroll: true }); // on a phone the form is on the Home tab
    $('boxOfficePanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  // Moves the outline on its own: drawing every stub again takes a noticeable moment with 100 movies
  function markEditing(){
    document.querySelectorAll('#stubList .stub').forEach(el => el.classList.toggle('editing', el.dataset.id === String(editingId)));
    wall.mark();
  }
  function exitEdit(){
    editingId = null;
    glide(formRows, () => { $('editBanner').style.display = 'none'; });
    if(preEditTheater !== null){
      $('movieTheater').value = preEditTheater;
      preEditTheater = null;
    }
    updateSubmitLabel();
  }
  $('cancelEditBtn').addEventListener('click', () => {
    resetMovieForm();
    exitEdit();
    markEditing();
  });

  // ===== Replay your year: hold the big screen and slide =====
  // While a finger (or the mouse) holds the screen and slides, the drawn line gives way to the real one: every movie
  // and every bill of the last 12 months, today on the right. The dot stays under the finger, the four totals show
  // what they were on that day, and the movie seen last is on the screen. Let go and it springs back to today.
  // Nothing is saved by it. Up and down still scrolls the page.
  const LS_REPLAYED = 'alist_ledger_seen_replay'; // set once the gesture has been used, or has shown itself
  const replay = (() => {
    const screen = document.querySelector('.screen'), marquee = screen.parentElement;
    const find = (cls) => screen.querySelector(`.${cls}`);
    const reel = find('year-film'), zero = find('year-zero'), soFar = find('year-so-far'), dot = find('year-dot'), words = find('screen-hint');
    const number = $('headlineNumber'), TEXTS = ['headlineKick', 'headlineSub', 'headlineCalc', 'headlineNumber', 'statMovies', 'statHours', 'statTicketValue', 'statSubCost'];
    const LEFT = 10, RIGHT = 590, RAMP = 30; // on the 600 by 200 screen: where the line begins and ends, and the widest slope between two levels
    let year = null;  // what is played, read again after every change: { start, days, states, points, longest }
    let on = false;   // the real year is on the screen
    let leaving = false, pos = 1, vel = 0, slip = 0, lift = 0, finger = null, shown = null, before = null, restLen = 0, raf = 0, last = 0, pictured = null, box = null;

    // The same curve as the screen's own edge, for the movie on it
    const edge = Array.from({ length: 25 }, (_, i) => [i / 24, 0.5 + 20 * (i / 24) * (1 - i / 24)]);
    reel.style.clipPath = `polygon(${[...edge.map(([x, y]) => [x, y]), ...edge.reverse().map(([x, y]) => [x, 100 - y])].map(([x, y]) => `${(x * 100).toFixed(2)}% ${y.toFixed(2)}%`).join(', ')})`;

    // Everything that happened, with the totals after each day
    function read(){
      const movies = loadMovies(), { periods } = loadSub(), now = new Date(), today = dayNumber(now);
      const dayOf = (n) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n - today);
      const yearBefore = (n) => { const d = dayOf(n); return dayNumber(new Date(d.getFullYear() - 1, d.getMonth(), d.getDate() + 1)); };
      const seen = newestFirst(movies.filter(m => parseDate(m.date))).reverse().map(m => ({ m, day: dayNumber(parseDate(m.date)) })).filter(s => s.day <= today);
      const happened = [...new Set([...seen.map(s => s.day), ...periods.flatMap(billDates).map(dayNumber)])].sort((a, b) => a - b);
      const first = happened[0], latest = happened[happened.length - 1];
      // The last 12 months, less when it all began later, more when nothing has happened since
      const start = Math.max(yearBefore(latest < yearBefore(today) ? latest : today), Math.min(first - 1, today - 7)), days = today - start;
      const states = [start, ...happened.filter(d => d > start && d < today)].map(day => {
        const until = seen.filter(s => s.day <= day);
        return { day: day - start, ...totalsOf(until.map(s => s.m), periods, dayOf(day)), film: until.length ? until[until.length - 1].m : null };
      });
      // Today is exactly what the app shows at rest, with the movies that have no date or a later one
      states.push({ day: days, ...totalsOf(movies, periods), film: seen[seen.length - 1].m });

      const nets = states.map(s => s.net), top = Math.max(...nets), low = Math.min(...nets);
      const x = (day) => LEFT + day / days * (RIGHT - LEFT), y = (v) => top > low ? 178 - (v - low) / (top - low) * 164 : 96;
      const points = [];
      states.forEach((s, i) => {
        if(i && x(s.day) - x(states[i - 1].day) > RAMP) points.push([x(s.day) - RAMP, y(nets[i - 1])]); // level until it happens
        points.push([x(s.day), y(s.net)]);
      });
      const line = points.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`).join(' ');
      screen.querySelectorAll('.year-art .trend-line').forEach(el => el.setAttribute('d', line));
      screen.querySelectorAll('.year-art .trend-area').forEach(el => el.setAttribute('d', `${line} L${RIGHT} 200 L${LEFT} 200 Z`));
      zero.hidden = !(low <= 0 && top > 0);
      zero.style.top = `${y(0) / 2}%`;
      year = { days, states, points, dayOf: (n) => dayOf(start + n), longest: Math.max(...nets.map(v => signed(v).length)) };
      for(let i = states.length - 1; i >= 0; i--) picture(states[i].film); // from today back, as a hand goes
    }
    const pictures = new Map(); // poster path -> its picture, in the film once it is there
    function picture(m){
      if(!m || !m.posterPath) return null;
      let img = pictures.get(m.posterPath);
      if(!img){
        img = new Image();
        pictures.set(m.posterPath, img);
        img.alt = '';
        img.draggable = false;
        img.onload = () => reel.append(img);
        img.onerror = () => pictures.delete(m.posterPath); // no connection: the next time tries again
        img.src = TMDB_IMG_LG + m.posterPath;
      }
      return img;
    }
    const stateOn = (day) => { let found = year.states[0]; for(const s of year.states){ if(s.day > day) break; found = s; } return found; };
    function heightAt(x){
      const { points } = year;
      let i = 1;
      while(i < points.length - 1 && points[i][0] < x) i++;
      const [ax, ay] = points[i - 1], [bx, by] = points[i];
      return bx === ax ? by : ay + (by - ay) * Math.min(1, Math.max(0, (x - ax) / (bx - ax)));
    }

    function put(id, text){ if($(id).textContent !== text) $(id).textContent = text; }
    const appear = (...ids) => { if(!calmMotion()) ids.forEach(id => $(id).animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: 'ease-out' })); };
    // The number makes room for the longest amount of the year, or takes it back, without a jump
    function fitNumber(length, height){
      const size = () => parseFloat(getComputedStyle(number).fontSize), was = size();
      number.style.lineHeight = height; // the rows below stay where they are
      number.style.setProperty('--len', length);
      const ratio = was / size();
      if(Math.abs(ratio - 1) > 0.01 && !calmMotion()) number.animate([{ scale: ratio }, { scale: 1 }], { duration: 240, easing: 'ease-out' });
    }
    function begin(){
      hideWords();
      if(on && !leaving) return;
      if(!on) prepare();
      on = true; leaving = false;
      fitNumber(Math.max(year.longest, restLen), `${number.offsetHeight}px`);
      screen.classList.add('replaying');
      appear('headlineKick', 'headlineSub');
    }
    function prepare(){
      if(!year) read();
      totals.forEach(t => { // a total still on its way is there now
        if(t.at === t.to) return;
        cancelAnimationFrame(t.raf);
        if(!t.raf && t.begin) t.begin();
        t.raf = 0; t.at = t.to;
        t.write(t.to);
      });
      before = TEXTS.map(id => [id, $(id).textContent]);
      box = screen.getBoundingClientRect();
      shown = { ...year.states[year.states.length - 1] };
      restLen = Number(number.style.getPropertyValue('--len'));
      pos = 1; vel = 0; slip = 0; lift = 0;
      marquee.classList.add('replay-totals');
      last = performance.now();
      raf = requestAnimationFrame(step);
    }
    function restore(ids){ before.forEach(([id, text]) => { if(ids.includes(id)) put(id, text); }); }
    // Back at today: the drawn line returns while the numbers reach their last cent
    function leave(){
      leaving = true;
      screen.classList.remove('replaying', 'behind');
      fitNumber(restLen, '');
      restore(['headlineKick', 'headlineSub']);
      appear('headlineKick', 'headlineSub');
    }
    function finish(){
      if(!on) return;
      cancelAnimationFrame(raf);
      if(!leaving) leave();
      restore(TEXTS);
      on = leaving = false; finger = null; before = null;
      const { net } = year.states[year.states.length - 1];
      number.classList.toggle('negative', net < 0);
      number.classList.toggle('gain', net >= 0);
      marquee.classList.remove('replay-totals');
      if(pictured) pictured.classList.remove('on');
      pictured = null;
    }
    function step(now){
      const dt = Math.max(0.001, Math.min(0.034, (now - last) / 1000));
      last = now;
      if(finger !== null){
        slip *= Math.exp(-dt / 0.045); // the dot catches up with the finger in a moment, then stays under it
        const to = Math.min(1, Math.max(0, finger + slip));
        vel = vel * 0.6 + (to - pos) / dt * 0.4;
        pos = to;
      } else if(!showing){ // showing moves it by itself
        // Let go: it springs back to today with the finger's own speed
        for(let i = 0; i < 4; i++){ vel += (34 * (1 - pos) - 11.4 * vel) * dt / 4; pos += vel * dt / 4; }
        if(pos < 0){ pos = 0; vel = Math.abs(vel) * 0.3; }
        if(pos > 1 || 1 - pos < 0.002){ pos = 1; vel = 0; }
        if(!leaving && 1 - pos < 0.012) leave();
      }
      lift += ((leaving ? 0 : 1) - lift) * (1 - Math.exp(-dt / 0.06));
      draw(dt);
      const end = year.states[year.states.length - 1];
      if(leaving && pos === 1 && lift < 0.02 && shown.net === end.net && shown.tickets === end.tickets && shown.paid === end.paid){ shown = end; finish(); return; }
      raf = requestAnimationFrame(step);
    }
    function draw(dt){
      const day = leaving ? year.days : Math.round(pos * year.days), state = stateOn(day);
      const x = LEFT + pos * (RIGHT - LEFT), rest = before && year.states[year.states.length - 1].net < 0 ? 186 : 14; // where the drawn line ends
      const y = rest + (heightAt(x) - rest) * lift, left = (x / 600 - 1) * box.width;
      soFar.style.transform = `translateX(${left.toFixed(2)}px)`;
      soFar.firstElementChild.style.transform = `translateX(${(-left).toFixed(2)}px)`;
      dot.style.transform = `translate(${(x / 600 * box.width).toFixed(2)}px, ${(y / 200 * box.height).toFixed(2)}px)`;
      // The numbers roll after it and land on the exact amounts of that day
      const near = calmMotion() ? 1 : 1 - Math.exp(-dt / 0.055);
      ['net', 'tickets', 'paid', 'movies', 'minutes'].forEach(k => { shown[k] += (state[k] - shown[k]) * near; if(Math.abs(state[k] - shown[k]) < 0.006) shown[k] = state[k]; });
      const net = toCents(shown.net);
      put('headlineNumber', signed(net));
      number.classList.toggle('negative', net < 0);
      number.classList.toggle('gain', net >= 0);
      put('headlineCalc', `${fmtMoney(shown.tickets)} tickets \u2212 ${fmtMoney(shown.paid)} membership`);
      put('statMovies', String(Math.round(shown.movies)));
      put('statHours', fmtHours(Math.round(shown.minutes)));
      put('statTicketValue', fmtMoney(shown.tickets));
      put('statSubCost', fmtMoney(shown.paid));
      if(leaving) return;
      screen.classList.toggle('behind', net < 0);
      const date = year.dayOf(day), other = date.getFullYear() !== new Date().getFullYear();
      put('headlineKick', day >= year.days ? 'Today' : `${net < 0 ? 'Behind on' : 'Saved by'} ${date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: other ? 'numeric' : undefined })}`);
      put('headlineSub', state.film ? state.film.title || 'Untitled' : 'before your first movie');
      const img = picture(state.film), next = img && img.isConnected ? img : null;
      if(next === pictured) return;
      if(pictured) pictured.classList.remove('on');
      if(next) next.classList.add('on');
      pictured = next;
    }

    // ---- The hand ----
    // A sideways slide, or a short hold, takes the year. Up or down belongs to the page, and so do the outer 20 px of a
    // phone's screen, where a swipe goes back a page.
    let down = null, hold = 0;
    const along = (x) => ((x - box.left) / box.width * 600 - LEFT) / (RIGHT - LEFT);
    function take(){
      clearTimeout(hold);
      down.taken = true;
      try { screen.setPointerCapture(down.id); } catch(e){ /* works without it */ }
      if(unseen) known();
      showing = null;
      begin();
      box = screen.getBoundingClientRect();
      finger = along(down.at);
      slip = calmMotion() ? 0 : pos - finger;
    }
    screen.addEventListener('pointerdown', (e) => {
      if(down || !e.isPrimary || e.button > 0 || !screen.classList.contains('replays')) return;
      if(e.pointerType === 'touch' && (e.clientX < 20 || e.clientX > window.innerWidth - 20)) return;
      down = { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.clientX, taken: false, slid: false };
      if(!year) read();
      if(on) take(); // caught on its way back
      else hold = setTimeout(take, 200);
    });
    screen.addEventListener('pointermove', (e) => {
      if(!down || e.pointerId !== down.id) return;
      const dx = Math.abs(e.clientX - down.x), dy = Math.abs(e.clientY - down.y);
      down.at = e.clientX;
      if(dx > 5 && dx >= dy) down.slid = true;
      if(!down.slid && dy > 9){ letGo(e); return; } // scrolling the page
      if(!down.taken && down.slid) take();
      else if(down.taken) finger = along(e.clientX);
    });
    // Once it slides, a finger that wanders up or down does not scroll the page under it
    screen.addEventListener('touchmove', (e) => { if(down && down.taken && down.slid && e.cancelable) e.preventDefault(); }, { passive: false });
    function letGo(e){
      if(!down || (e && e.pointerId !== down.id)) return;
      if(e && e.type === 'lostpointercapture' && e.target !== screen) return; // a part of the screen that had the finger first
      clearTimeout(hold);
      const { taken } = down;
      down = null; finger = null;
      if(!taken || !on) return;
      vel = Math.max(-5, Math.min(5, vel));
      if(calmMotion()) finish();
    }
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(type => screen.addEventListener(type, letGo));
    screen.addEventListener('dragstart', (e) => e.preventDefault());
    function stop(){
      letGo();
      showing = null;
      finish();
      hideWords();
    }
    document.addEventListener('visibilitychange', () => { if(document.hidden) stop(); });
    window.addEventListener('resize', () => { // a phone turned sideways; Safari's bar coming and going changes only the height
      if(!on) return;
      const now = screen.getBoundingClientRect();
      if(Math.abs(now.width - box.width) > 1) stop();
      else box = now;
    });

    // ---- It shows itself once ----
    // The first quiet moment with the screen in sight: the year goes back a little by itself and returns, with a few
    // words below it. Any touch or key ends it, and it does not come again.
    let showing = null, unseen = !storeOff && !store.getItem(LS_REPLAYED), quiet = 0, gone = 0;
    function known(){ unseen = false; remember(LS_REPLAYED, '1'); }
    function hideWords(){
      clearTimeout(gone);
      screen.classList.remove('hinting');
    }
    function wait(){
      clearTimeout(quiet);
      if(unseen) quiet = setTimeout(showItself, 2800);
    }
    function showItself(){
      const r = screen.getBoundingClientRect(), typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement && document.activeElement.tagName);
      if(!unseen || !screen.classList.contains('replays')) return;
      if(on || down || typing || editingId || tkActive || document.hidden || !r.height || r.top < 0 || r.bottom > Math.min(tabbarTop(), window.innerHeight)
        || $('settingsDropdown').classList.contains('open') || document.documentElement.classList.contains('wrapped-open')){ wait(); return; }
      read();
      if(year.states.filter(s => s.film).length < 3) return; // too little to play yet
      known();
      screen.classList.add('hinting');
      gone = setTimeout(hideWords, 12000);
      if(calmMotion()) return;
      begin();
      screen.classList.add('hinting');
      const from = performance.now();
      const play = (now) => {
        if(showing !== play) return;
        const u = Math.min(1, (now - from) / 1500);
        pos = 1 - 0.34 * (u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) ** 2);
        vel = 0;
        if(u < 1) requestAnimationFrame(play); else showing = null; // and the spring brings it back
      };
      showing = play;
      requestAnimationFrame(play);
    }
    ['pointerdown', 'keydown'].forEach(type => document.addEventListener(type, () => { showing = null; hideWords(); wait(); }, true));
    window.addEventListener('scroll', () => { if(unseen) wait(); }, { passive: true });

    return {
      // After every change: back to today at once, and the year is read again before it is played
      reset(movies){
        stop();
        year = null;
        const today = new Date();
        screen.classList.toggle('replays', movies.some(m => { const d = parseDate(m.date); return d && d <= today; }));
        wait();
      }
    };
  })();

  // Opening Wrapped or a poster adds a step to the browser's history, so a phone's back button closes it instead of
  // leaving the app. Closing it any other way takes that step back out.
  let leavingStep = false;
  const onStep = () => Boolean(history.state && (history.state.wrapped || history.state.poster));
  const addStep = (name) => history.pushState({ [name]: true }, '');
  function openStep(name){
    if(name === 'poster') history.scrollRestoration = 'manual'; // going back leaves the page where the poster went back to
    if(!leavingStep && !onStep()) addStep(name);
  }
  function closeStep(){
    if(onStep() && !leavingStep){ leavingStep = true; history.back(); }
  }
  window.addEventListener('popstate', () => {
    history.scrollRestoration = 'auto';
    if(!leavingStep){ closeWrapped(); wall.close(); return; }
    leavingStep = false;
    if(wrapped) addStep('wrapped'); // opened again before the step was gone
    else if(wall.isOpen()) openStep('poster');
  });

  // ===== Your wall of posters =====
  // The Stubs tab shows the ticket stubs, or every poster at once: the button beside the menu folds one into the other,
  // and the choice is remembered. A poster opens into its ticket: swipe sideways for the next movie, pull it down (or
  // tap beside it) to put it back in its place. Edit and Remove on that ticket are the ones on the stub.
  const LS_STUB_VIEW = 'alist_ledger_stub_view'; // 'wall', or anything else for the stubs
  const LS_LOOKED = 'alist_ledger_seen_look';    // set once an opened poster has shown how it moves
  const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
  // A movie's face: its poster, over a ticket printed with its title for when there is none or it does not load.
  // --fs is the size of the title as a part of the poster's width (--pw): the largest that fits its words and lines.
  function titleSize(title){
    for(let size = 0.25; size > 0.182; size -= 0.006){
      const room = 0.8 / (0.48 * size); // letters on a line
      let lines = 1, used = 0, fits = true;
      title.split(/\s+/).forEach(word => {
        if(word.length > room) fits = false;
        if(used && used + 1 + word.length > room){ lines++; used = word.length; } else used += (used ? 1 : 0) + word.length;
      });
      if(fits && lines * size <= 0.86) return size;
    }
    return 0.182;
  }
  // A word too long for a line breaks between syllables, near enough: before the last consonant that comes ahead of a
  // vowel, keeping pairs like th and tr together, and with at least two letters before the hyphen and three after it
  const syllables = (title) => title.replace(/\p{L}{9,}/gu, word =>
    word.replace(/([aeiouyà-ÿ](?:ght|[^aeiouyà-ÿ]*?))(?=(?:[tcspw]h|[bcdfgkpt][rl]|qu|[^aeiouyà-ÿ])[aeiouyà-ÿ])/gi, (part, all, at) =>
      at + part.length < 2 || word.length - at - part.length < 3 ? part : `${part}\u00AD`));
  function posterFace(m, lazy, large){
    const title = m.title || 'Untitled';
    const picture = (base, cls) => `<img${cls} src="${base}${escapeAttr(m.posterPath)}" alt="" draggable="false"${lazy ? ' loading="lazy"' : ''}>`;
    return `<span class="paper" style="--fs:${titleSize(title).toFixed(3)}" aria-hidden="true"><span>${escapeHtml(syllables(title))}</span></span>`
      + (m.posterPath ? picture(TMDB_IMG, '') + (large ? picture(TMDB_IMG_LG, ' class="large"') : '') : '');
  }
  // Each picture shows once it is there (at once if it already is) and goes if it can't be
  function watchPictures(el, failed){
    el.querySelectorAll('img').forEach(img => {
      const there = () => img.classList.add('there');
      if(img.complete && img.naturalWidth){ img.style.transition = 'none'; there(); return; }
      img.addEventListener('load', there);
      img.addEventListener('error', () => { img.remove(); if(failed) failed(); });
    });
  }

  const wall = (() => {
    const panel = $('stubsPanel'), list = $('stubList'), grid = $('stubWall'), buttons = [...document.querySelectorAll('.wall-btn')];
    let on = store.getItem(LS_STUB_VIEW) === 'wall', order = []; // the movies, newest first, as the stubs are
    const shown = () => on && order.length > 0;
    const spotOf = (id) => [...grid.children].find(el => el.dataset.id === String(id));
    // Where a movie's poster is on the page
    const placeOf = (id) => { const el = shown() ? spotOf(id) : stubOf(id); return el ? el.querySelector('button, .stub-poster') : null; };

    // ---- The wall ----
    function monthOf(m){
      const d = parseDate(m.date);
      return d ? `${MONTH_LABELS[d.getMonth()]}${d.getFullYear() === new Date().getFullYear() ? '' : ` ${d.getFullYear()}`}` : 'No date';
    }
    // Hangs what is new, takes down what is gone, and leaves the rest where it is. The first screenful hangs at once,
    // the rest of a big wall a few at a time
    let hanging = 0;
    function hang(eager = 0, wait = 0){
      clearTimeout(hanging);
      const movies = new Set(order.map(m => String(m.id))), up = new Map();
      [...grid.children].forEach(el => { if(movies.has(el.dataset.id)) up.set(el.dataset.id, el); else el.remove(); });
      let i = 0;
      const more = (until) => {
        for(; i < order.length; i++){
          const m = order[i], name = monthOf(m), label = i && name === monthOf(order[i - 1]) ? '' : name, drawnFrom = JSON.stringify([m.title, m.posterPath, m.date]);
          let el = up.get(String(m.id));
          if(!el || el.drawnFrom !== drawnFrom){
            if(i >= until) break;
            const old = el;
            el = spotFor(m, i >= eager);
            el.drawnFrom = drawnFrom;
            if(old) old.replaceWith(el);
          }
          if(el.firstChild.textContent !== label) el.firstChild.textContent = label;
          if(grid.children[i] !== el) grid.insertBefore(el, grid.children[i] || null);
        }
        if(i < order.length) hanging = setTimeout(() => more(i + 30), until === 60 ? wait : 0);
        mark();
      };
      more(60);
    }
    function spotFor(m, lazy){
      const el = document.createElement('div'), title = m.title || 'Untitled', day = fmtDay(m.date, true);
      el.className = 'wall-spot';
      el.dataset.id = m.id;
      el.innerHTML = `<span class="wall-month"></span><button type="button" aria-label="${escapeAttr(day ? `${title}, ${day}` : title)}">${posterFace(m, lazy)}</button>`;
      watchPictures(el, () => { el.drawnFrom = ''; }); // the next redraw tries again
      return el;
    }
    // The titles on paper are sized by the width of a poster
    function measure(){
      const first = grid.querySelector('button');
      if(first && first.offsetWidth) grid.style.setProperty('--pw', `${first.offsetWidth}px`);
    }
    if(window.ResizeObserver) new ResizeObserver(measure).observe(grid);
    function mark(){ [...grid.children].forEach(el => el.classList.toggle('editing', el.dataset.id === String(editingId))); }
    function dress(){ // the page and its buttons, for the view that is on
      panel.classList.toggle('as-wall', shown());
      buttons.forEach(b => {
        b.hidden = !order.length;
        b.classList.toggle('on', on);
        b.setAttribute('aria-label', on ? 'Show ticket stubs' : 'Show all posters');
      });
    }
    function draw(movies){
      order = movies;
      dress();
      if(shown()){ hang(); measure(); }
      else { clearTimeout(hanging); grid.textContent = ''; }
      if(S) changed();
    }
    // A poster that goes or comes lets the others slide over to their new places
    function regroup(change){
      if(calmMotion()){ change(); return; }
      const boxes = () => new Map([...grid.children].map(el => [el.dataset.id, el.getBoundingClientRect()]));
      const from = boxes();
      change();
      boxes().forEach((b, id) => {
        const a = from.get(id);
        if(!a || !(inSight(a) || inSight(b)) || (Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1)) return;
        spotOf(id).animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)` }, { transform: 'none' }], { duration: 360, easing: SETTLE });
      });
    }

    // ---- From stubs to wall and back ----
    let flight = [], landed = 0;
    function toggle(){
      if(!order.length) return;
      const high = window.innerHeight, calm = calmMotion();
      // Where every poster is now, also in the middle of a flight
      const places = () => new Map([...(on ? grid : list).children].slice(0, 60).map(el => [el.dataset.id, el.querySelector('button, .stub-poster')]));
      const was = places(), from = new Map([...was].map(([id, el]) => [id, el.getBoundingClientRect()])), sizes = new Map([...was].map(([id, el]) => [id, [el.offsetWidth, el.offsetHeight]]));
      flight.forEach(a => a.cancel());
      flight = [];
      const leaving = [...list.children].slice(0, 60).map(el => [el, el.getBoundingClientRect()]).filter(([, r]) => inSight(r));
      on = !on;
      remember(LS_STUB_VIEW, on ? 'wall' : 'stubs');
      if(on) hang(50, 700);
      else {
        clearTimeout(hanging);
        list.querySelectorAll('img').forEach((img, i) => { if(i < 50) img.loading = 'eager'; }); // they are on the wall already
        drawStubsLater(50);
      }
      dress();
      measure();
      const begin = (el, frames, options) => { const a = el.animate(frames, { fill: 'backwards', ...options }); flight.push(a); return a; };
      if(calm){ begin(on ? grid : list, [{ opacity: 0 }, { opacity: 1 }], { duration: 160 }); return; }
      clearTimeout(landed);
      panel.classList.add('flying');
      landed = setTimeout(() => { panel.classList.remove('flying'); if(!on) grid.textContent = ''; }, 620);
      const moves = [];
      places().forEach((el, id) => {
        const a = from.get(id), b = el.getBoundingClientRect(), seen = b.bottom > -60 && b.top < high + 60;
        if(!a || !a.width || !b.width || (!seen && !inSight(a))) return;
        const top = clamp(a.top, -a.height - 90, high + 90);
        moves.push([id, el, was.get(id), b, `translate(${a.left - b.left}px, ${top - b.top}px) scale(${a.width / b.width})`]);
      });
      moves.forEach(([id, el, old, b, transform]) => {
        begin(el, [{ transform, transformOrigin: '0 0', zIndex: 1 }, { transform: 'none', transformOrigin: '0 0', zIndex: 1 }],
          { duration: 440, delay: clamp(Math.round((b.top + b.left * 0.4) / 14), 0, 60), easing: 'cubic-bezier(0.22, 1.12, 0.36, 1)' }); // a small wave from the top left corner
        // Without a picture the two views print the title differently: the one it had fades into the one it gets
        if(el.querySelector('img') || old.querySelector('img')) return;
        const print = (on ? old : old.firstElementChild).cloneNode(true), [width, height] = sizes.get(id);
        print.classList.add('print');
        print.style.cssText += `; width:${width}px; height:${height}px; --pw:${width}px; transform:scale(${el.offsetWidth / width})`;
        el.append(print);
        const fade = begin(print, [{ opacity: 1 }, { opacity: 0 }], { duration: 240, easing: 'ease-out', fill: 'both' });
        fade.onfinish = fade.oncancel = () => print.remove();
      });
      if(on){ // the paper fades where it was
        const sheet = document.createElement('div'), corner = panel.getBoundingClientRect();
        sheet.className = 'stub-sheet';
        sheet.inert = true;
        leaving.forEach(([el, r]) => {
          const copy = el.cloneNode(true);
          copy.style.cssText = `position:absolute; left:${r.left - corner.left - panel.clientLeft}px; top:${r.top - corner.top - panel.clientTop}px; width:${r.width}px; height:${r.height}px;`;
          sheet.append(copy);
        });
        panel.append(sheet);
        const fade = begin(sheet, [{ opacity: 1 }, { opacity: 0 }], { duration: 170, easing: 'ease-out', fill: 'forwards' });
        fade.onfinish = fade.oncancel = () => sheet.remove();
        grid.querySelectorAll('.wall-month').forEach((el, i) => { if(i < 60 && el.textContent) begin(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: 220 }); });
      } else {
        [...list.children].filter(el => inSight(el.getBoundingClientRect())).forEach(el => {
          begin(el, [{ backgroundColor: 'transparent', borderColor: 'transparent', boxShadow: 'none' }, {}], { duration: 260, delay: 160 });
          el.querySelectorAll('.stub-info, .stub-amount').forEach(part => begin(part, [{ opacity: 0 }, { opacity: 1 }], { duration: 240, delay: 180 }));
        });
      }
    }
    buttons.forEach(b => {
      b.addEventListener('pointerdown', () => { if(!on && order.length) hang(50, 700); }); // made ready while the finger is down
      b.addEventListener('click', toggle);
    });
    grid.addEventListener('click', (e) => { const spot = e.target.closest('.wall-spot button'); if(spot) open(spot.parentElement.dataset.id); });
    list.addEventListener('click', (e) => { const poster = e.target.closest('.stub-poster'); if(poster) open(poster.closest('.stub').dataset.id); });
    setTimeout(() => grid.querySelectorAll('img').forEach((img, i) => { if(i < 50) img.loading = 'eager'; }), 1500); // the first screen of a wall that was left open

    // ---- One movie, up close ----
    const look = document.createElement('div');
    look.className = 'look';
    look.hidden = true;
    look.setAttribute('role', 'dialog');
    look.setAttribute('aria-modal', 'true');
    look.innerHTML = `<div class="look-dark"></div>
      <p class="look-hint" aria-hidden="true"></p><span class="visually-hidden" aria-live="polite"></span>
      <button type="button" class="look-close" aria-label="Put it back"><svg viewBox="0 0 18 18" aria-hidden="true"><path d="M3 3l12 12M15 3L3 15"/></svg></button>
      <button type="button" class="look-step" data-step="-1">Previous movie</button><button type="button" class="look-step" data-step="1">Next movie</button>`;
    document.body.append(look);
    const dark = look.querySelector('.look-dark'), shut = look.querySelector('.look-close'), hint = look.querySelector('.look-hint'), says = look.querySelector('[aria-live]');
    // While it is open: the slides by movie, the sizes, the hand, and four springs: near (0 in its place, 1 up close),
    // page (the movie in the middle), drop (how far it is pulled down) and hole (the room a removed movie leaves before
    // the ones after it have closed up)
    let S = null;
    const spring = (x, to, k, damp, unit) => ({ x, to, v: 0, k, c: 2 * Math.sqrt(k) * damp, unit });
    const pull = (s, dt) => { s.v += (s.k * (s.to - s.x) - s.c * s.v) * dt; s.x += s.v * dt; };
    const rests = (s) => Math.abs(s.to - s.x) < 0.001 * s.unit && Math.abs(s.v) < 0.01 * s.unit;
    const current = () => clamp(Math.round(S.page.to), 0, order.length - 1);

    function size(){
      const vw = window.innerWidth, vh = window.innerHeight, beside = vh < 480 && vw > vh; // a sideways phone has the ticket beside the poster
      const tall = S.slides.get(S.id).ticket.offsetHeight || 150, room = 184; // a ticket with everything on it
      const h = beside ? vh - 48 : Math.min(vw > 800 ? 480 : 372, vh - room - 168, vw * 0.62 * 1.5), w = h / 1.5;
      const tw = Math.min(358, vw - 32 - (beside ? w + 56 : 0)), left = beside ? (vw - w - 24 - tw) / 2 : (vw - w) / 2;
      const top = beside ? 24 : Math.max(60, (vh - h - tall - 24) / 2 - 12);
      Object.assign(S, { vw, vh, w, h, top, left, beside, tw, gap: beside ? vw : w * 0.93 + 22, out: beside ? tw * 0.6 : tall * 0.8,
        tx: beside ? left + w + 24 : (vw - tw) / 2, ty: beside ? (vh - tall) / 2 : top + h + 24 });
      S.slides.forEach(fit);
      hint.style.left = beside ? `${S.tx}px` : '';
    }
    function fit(s){
      Object.assign(s.poster.style, { width: `${S.w}px`, height: `${S.h}px` });
      s.poster.style.setProperty('--pw', `${S.w}px`);
      Object.assign(s.ticket.style, { left: `${S.tx}px`, top: `${S.ty}px`, width: `${S.tw}px` });
    }
    function slideOf(m){
      const id = String(m.id);
      let s = S.slides.get(id);
      if(s) return s;
      const poster = document.createElement('div'), ticket = document.createElement('div'), stub = stubOf(id).cloneNode(true);
      poster.className = 'look-poster';
      ticket.className = 'look-ticket';
      poster.innerHTML = `<div class="look-shade"></div><div class="look-face">${posterFace(m, false, true)}<div class="look-dim"></div></div>`;
      watchPictures(poster);
      stub.classList.remove('later', 'editing');
      stub.querySelector('.stub-poster').remove();
      ticket.append(stub);
      ticket.inert = id !== S.id;
      look.append(ticket, poster);
      s = { poster, ticket, dim: poster.querySelector('.look-dim') };
      S.slides.set(id, s);
      if(S.w) fit(s);
      return s;
    }
    function tell(){ // who it is, for a screen reader, and what its buttons reach
      const at = current(), m = order[at];
      S.id = String(m.id);
      look.setAttribute('aria-label', m.title || 'Untitled');
      if(S.told !== S.id){ if(S.told) says.textContent = `${m.title || 'Untitled'}, ${at + 1} of ${order.length}`; S.told = S.id; }
      look.querySelectorAll('.look-step').forEach(b => { b.disabled = !order[at + Number(b.dataset.step)]; });
      S.slides.forEach((s, id) => { s.ticket.inert = id !== S.id; });
    }
    function open(id){
      if(S && S.near.to) return;
      if(S && S.id === String(id)){ S.near = { ...spring(S.near.x, 1, 190, 0.86, 1), v: S.near.v }; enter(); return; } // tapped while it was on its way back
      if(S) gone();
      const at = order.findIndex(m => String(m.id) === String(id));
      if(at < 0 || !placeOf(id)) return;
      S = { id: String(id), slides: new Map(), near: spring(0, 1, 190, 0.86, 1), page: spring(at, at, 170, 0.95, 1), drop: spring(0, 0, 210, 0.9, 200), hole: spring(0, 0, 170, 0.95, 1), holeAt: 0, side: 0, hid: null, hand: null, raf: 0, last: 0 };
      look.hidden = false;
      slideOf(order[at]);
      size();
      if(calmMotion()) S.near.x = 1;
      enter();
      teach();
    }
    function enter(){
      document.documentElement.classList.add('look-open');
      tell();
      openStep('poster');
      shut.focus({ preventScroll: true });
      paint();
      wake();
    }
    function close(speed = 0){
      if(!S || !S.near.to) return;
      S.page.to = current();
      S.hand = null;
      tell();
      const place = placeOf(S.id);
      if(place){ // its place has to be on the screen to go back to
        const r = place.getBoundingClientRect(), low = Math.min(tabbarTop(), window.innerHeight) - 12;
        if(r.top < 12 || r.bottom > low) window.scrollBy({ top: r.top + r.height / 2 - window.innerHeight * 0.45, behavior: 'instant' });
      }
      hint.classList.remove('on');
      S.near.to = 0; S.near.k = 150; S.near.c = 2 * Math.sqrt(150); S.near.v = -clamp(speed / 420, 0, 5);
      if(calmMotion()) S.near.x = 0;
      document.documentElement.classList.remove('look-open');
      if(shown() && place) place.focus({ preventScroll: true });
      closeStep();
      wake();
    }
    function gone(){
      if(!S) return;
      cancelAnimationFrame(S.raf);
      if(S.near.to){ document.documentElement.classList.remove('look-open'); closeStep(); }
      look.querySelectorAll('.look-poster, .look-ticket').forEach(el => el.remove());
      if(S.hid) S.hid.classList.remove('away');
      S = null;
      look.hidden = true;
      hint.classList.remove('on');
    }
    function wake(){ if(S && !S.raf){ S.last = performance.now(); S.raf = requestAnimationFrame(tick); } }
    function tick(now){
      const dt = clamp((now - S.last) / 1000, 0.001, 0.032) / 4, axis = S.hand && S.hand.axis;
      S.last = now;
      S.raf = 0;
      for(let i = 0; i < 4; i++){
        pull(S.near, dt);
        pull(S.hole, dt);
        if(axis !== 'x') pull(S.page, dt);
        if(axis !== 'y' && S.near.to) pull(S.drop, dt);
      }
      if(axis !== 'y') S.side *= Math.exp(-dt * 4 / 0.07);
      if(!S.near.to && S.near.x < 0.004){ gone(); return; }
      const still = !S.hand && [S.near, S.page, S.drop, S.hole].every(rests);
      if(still) [S.near, S.page, S.drop, S.hole].forEach(s => { s.x = s.to; s.v = 0; });
      paint();
      if(!still) S.raf = requestAnimationFrame(tick);
    }
    function paint(){
      const near = S.near.x, page = S.page.x, now = S.near.to ? clamp(Math.round(page), 0, order.length - 1) : current(), pulled = Math.max(0, S.drop.x) / S.vh;
      dark.style.opacity = (0.96 * clamp(near, 0, 1) * (1 - Math.min(0.75, pulled * 1.5))).toFixed(3);
      shut.style.opacity = (clamp(near * 2 - 1, 0, 1) * (1 - Math.min(1, pulled * 5))).toFixed(3);
      look.style.pointerEvents = S.near.to ? 'auto' : 'none';
      // The open movie's own place stays empty until it is back
      if(S.hidden !== order[now].id || !S.hid || !S.hid.isConnected){
        if(S.hid) S.hid.classList.remove('away');
        S.hidden = order[now].id;
        S.hid = placeOf(S.hidden);
        if(S.hid) S.hid.classList.add('away');
      }
      const r = near !== 1 && S.hid ? S.hid.getBoundingClientRect() : { left: S.left, top: S.vh, width: S.w };
      const wanted = new Set();
      for(let i = Math.max(0, now - 2); i <= Math.min(order.length - 1, now + 2); i++){
        const s = slideOf(order[i]), off = i - page + (i >= S.holeAt ? S.hole.x : 0), far = Math.abs(off), middle = i === now;
        wanted.add(s);
        const held = 1 - 0.32 * Math.min(1, pulled * 1.6), drop = S.drop.x * (middle ? 1 : 0.2);
        let k = (1 - 0.13 * Math.min(1, far)) * (middle ? held : 1), x = S.left + off * S.gap + (S.w - S.w * k) / 2 + (middle ? S.side : 0), y = S.top + drop + (S.h - S.h * k) / 2, round = 12;
        if(middle && near !== 1){ // between its place on the page and here
          const small = r.width / S.w;
          x = r.left + (x - r.left) * near; y = r.top + (y - r.top) * near; k = small + (k - small) * near;
          round = 8 / small + (12 - 8 / small) * clamp(near, 0, 1);
        }
        s.poster.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${k.toFixed(4)})`;
        s.poster.style.zIndex = middle ? 3 : 2;
        s.poster.style.setProperty('--round', `${round.toFixed(1)}px`);
        s.poster.firstChild.style.opacity = clamp(near, 0, 1).toFixed(3);
        s.poster.style.opacity = middle ? 1 : (clamp(near * 1.6 - 0.6, 0, 1) * (1 - Math.min(1, pulled * 5))).toFixed(3);
        s.dim.style.opacity = (0.5 * Math.min(1, far)).toFixed(3);
        s.poster.style.visibility = middle || near > 0.02 ? 'visible' : 'hidden';
        // The ticket slides out from behind the poster
        const out = (clamp((near - 0.45) / 0.55, 0, 1.2) - 1) * S.out, show = clamp((near - 0.4) / 0.35, 0, 1) * (1 - Math.min(1, pulled * 4.5));
        s.ticket.style.transform = `translate(${(off * S.vw * 0.98 + (S.beside ? out : 0)).toFixed(2)}px, ${((S.beside ? 0 : out) + drop * 0.4).toFixed(2)}px)`;
        s.ticket.style.opacity = show.toFixed(3);
        s.ticket.style.visibility = show < 0.01 || far > 1.05 ? 'hidden' : 'visible';
      }
      S.slides.forEach((s, id) => { if(!wanted.has(s)){ s.poster.remove(); s.ticket.remove(); S.slides.delete(id); } }); // only the nearest few exist
    }
    const moving = () => Math.abs(S.page.x - S.page.to) > 0.1 || S.hole.x > 0.1; // the second tap of a double tap is not for the next ticket
    function go(to){
      S.page.to = clamp(to, 0, order.length - 1);
      tell();
      wake();
    }

    // A change while it is open: a movie removed from its ticket, or brought back by Undo
    function changed(){
      const was = S.id, left = S.slides.get(was), at = order.findIndex(m => String(m.id) === was);
      if(!order.length || !S.near.to){ gone(); return; }
      if(at >= 0){ // still there, perhaps at another place in the row: nothing moves
        S.page.x += at - Math.round(S.page.to);
        S.page.to = at;
      } else {
        const index = clamp(Math.round(S.page.to), 0, order.length), focused = left.ticket.contains(document.activeElement);
        S.slides.delete(was);
        [left.poster, left.ticket].forEach(el => { // it falls away, and the next one comes in from the side
          const fall = calmMotion() ? null : el.animate([{}, { opacity: 0, translate: '0 70px' }], { duration: 220, easing: 'ease-in', fill: 'forwards' });
          el.inert = true;
          if(fall) fall.onfinish = () => el.remove(); else el.remove();
        });
        S.page.x = S.page.to = index;
        if(index === order.length) S.page.to = index - 1; // the last one: back to the one before it
        else if(!calmMotion()){ S.hole.x = 1; S.hole.v = 0; S.holeAt = index; }
        if(calmMotion()) S.page.x = S.page.to;
        S.id = String(order[S.page.to].id);
        const next = slideOf(order[S.page.to]).ticket;
        next.inert = false;
        if(focused) next.querySelector('.stub-del').focus({ preventScroll: true });
      }
      S.slides.forEach((s, id) => { if(!order.some(m => String(m.id) === id)){ s.poster.remove(); s.ticket.remove(); S.slides.delete(id); } });
      tell();
      wake();
    }
    function bringBack(id){ // after Undo, to the movie that is back
      const at = order.findIndex(m => String(m.id) === String(id));
      if(!S || !S.near.to || at < 0) return false;
      go(at);
      if(calmMotion()) S.page.x = at;
      return true;
    }

    // ---- The hand ----
    look.addEventListener('pointerdown', (e) => {
      if(!S || S.hand || !e.isPrimary || e.button > 0 || e.target.closest('button')) return;
      if(e.pointerType === 'touch' && (e.clientX < 20 || e.clientX > window.innerWidth - 20)) return; // the phone's own swipe back
      e.preventDefault();
      S.hand = { id: e.pointerId, x: e.clientX, y: e.clientY, axis: '', page: S.page.x, drop: S.drop.x, trail: [[e.timeStamp, e.clientX, e.clientY]] };
      try { look.setPointerCapture(e.pointerId); } catch(err){ /* works without it */ }
    });
    look.addEventListener('pointermove', (e) => {
      const h = S && S.hand;
      if(!h || e.pointerId !== h.id) return;
      h.trail.push([e.timeStamp, e.clientX, e.clientY]);
      while(h.trail.length > 2 && e.timeStamp - h.trail[0][0] > 90) h.trail.shift();
      const dx = e.clientX - h.x, dy = e.clientY - h.y;
      if(!h.axis){
        if(Math.hypot(dx, dy) < 6) return;
        Object.assign(h, { axis: Math.abs(dx) > Math.abs(dy) ? 'x' : 'y', x: e.clientX, y: e.clientY, page: S.page.x, drop: S.drop.x });
        hint.classList.remove('on');
      } else if(h.axis === 'x'){
        const p = h.page - dx / S.gap, end = order.length - 1; // past the ends it gives a little
        S.page.x = p < 0 ? p * 0.3 : p > end ? end + (p - end) * 0.3 : p;
        S.page.v = 0;
      } else {
        const y = h.drop + dy;
        S.drop.x = y < 0 ? y * 0.25 : y;
        S.drop.v = 0;
        S.side = dx * 0.6;
      }
      wake();
    });
    function letGo(e){
      const h = S && S.hand;
      if(!h || e.pointerId !== h.id || (e.type === 'lostpointercapture' && e.target !== look)) return; // not a poster's
      S.hand = null;
      wake();
      if(e.type !== 'pointerup') return; // a call came in: everything springs back
      const a = h.trail[0], z = h.trail[h.trail.length - 1], dt = Math.max(16, z[0] - a[0]) / 1000, vx = (z[1] - a[1]) / dt, vy = (z[2] - a[2]) / dt;
      if(h.axis === 'x'){
        S.page.v = -vx / S.gap;
        const start = Math.round(h.page);
        go(clamp(Math.round(S.page.x + clamp(S.page.v * 0.16, -0.6, 0.6)), start - 1, start + 1));
      } else if(h.axis === 'y'){
        if(S.drop.x > 110 || (S.drop.x > 20 && vy > 650)) close(vy);
        else S.drop.v = vy;
      } else { // a tap: on the next poster goes there, beside everything puts it back
        const hit = document.elementsFromPoint(e.clientX, e.clientY).map(el => el.closest('.look-poster, .look-ticket')).find(Boolean);
        const id = hit && [...S.slides].find(([, s]) => s.poster === hit || s.ticket === hit);
        hint.classList.remove('on');
        if(!id){ if(!moving()) close(); }
        else go(order.findIndex(m => String(m.id) === id[0]));
      }
    }
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(type => look.addEventListener(type, letGo));
    look.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
    look.addEventListener('click', (e) => {
      const edit = e.target.closest('[data-edit]'), del = e.target.closest('[data-del]'), step = e.target.closest('[data-step]');
      if(!S || !S.near.to) return;
      if((edit || del) && moving()) return;
      if(step) go(current() + Number(step.dataset.step));
      else if(e.target.closest('.look-close')) close();
      else if(del) removeMovie(del.dataset.del);
      else if(edit){ // the form is on another tab, so it does not go back to its place first
        const leave = look.cloneNode(true);
        gone();
        if(!calmMotion()){
          leave.removeAttribute('role');
          leave.inert = true;
          document.body.append(leave);
          leave.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: 'ease-in', fill: 'forwards' }).finished.then(() => leave.remove(), () => leave.remove());
        }
        startEdit(edit.dataset.edit);
      }
    });
    document.addEventListener('keydown', (e) => {
      if(!S || !S.near.to) return;
      if(e.key === 'Tab'){ // stays with the open movie, and with Undo while there is something to take back
        const stops = [look, undoToast].flatMap(el => [...el.querySelectorAll('button')]).filter(b => !b.disabled && !b.closest('[inert], [hidden]'));
        const at = stops.indexOf(document.activeElement);
        stops[at < 0 ? 0 : (at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length].focus({ preventScroll: true });
      } else if(e.key === 'Escape') close();
      else if(e.key === 'ArrowRight' || e.key === 'ArrowLeft') go(current() + (e.key === 'ArrowRight' ? 1 : -1));
      else if(!/^(ArrowUp|ArrowDown|PageUp|PageDown|Home|End)$/.test(e.key)) return;
      e.preventDefault(); // the page behind it stays where it is
    });
    window.addEventListener('resize', () => { if(!S) return; S.hand = null; size(); wake(); });

    // The first poster that is opened shows how it moves: a small nudge to the side, and a few words until they are not needed
    function teach(){
      if(storeOff || store.getItem(LS_LOOKED)) return;
      remember(LS_LOOKED, '1');
      const swipe = window.matchMedia('(pointer: coarse)').matches;
      hint.textContent = order.length < 2 ? 'Pull down to put it back' : swipe ? 'Swipe for more, pull down to put it back' : 'Drag sideways for more, down to put it back';
      hint.classList.add('on');
      const open = S;
      if(order.length > 1 && !calmMotion()) setTimeout(() => {
        if(S !== open || S.hand || !S.near.to || S.page.to !== S.page.x) return;
        S.page.v = S.page.to < order.length - 1 ? 2.6 : -2.6;
        wake();
      }, 900);
    }

    return { draw, shown, regroup, mark, bringBack, spotOf, close, isOpen: () => Boolean(S && S.near.to) };
  })();

  // ===== The ticket tear: adding a stub tears it off a ticket =====
  // A ticket slides up with a slight tilt and waits for a hand: drag the red stub down and away and the tear
  // follows the finger along the perforation, each bit of paper between the holes holding for a moment and then
  // giving. Past the last hole the stub rips free and flies off the way it was thrown, while the ticket springs
  // back with a wobble and a few paper specks fall. A tap on the ticket, or 2.5 seconds without a touch, and it
  // tears itself in uneven bursts (fast runs, catches at a few holes, a fast finish). Every tear has a new edge.
  // The sound is opt-in (Ticket Tear Sound in the menu); a phone gives haptic taps as the paper gives.
  // With Reduce Motion the ticket fades in, splits in two, and fades out.
  const LS_SOUND = 'alist_ledger_sound';
  const tkSoundOn = () => store.getItem(LS_SOUND) !== 'off'; // on unless turned off in the menu
  const tkRand = (a, b) => a + Math.random() * (b - a);
  const tkEaseOutBack = (u) => { const c1 = 1.15, c3 = c1 + 1; return 1 + c3 * (u - 1) ** 3 + c1 * (u - 1) ** 2; };
  const tkEaseOutCubic = (u) => 1 - (1 - u) ** 3;

  // The ticket's shape: rounded corners, a half-circle notch at each end of the perforation, and between the
  // notches a column of small holes, with jagged bridges of paper between them that tear differently each time
  function tkGeometry(W, H){
    const sc = W / 340, seam = Math.round(W * 0.7), n = 10, r = 1.9 * sc, notch = 9 * sc, corner = 14 * sc;
    const gap = (H - 2 * notch) / n;
    const holes = Array.from({ length: n }, (_, i) => notch + gap * (i + 0.5));
    const bridges = [];
    for(let i = 0; i <= n; i++){
      const y0 = i === 0 ? notch : holes[i - 1] + r, y1 = i === n ? H - notch : holes[i] - r;
      const k = 2 + Math.floor(Math.random() * 3), pts = [];
      for(let j = 1; j <= k; j++) pts.push([seam + tkRand(-1.8, 1.8) * sc, y0 + ((y1 - y0) * (j + tkRand(-0.3, 0.3))) / (k + 1)]);
      bridges.push({ y0, y1, pts, top: seam, bottom: seam });
    }
    return { W, H, sc, seam, n, holes, r, notch, corner, bridges };
  }
  // The two halves' outlines. stretch pulls the holes taller as the paper takes the strain.
  function tkOutlines(G, stretch){
    const { W, H, seam, holes, r, notch, corner: R, bridges } = G;
    const rx = r * (1 - 0.2 * stretch), ry = r * (1 + 0.8 * stretch);
    // points along an arc of radius rad around (cx, cy), from angle a0 to a1 in degrees
    const arc = (cx, cy, rad, a0, a1) => { const out = []; for(let k = 0; k <= 6; k++){ const a = ((a0 + ((a1 - a0) * k) / 6) * Math.PI) / 180; out.push([cx + rad * Math.cos(a), cy + rad * Math.sin(a)]); } return out; };
    const down = [], up = [];
    bridges.forEach((b, i) => {
      down.push([b.top, b.y0], ...b.pts, [b.bottom, b.y1]);
      if(i < holes.length){
        const cy = holes[i];
        for(let k = 1; k < 6; k++){ const a = -Math.PI / 2 + (Math.PI * k) / 6; down.push([seam - rx * Math.cos(a), cy + ry * Math.sin(a)]); }
      }
    });
    for(let i = bridges.length - 1; i >= 0; i--){
      const b = bridges[i];
      up.push([b.bottom, b.y1], ...b.pts.slice().reverse(), [b.top, b.y0]);
      if(i > 0){
        const cy = holes[i - 1];
        for(let k = 1; k < 6; k++){ const a = Math.PI / 2 - (Math.PI * k) / 6; up.push([seam + rx * Math.cos(a), cy + ry * Math.sin(a)]); }
      }
    }
    const main = [...arc(R, R, R, 180, 270), ...arc(seam, 0, notch, 180, 90), ...down, ...arc(seam, H, notch, 270, 180), ...arc(R, H - R, R, 90, 180)];
    const stub = [...up, ...arc(seam, 0, notch, 90, 0), ...arc(W - R, R, R, 270, 360), ...arc(W - R, H - R, R, 0, 90), ...arc(seam, H, notch, 0, -90)];
    const poly = (pts) => `polygon(${pts.map(([x, y]) => `${x.toFixed(2)}px ${y.toFixed(2)}px`).join(',')})`;
    return { main: poly(main), stub: poly(stub) };
  }
  // The torn side of each bridge: a whiter rim where the paper's core shows, and a few loose fibers
  function tkEdgeSvg(G, side){
    const { W, H, sc } = G, out = side === 'main' ? 1 : -1;
    const groups = G.bridges.map((b, i) => {
      const pts = [[b.top, b.y0], ...b.pts, [b.bottom, b.y1]];
      let hairs = '';
      for(let k = 0; k < 4; k++){
        const s = pts[1 + Math.floor(Math.random() * (pts.length - 2))] || pts[0];
        const a = tkRand(-0.9, 0.9), len = tkRand(1.2, 3.4) * sc;
        hairs += `<line x1="${s[0].toFixed(2)}" y1="${s[1].toFixed(2)}" x2="${(s[0] + out * Math.cos(a) * len).toFixed(2)}" y2="${(s[1] + Math.sin(a) * len).toFixed(2)}"/>`;
      }
      return `<g data-bridge="${i}" style="opacity:0"><polyline points="${pts.map(p => p.map(v => v.toFixed(2)).join(',')).join(' ')}"/>${hairs}</g>`;
    }).join('');
    return `<svg class="tk-edge" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">${groups}</svg>`;
  }

  // Sound: paper tearing as short crackles of filtered noise that follow the rip's bursts, then a soft thud
  let tkCtx = null, tkNoise = null;
  function tkAudio(){
    const AC = window.AudioContext || window.webkitAudioContext;
    if(!AC) return null;
    try {
      if(!tkCtx){
        tkCtx = new AC();
        tkNoise = tkCtx.createBuffer(1, tkCtx.sampleRate, tkCtx.sampleRate);
        const d = tkNoise.getChannelData(0);
        for(let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      if(tkCtx.state === 'suspended') tkCtx.resume();
      return tkCtx;
    } catch(e){ return null; }
  }
  function tkTearSound(segs, thudAt){
    const ac = tkAudio();
    if(!ac) return;
    const t0 = ac.currentTime + 0.01, out = ac.createGain();
    out.gain.value = 0.6;
    out.connect(ac.destination);
    const env = (gain, at, peak, len) => { gain.gain.setValueAtTime(0.0001, at); gain.gain.exponentialRampToValueAtTime(peak, at + 0.003); gain.gain.exponentialRampToValueAtTime(0.0001, at + len); };
    segs.forEach(({ t0: a, t1: b }) => {
      const start = t0 + a / 1000, end = t0 + b / 1000;
      // the body of the rip: a soft rush under the crackles
      const body = ac.createBufferSource(), low = ac.createBiquadFilter(), bg = ac.createGain();
      body.buffer = tkNoise; low.type = 'lowpass'; low.frequency.value = 1400;
      env(bg, start, 0.22, end - start + 0.03);
      body.connect(low); low.connect(bg); bg.connect(out);
      body.start(start, Math.random() * 0.5, end - start + 0.05);
      // the crackles: dense and uneven
      for(let t = start; t < end; t += tkRand(0.004, 0.013)){
        const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), len = tkRand(0.006, 0.02);
        src.buffer = tkNoise; f.type = 'bandpass'; f.frequency.value = tkRand(1600, 4600); f.Q.value = 0.9;
        env(g, t, tkRand(0.2, 0.9), len);
        src.connect(f); f.connect(g); g.connect(out);
        src.start(t, Math.random() * 0.9, len + 0.01);
      }
    });
    if(thudAt == null) return;
    const at = t0 + thudAt / 1000, o = ac.createOscillator(), og = ac.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(130, at);
    o.frequency.exponentialRampToValueAtTime(52, at + 0.14);
    env(og, at, 0.45, 0.22);
    o.connect(og); og.connect(out);
    o.start(at); o.stop(at + 0.26);
  }
  // A haptic tap: vibrate where there is one; on iPhone, flipping a hidden switch control gives a light tap
  function tkHaptic(ms){
    if(!window.matchMedia('(pointer: coarse)').matches) return;
    try {
      if(navigator.vibrate){ navigator.vibrate(ms); return; }
      const label = document.createElement('label'), input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      label.setAttribute('aria-hidden', 'true');
      label.style.display = 'none';
      label.appendChild(input);
      document.head.appendChild(label);
      label.click();
      label.remove();
    } catch(e){ /* no haptics here */ }
  }

  // Tearing by hand: how far a pull of d pixels has torn. Each bridge holds while the strain builds over the
  // first half of its share of the pull, then gives. tkPullFor is the reverse, to pick up a half-torn ticket.
  const tkGive = (x) => x < 0.55 ? 0.1 * (x / 0.55) : 0.1 + 0.9 * ((x - 0.55) / 0.45) ** 0.7;
  function tkPullTear(d, unit, nb){
    const u = Math.max(0, d) / unit, i = Math.floor(u), x = u - i, give = tkGive(x);
    if(i >= nb) return { p: nb, strain: 0 };
    return { p: i + give, strain: x < 0.55 ? x / 0.55 : 1 - (give - 0.1) / 0.9 }; // the strain eases off as it gives
  }
  function tkPullFor(p, unit){
    const i = Math.floor(p), g = p - i;
    const x = g < 0.1 ? (g / 0.1) * 0.55 : 0.55 + 0.45 * ((g - 0.1) / 0.9) ** (1 / 0.7);
    return (i + x) * unit;
  }

  // A barcode that belongs to this stub: its bars come from the movie's id
  function tkBarcode(key){
    let h = 2166136261;
    for(const ch of String(key)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    let s = h >>> 0;
    const rnd = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    let x = 0, bars = '';
    while(x < 72){ const w = 1 + Math.floor(rnd() * 3); bars += `<rect x="${x}" width="${w}" height="20"/>`; x += w + 1 + Math.floor(rnd() * 2); }
    return `<svg class="tk-barcode" viewBox="0 0 ${x} 20" preserveAspectRatio="none" aria-hidden="true">${bars}</svg>`;
  }

  function playTicketTear(m, number){
    if(tkActive) tkActive.end();
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const W = Math.round(Math.min(340, window.innerWidth * 0.86)), H = Math.round(W * 0.5);
    const G = tkGeometry(W, H), sc = G.sc;
    const d = parseDate(m.date);
    const when = d ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
    const seat = m.seatRow && m.seatNumber ? `Seat ${m.seatRow}${m.seatNumber}` : 'Admit one';
    const field = (label, value) => `<div class="tk-field"><span>${label}</span><b>${escapeHtml(value)}</b></div>`;
    const face = `
      <div class="tk-face">
        <div class="tk-stubbg" style="left:${G.seam}px"></div>
        <div class="tk-crease" style="left:${G.seam}px"></div>
        <div class="tk-print" style="width:${G.seam}px">
          <div class="tk-head">
            <div class="tk-poster"><span>${escapeHtml(initials(m.title || '?'))}</span>${m.posterPath ? `<img src="${TMDB_IMG}${m.posterPath}" alt="" draggable="false">` : ''}</div>
            <div class="tk-headtext">
              <div class="tk-kicker">A-List</div>
              <div class="tk-title">${escapeHtml(m.title || 'Untitled')}</div>
              ${m.theater ? `<div class="tk-place">${escapeHtml(m.theater)}</div>` : ''}
            </div>
          </div>
          <div class="tk-fields">${when ? field('Date', when) : ''}${m.time ? field('Time', fmtTime(m.time)) : ''}${field('Price', fmtMoney(Number(m.price) || 0))}</div>
        </div>
        <div class="tk-stubprint" style="left:${G.seam}px; width:${W - G.seam}px">
          <div class="tk-label">Stub</div>
          <div class="tk-no">${String(number).padStart(3, '0')}</div>
          <div class="tk-seat">${escapeHtml(seat)}</div>
          ${tkBarcode(m.id || m.title || '')}
        </div>
      </div>`;
    const lines = tkOutlines(G, 0);
    const layer = document.createElement('div');
    layer.className = 'tk-layer';
    layer.innerHTML = `
      <button type="button" class="visually-hidden">${escapeHtml(`Added ${m.title || 'Untitled'}. Put the ticket away`)}</button>
      <div class="tk" aria-hidden="true" style="--sc:${sc.toFixed(3)}; width:${W}px; height:${H}px">
        <div class="tk-part tk-stub-part"><div class="tk-paper" style="clip-path:${lines.stub}">${face}</div>${tkEdgeSvg(G, 'stub')}</div>
        <div class="tk-part tk-main-part"><div class="tk-paper" style="clip-path:${lines.main}">${face}</div>${tkEdgeSvg(G, 'main')}</div>
        <div class="tk-hint">Drag the stub to tear</div>
      </div>`;
    document.body.appendChild(layer);
    // A poster that fails to load leaves the title's initials in its place
    layer.querySelectorAll('.tk-poster img').forEach(img => img.addEventListener('error', () => img.remove()));
    const tk = layer.querySelector('.tk'), mainPart = layer.querySelector('.tk-main-part'), stubPart = layer.querySelector('.tk-stub-part');
    const papers = layer.querySelectorAll('.tk-paper'), hint = layer.querySelector('.tk-hint');
    const edges = [...layer.querySelectorAll('.tk-edge g')];
    const showEdges = (count) => edges.forEach(g => { g.style.opacity = Number(g.dataset.bridge) < count ? '1' : '0'; });

    const timers = [];
    let raf = 0, done = false;
    const state = { end(){
      if(done) return;
      done = true;
      cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
      document.removeEventListener('keydown', onKey);
      layer.remove();
      if(tkActive === state) tkActive = null;
      rollTotals(); // the savings were waiting for it
    } };
    tkActive = state;
    // Only a drag tears it. Escape puts it away (for a keyboard), but no tap or click does, so a drag that
    // starts a little off the ticket can't lose it
    const dismiss = () => { if(done) return; layer.classList.add('tk-out'); timers.push(setTimeout(state.end, 180)); };
    // Someone using VoiceOver can't drag the stub, so there is a button that only it can find. It has the focus on a
    // phone, where the form gave it up; on a computer the title field keeps it.
    const away = layer.querySelector('button');
    away.addEventListener('click', () => { dismiss(); $('addMovieBtn').focus({ preventScroll: true }); });
    if(document.activeElement === document.body) away.focus({ preventScroll: true });
    const onKey = (e) => { if(e.key === 'Escape') dismiss(); };
    document.addEventListener('keydown', onKey);

    if(reduce){
      layer.addEventListener('pointerdown', dismiss);
      // Fade in, split in two, fade out
      tk.style.transform = 'rotate(-2deg)';
      layer.classList.add('tk-still');
      timers.push(setTimeout(() => {
        showEdges(G.bridges.length);
        stubPart.style.transform = `translate(${(10 * sc).toFixed(1)}px, 0)`;
        tkHaptic(12);
        if(tkSoundOn()) tkTearSound([{ t0: 0, t1: 70 }], 140);
      }, 450));
      timers.push(setTimeout(dismiss, 1300));
      return;
    }

    const nb = G.bridges.length;
    const feel = { angle: tkRand(13, 19), tilt: -tkRand(2, 3), pull: tkRand(3, 4.5), jerk: tkRand(2, 4) };
    const home = tabsOn.matches && currentTab !== 'stubs' ? lensBtn('stubs') : null; // on a phone the ticket goes to its tab
    const flight = 420, hold = home ? 400 : 480, exitLen = home ? 480 : 280, slack = 14 * sc, unit = 7.5 * sc;
    const Y0 = Math.min(window.innerHeight * 0.6, 420);
    const pivot = (x, y, a) => `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${a.toFixed(3)}deg) translate(${(-x).toFixed(2)}px, ${(-y).toFixed(2)}px)`;
    const cx = (G.seam + W) / 2, cy = H / 2;
    const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
    const specks = [];
    let lastStretch = -1, lastShown = -1, lastT = 0, tug = 0;
    const start = performance.now(), now = () => performance.now() - start;
    // Where the tear stands. mode: 'wait' (for a hand), 'drag', 'settle' (let go partway, waiting for the
    // next drag), 'free' (the stub has let go). torn counts the bridges that have given and never goes back;
    // p is where the stub hangs now, which a drag can swing back.
    let mode = 'wait', torn = 0, p = 0, ten = 0, tenTo = 0, strain = 0, tR = Infinity, toss = null, settle = null;
    // The stub tugs to show where to pull: twice at first, every few seconds while it waits, and after any tap
    const nudges = [700, 1800];
    const lastNudge = (t) => {
      let n = t >= 3800 ? 3800 + Math.floor((t - 3800) / 4000) * 4000 : -1e9;
      for(const n0 of nudges) if(n0 <= t && n0 > n) n = n0;
      return n;
    };
    let hinted = false;
    const remind = () => { nudges.push(now()); hinted = true; tkHaptic(6); };

    const release = (t, v) => {
      mode = 'free'; tR = t; toss = v; torn = p = nb; strain = 0;
      tkHaptic(7);
      if(v && tkSoundOn()) tkTearSound([], flight - 40); // a drag's crackles played as it went; this is the thud
    };

    // The hand: press the stub and drag it away to tear. A tap anywhere, or a drag that misses the stub, only
    // tugs the stub and shows the hint.
    let grab = null, lastBreak = -1e9;
    const trail = [];
    layer.addEventListener('pointerdown', (e) => {
      if(done || grab) return; // one hand at a time: a second finger changes nothing
      e.preventDefault();
      if(mode === 'free') return; // already torn off: it puts itself away
      // A finger that lands just off the ticket's edge still has the stub
      const r = tk.getBoundingClientRect(), m = 36;
      const near = e.clientX >= r.left - m && e.clientX <= r.right + m && e.clientY >= r.top - m && e.clientY <= r.bottom + m;
      const stubX = r.left + (r.width - W) / 2 + G.seam - 24 * sc;
      grab = { id: e.pointerId, x: e.clientX, y: e.clientY, onStub: near && e.clientX >= stubX, moved: false, base: 0 };
      try { layer.setPointerCapture(e.pointerId); } catch(err){ /* still works without capture */ }
      if(tkSoundOn()) tkAudio(); // wake the audio while this counts as a tap
    });
    layer.addEventListener('pointermove', (e) => {
      if(!grab || e.pointerId !== grab.id || done) return;
      const dx = e.clientX - grab.x, dy = e.clientY - grab.y;
      if(!grab.moved && Math.hypot(dx, dy) > 6){
        grab.moved = true;
        if(grab.onStub && (mode === 'wait' || mode === 'settle')){
          mode = 'drag';
          grab.base = torn > 0 ? slack + tkPullFor(p, unit) : 0; // a half-torn stub picks up where it hangs
          trail.length = 0;
          tkHaptic(10);
          layer.classList.add('tk-grabbing');
        }
      }
      if(mode !== 'drag') return;
      const t = now();
      trail.push([t, e.clientX, e.clientY]);
      while(trail.length > 2 && t - trail[0][0] > 90) trail.shift();
      // pulling down and away from the ticket tears it
      const d = grab.base + 0.55 * dx + 0.85 * dy, r = tkPullTear(d - slack, unit, nb);
      tenTo = clamp(d / slack, 0, 1);
      p = r.p; strain = r.strain;
      if(p > torn){
        const before = Math.floor(torn);
        torn = p;
        if(Math.floor(torn) > before && torn < nb && t - lastBreak > 35){
          lastBreak = t;
          tkHaptic(6);
          if(tkSoundOn()) tkTearSound([{ t0: 0, t1: tkRand(18, 34) }]);
        }
      }
      if(torn >= nb){
        // thrown with the speed of the last few moves
        const a = trail[0], z = trail[trail.length - 1], dt = Math.max(16, z[0] - a[0]);
        release(t, { x: clamp(((z[1] - a[1]) / dt) * 180, 18 * sc, 150 * sc), y: clamp(((z[2] - a[2]) / dt) * 180, -30 * sc, 150 * sc) });
        layer.classList.remove('tk-grabbing');
      }
    });
    const letGo = (e, tap) => {
      if(!grab || e.pointerId !== grab.id || done) return;
      if(mode === 'drag'){
        // let go partway: the stub settles where the tear left it and waits for the next drag
        const t = now();
        mode = 'settle'; settle = { t, p: Math.min(nb, p + 0.3 * strain), ten }; strain = 0;
      } else if(tap && (mode === 'wait' || mode === 'settle')) remind();
      layer.classList.remove('tk-grabbing');
      grab = null;
      // Torn off: the page works again. The ticket itself still stops a tap, which would land on a field behind it.
      if(mode === 'free'){ layer.style.pointerEvents = 'none'; papers[1].style.pointerEvents = 'auto'; }
    };
    layer.addEventListener('pointerup', (e) => letGo(e, true));
    layer.addEventListener('pointercancel', (e) => letGo(e, false));

    const frame = () => {
      if(done) return;
      const t = now(), dt = t - lastT;
      lastT = t;
      // 1. Presentation: up from below, a little past its spot, then settled with a tilt
      const rise = tkEaseOutBack(Math.min(1, t / 300));
      // 2. Waiting for a hand: the stub gives a little tug now and then (and eases out of it when grabbed)
      let nudge = 0;
      if((mode === 'wait' || mode === 'settle') && !grab){ const u = (t - lastNudge(t)) / 420; if(u > 0 && u < 1) nudge = Math.sin(Math.PI * u) ** 2; }
      tug += (nudge - tug) * Math.min(1, dt / 50);
      if(mode === 'wait'){
        ten = 0.35 * tug;
      } else if(mode === 'drag'){
        ten += (tenTo - ten) * Math.min(1, dt / 45);
      } else if(mode === 'settle'){
        const u = tkEaseOutCubic(Math.min(1, (t - settle.t) / 260));
        p = settle.p + (torn - settle.p) * u;
        ten = settle.ten * (1 - u);
      }
      const free = mode === 'free', frac = p / nb;
      // the ticket leans toward the tearing hand, and snaps back when the stub lets go
      const tkX = free ? feel.pull * sc * Math.exp(-(t - tR) / 60) : feel.pull * sc * ten;
      const stretch = free ? 0 : Math.max(ten * (1 - frac * 1.6), strain * 0.8);
      if(Math.abs(stretch - lastStretch) > 0.02){
        lastStretch = stretch;
        const o = tkOutlines(G, stretch);
        papers[0].style.clipPath = o.stub;
        papers[1].style.clipPath = o.main;
      }
      const shown = Math.floor(torn + 0.4);
      if(shown !== lastShown){ lastShown = shown; showEdges(shown); }
      const exitAt = tR + flight + hold, exit = clamp((t - exitAt) / exitLen, 0, 1);
      tk.style.opacity = String(Math.min(1, t / 120) * (1 - (home ? clamp((exit - 0.93) / 0.07, 0, 1) : exit)));
      let outX = 0, outY = 14 * exit, size = 1;
      if(home && exit > 0){
        // It lifts a little, then drops into the Stubs tab, smaller and smaller
        const b = home.getBoundingClientRect(), fall = exit * exit * (1.9 * exit - 0.9);
        outX = (b.left + b.width / 2 - tk.offsetLeft - W / 2) * exit * exit * (3 - 2 * exit);
        outY = (b.top + b.height * 0.36 - tk.offsetTop - H / 2) * fall;
        size = 1 - 0.92 * exit ** 2.2;
      }
      tk.style.transform = `translate(${(tkX + outX).toFixed(2)}px, ${(Y0 * (1 - rise) + outY).toFixed(2)}px) rotate(${(-9 + (feel.tilt + 9) * rise).toFixed(3)}deg) scale(${size.toFixed(4)})`;
      tk.style.setProperty('--crease', (free ? 0 : ten * (1 - frac)).toFixed(3));
      layer.style.setProperty('--dim', (0.22 * Math.min(1, t / 250) * (1 - exit)).toFixed(3));
      hint.classList.toggle('tk-hint-on', (mode === 'wait' || mode === 'settle') && (t > 650 || hinted));
      // The stub: hinged at the tear's tip as it runs down, then free
      if(!free){
        const angle = 1.2 * ten + (feel.angle - 1.2) * (Math.min(nb, p + 0.3 * strain) / nb) ** 0.85 + 2.2 * tug; // strain: the paper stretches a little before it gives
        stubPart.style.transform = pivot(G.seam, H * frac, angle);
        stubPart.style.setProperty('--lift', ten.toFixed(3)); // the lift shows in the stub's deeper shadow
      } else {
        // 3. Release and flight: out and down (thrown the way the hand went), turning and shrinking as it goes
        const f = Math.min(1, (t - tR) / flight), fe = tkEaseOutCubic(f);
        const dx = (toss ? toss.x : 34 * sc) * fe, dy = (toss ? toss.y * fe : -24 * sc * 4 * f * (1 - f)) + 140 * sc * f * f;
        stubPart.style.transform = `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px) ${pivot(G.seam, H, feel.angle)} ${pivot(cx, cy, 22 * fe)} translate(${cx}px, ${cy}px) scale(${(1 - 0.2 * fe).toFixed(3)}) translate(${-cx}px, ${-cy}px)`;
        stubPart.style.opacity = String(f < 0.45 ? 1 : Math.max(0, 1 - (f - 0.45) / 0.55));
        // The ticket jerks back as the stub lets go, then springs to rest in a few shrinking swings
        const s = t - tR, snap = Math.min(1, s / 25);
        const x = -feel.jerk * sc * (s < 25 ? snap : Math.exp(-(s - 25) / 110) * Math.cos((2 * Math.PI * (s - 25)) / 170));
        const wob = 1.3 * Math.exp(-s / 120) * Math.sin((2 * Math.PI * s) / 190);
        mainPart.style.transform = `translate(${x.toFixed(2)}px, 0) ${pivot(G.seam / 2, H / 2, wob)}`;
        // 4. Aftermath: paper specks shake loose from the tear and fall
        if(!specks.length){
          for(let i = 0; i < 12; i++){
            const el = document.createElement('i');
            el.className = i % 2 ? 'tk-speck tk-speck-red' : 'tk-speck';
            const size = tkRand(2, 4.2) * sc;
            el.style.width = `${size.toFixed(1)}px`;
            el.style.height = `${(size * tkRand(0.5, 1)).toFixed(1)}px`;
            tk.appendChild(el);
            specks.push({ el, x: G.seam + tkRand(-2, 2) * sc, y: tkRand(0.05, 0.95) * H, vx: tkRand(-40, 70) * sc, vy: tkRand(-90, -15) * sc, spin: tkRand(-500, 500), life: tkRand(450, 800), born: t });
          }
        }
        specks.forEach(k => {
          const age = (t - k.born) / 1000, x2 = k.x + k.vx * age, y2 = k.y + k.vy * age + 450 * sc * age * age;
          k.el.style.transform = `translate(${x2.toFixed(1)}px, ${y2.toFixed(1)}px) rotate(${(k.spin * age).toFixed(0)}deg)`;
          k.el.style.opacity = String(Math.max(0, 1 - ((t - k.born) / k.life) ** 2));
        });
      }
      if(t >= exitAt + exitLen){
        state.end();
        if(home) home.querySelector('svg').animate([{ scale: '1' }, { scale: '1.3 1.18', offset: 0.35 }, { scale: '0.94', offset: 0.7 }, { scale: '1' }], { duration: 380, easing: 'ease-out' }); // caught
      }
      else raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  }

  // Ticket Tear Sound in the menu: on unless turned off. Turning it on plays the sound once.
  function applySoundSetting(){
    const v = tkSoundOn() ? 'on' : 'off';
    document.querySelectorAll('#soundToggle .theme-toggle-btn').forEach(btn => {
      const on = btn.dataset.soundValue === v;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  document.querySelectorAll('#soundToggle .theme-toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      remember(LS_SOUND, btn.dataset.soundValue);
      applySoundSetting();
      if(btn.dataset.soundValue === 'on') tkTearSound([{ t0: 0, t1: 60 }, { t0: 100, t1: 150 }, { t0: 180, t1: 220 }], 330);
    });
  });
  applySoundSetting();

  let lastSaveAt = 0;
  $('addMovieBtn').addEventListener('click', () => {
    // The second tap of a double tap lands on the form the first one just emptied: skip it, rather than
    // ask for a price. A form filled in again, however quickly, still saves.
    if(Date.now() - lastSaveAt < 800 && !$('moviePrice').value) return;
    const title = $('movieTitle').value.trim();
    const date = $('movieDate').value;
    const time = $('movieTime').value;
    const price = toCents(parseFloat($('moviePrice').value));
    const fee = parseFloat($('movieFee').value) || 0;
    const theater = $('movieTheater').value.trim().replace(/\s+/g, ' ');

    splitSeatInput();
    const seatRow = $('seatRow').value;
    const seatNumberRaw = $('seatNumber').value.trim();
    let seatNumber = null;
    if(seatRow || seatNumberRaw){
      if(!SEAT_ROW_RE.test(seatRow)){
        showFormError('Enter the seat row as a letter from A to Z, or a doubled letter from AA to ZZ, or clear the seat.', $('seatRow'));
        return;
      }
      seatNumber = Number(seatNumberRaw);
      if(!isSeatInRange(seatRow, seatNumber)){
        showFormError(`Enter a seat number from 1 to ${MAX_SEAT}, or clear the seat.`, $('seatNumber'));
        return;
      }
    }
    if(!price || price <= 0){
      showFormError('Enter what the ticket would have cost.', $('moviePrice'));
      return;
    }
    if(fee < 0){
      showFormError('Enter a fee of 0 or more, or leave it blank.', $('movieFeeBtn'));
      return;
    }

    if(date && !parseDate(date)){
      showFormError('Check the date: use a four-digit year.', $('movieDate'));
      return;
    }

    const movies = loadMovies();
    const meta = editingId
      ? selectedMovie // the details shown under the title while editing are the ones saved
      : (selectedMovie && selectedMovie.title.toLowerCase() === title.toLowerCase() ? selectedMovie : null);
    const entry = {
      id: editingId || (Date.now() + '-' + Math.random().toString(36).slice(2,7)),
      title: title || 'Untitled',
      date: date || '',
      time: time || '',
      price: price,
      fee: fee,
      theater: theater,
      seatRow: seatRow,
      seatNumber: seatNumber,
      posterPath: meta ? meta.posterPath : '',
      director: meta ? meta.director : '',
      genres: meta ? meta.genres : [],
      runtime: meta ? meta.runtime : null,
      rating: meta ? meta.rating : null,
      releaseDate: meta ? meta.releaseDate : ''
    };
    const existingIndex = editingId ? movies.findIndex(m => String(m.id) === String(editingId)) : -1;
    if(existingIndex >= 0) movies[existingIndex] = entry;
    else movies.push(entry);
    if(!saveMovies(movies)){ showFormError(STORE_FULL); return; }
    lastSaveAt = Date.now();

    // The theater stays filled in, since the next movie is usually at the same place
    const wasEditing = Boolean(editingId);
    resetMovieForm();
    if(editingId) exitEdit();
    // On a phone, focusing the title would bring the keyboard back up over the confirmation
    if(window.matchMedia('(pointer: coarse)').matches){ if(document.activeElement) document.activeElement.blur(); }
    else $('movieTitle').focus();
    render();
    flashSubmit(wasEditing ? 'Saved ✓' : 'Added ✓');
    if(storeOff) showFormError(STORE_OFF);
    if(!wasEditing) playTicketTear(entry, movies.length);
  });

  $('saveSubBtn').addEventListener('click', () => {
    // A price typed without a From date would be dropped, so ask for the date instead of saying "Saved"
    const undated = subDraft.findIndex(p => p.priced && !p.start && !p.end);
    if(undated >= 0) $(`periodStart${undated}`).focus();
    const problem = undated >= 0 ? `Not saved: pick a From date for period ${undated + 1}.`
      : saveSub({ periods: normalizePeriods(subDraft) }) ? '' : STORE_FULL;
    if(problem){
      $('cyclesHint').textContent = problem;
      $('cyclesHint').classList.add('hint-warn');
      return;
    }
    initSubDraft();
    renderPeriodEditor();
    render();
    $('saveSubBtn').textContent = 'Saved ✓';
    setTimeout(() => $('saveSubBtn').textContent = 'Save Subscription Info', 1200);
  });

  // Allow Enter key to submit movie form from any of its fields
  ['movieTitle','movieTheater','movieDate','moviePrice','seatRow','seatNumber'].forEach(id => {
    $(id).addEventListener('keydown', (e) => {
      // An Enter that picked a search suggestion was already handled by the dropdown
      if(e.key === 'Enter' && !e.defaultPrevented){ e.preventDefault(); $('addMovieBtn').click(); }
    });
  });

  // ===== Wrapped: one year at the movies, told as a story of slides =====
  // The look: a near-black base, glowing contour lines like a topographic map, film grain and heavy type.
  // Each slide's landscape is drawn from its own data (a hill for every week you went, a peak for every month,
  // a globe around the year). The lines ripple outward at the pace you went to the movies, and a tap sends a ripple.
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const PERSONAS = {
    'Morning': { name: 'The Early Bird', blurb: 'First show of the day and the whole theater to yourself. You know the secret.', palette: 'gold' },
    'Afternoon': { name: 'The Matinee Regular', blurb: 'Sunshine outside, the big screen inside. Afternoons are made for movies.', palette: 'gold' },
    'Evening': { name: 'The Prime-Time Regular', blurb: 'Dinner, then a movie. You go when the big shows go.', palette: 'pink' },
    'Late night': { name: 'The Night Owl', blurb: 'The later the showtime, the better the movie. The city sleeps and you are at the movies.', palette: 'violet' }
  };
  const SLOT_SHOWS = { 'Morning': 'A morning show', 'Afternoon': 'An afternoon show', 'Evening': 'An evening show', 'Late night': 'A late-night show' };
  const WRAPPED_MAX_ROWS = 6; // stats on the summary card, so the saved picture never runs out of room
  const TMDB_IMG_LG = 'https://image.tmdb.org/t/p/w342'; // posters in Wrapped are big enough to need more pixels

  // Years with dated movies, newest first
  function wrappedYears(movies){
    return [...new Set(movies.map(m => parseDate(m.date)).filter(Boolean).map(d => d.getFullYear()))].sort((a, b) => b - a);
  }
  // Days since 1970 by calendar date, so daylight saving can't move a day into another week.
  // 1970-01-01 was a Thursday, so adding 3 starts every week on a Monday.
  const dayNumber = (d) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
  const weekNumber = (d) => Math.floor((dayNumber(d) + 3) / 7);
  const ranked = (counts) => [...counts.entries()].sort((a, b) => b[1] - a[1]); // ties keep their first-seen order
  const bump = (counts, key) => counts.set(key, (counts.get(key) || 0) + 1);

  // The membership bills dated inside the year
  function billsInYear(periods, year){
    let count = 0, cost = 0;
    billsByMonth(periods).forEach((b, key) => {
      if(!key.startsWith(`${year}-`)) return;
      count += b.count;
      cost += b.cost;
    });
    return { count, cost };
  }

  function computeWrapped(year){
    const movies = loadMovies()
      .filter(m => { const d = parseDate(m.date); return d && d.getFullYear() === year; })
      .sort((a, b) => `${a.date} ${a.time || ''}`.localeCompare(`${b.date} ${b.time || ''}`)); // oldest first
    const w = { year, movies, count: movies.length };
    w.ticketValue = movies.reduce((s, m) => s + Number(m.price || 0) + Number(m.fee || 0), 0);
    w.fees = movies.reduce((s, m) => s + Number(m.fee || 0), 0);
    const bills = billsInYear(loadSub().periods, year);
    w.bills = bills.count;
    w.subCost = bills.cost;
    w.net = toCents(w.ticketValue - w.subCost);
    w.minutes = movies.reduce((s, m) => s + (Number(m.runtime) || 0), 0);
    w.withRuntime = movies.filter(m => Number(m.runtime) > 0).length;

    // When: months, weekdays, the biggest day, and the longest run of weeks with a movie
    w.months = new Array(12).fill(0);
    w.weekdays = new Array(7).fill(0);
    const days = new Map(), weeks = new Map();
    movies.forEach(m => {
      const d = parseDate(m.date);
      w.months[d.getMonth()] += 1;
      w.weekdays[d.getDay()] += 1;
      bump(days, m.date);
      const week = weekNumber(d);
      if(!weeks.has(week)) weeks.set(week, []);
      weeks.get(week).push(m);
    });
    w.topMonthCount = Math.max(...w.months);
    w.topMonths = w.months.map((c, i) => c === w.topMonthCount ? i : -1).filter(i => i >= 0);
    w.topWeekdayCount = Math.max(...w.weekdays);
    w.topWeekdays = w.weekdays.map((c, i) => c === w.topWeekdayCount ? i : -1).filter(i => i >= 0);
    const [bestDate, bestCount] = ranked(days)[0]; // the earliest day with the most movies
    w.bestDay = { date: bestDate, count: bestCount };
    const weekList = [...weeks.keys()].sort((a, b) => a - b);
    let streak = { length: 0 }, runStart = 0;
    weekList.forEach((week, i) => {
      if(i === 0 || week !== weekList[i - 1] + 1) runStart = i;
      if(i - runStart + 1 > streak.length) streak = { length: i - runStart + 1, from: weekList[runStart], to: week };
    });
    w.streak = streak.length;
    w.streakFirst = weeks.get(streak.from)[0];
    w.streakLast = weeks.get(streak.to).slice(-1)[0];
    // The landscape of the year: movies in each week, and how many a week on average (it sets the ripple's pace)
    w.firstWeek = weekNumber(new Date(year, 0, 1));
    w.weeks = weekList.map(week => ({ week, count: weeks.get(week).length }));
    const today = new Date();
    const daysSoFar = year === today.getFullYear() ? dayNumber(today) - dayNumber(new Date(year, 0, 1)) + 1 : 365;
    w.perWeek = movies.length / (Math.max(7, daysSoFar) / 7);

    // Where
    w.theaters = computeLocationStats(movies).theaters;

    // Showtimes: the time of day picks the showtime type; a tie goes to the later time of day
    w.hours = movies.map(m => showtimeHour(m.time)).filter(h => h !== null);
    if(w.hours.length){
      const slotCounts = TIME_SLOTS.map(() => 0);
      w.hours.forEach(h => { slotCounts[TIME_SLOTS.findIndex(s => h < s.until)] += 1; });
      const top = Math.max(...slotCounts);
      const slot = TIME_SLOTS[slotCounts.lastIndexOf(top)];
      w.slot = slot.name;
      w.persona = { ...PERSONAS[slot.name], range: slot.range, share: top / w.hours.length };
      const hourCounts = new Map();
      w.hours.forEach(h => bump(hourCounts, h));
      w.topHour = ranked(hourCounts)[0][0];
    }

    // Seats (only ones inside the heatmap's theater size)
    const seated = movies.filter(m => isSeatInRange(m.seatRow, Number(m.seatNumber)));
    w.seated = seated.length;
    if(seated.length){
      const seats = new Map(), rows = new Map();
      seated.forEach(m => {
        const label = seatLabel(m);
        const seat = seats.get(label) || { label, row: rowToIndex(m.seatRow), number: Number(m.seatNumber), count: 0 };
        seat.count += 1;
        seats.set(label, seat);
        bump(rows, m.seatRow);
      });
      w.seats = [...seats.values()].sort((a, b) => b.count - a.count); // ties keep their first-seen order
      w.topSeat = w.seats[0].label;
      w.topSeatCount = w.seats[0].count;
      [w.topRow, w.topRowCount] = ranked(rows)[0];
      w.avgRow = seated.reduce((s, m) => s + rowToIndex(m.seatRow), 0) / seated.length;
    }

    // What
    const genres = new Map();
    movies.forEach(m => (Array.isArray(m.genres) ? m.genres : []).forEach(g => bump(genres, g)));
    w.genres = ranked(genres);
    w.longest = movies.reduce((best, m) => Number(m.runtime) > (best ? Number(best.runtime) : 0) ? m : best, null);
    w.runtimes = movies.map(m => Number(m.runtime)).filter(r => r > 0).sort((a, b) => b - a);
    w.first = movies[0];
    w.last = movies[movies.length - 1];

    // Who: directors, most movies first, then the most time spent with them
    const directors = new Map();
    movies.forEach(m => {
      const name = String(m.director || '').trim();
      if(!name) return;
      if(!directors.has(name)) directors.set(name, []);
      directors.get(name).push(m);
    });
    w.directors = [...directors.entries()].map(([name, list]) => {
      const rated = list.filter(m => Number(m.rating) > 0);
      return {
        name,
        count: list.length,
        minutes: list.reduce((s, m) => s + (Number(m.runtime) || 0), 0),
        rating: rated.length ? rated.reduce((s, m) => s + Number(m.rating), 0) / rated.length : 0,
        poster: (list.slice().reverse().find(m => m.posterPath) || {}).posterPath || '',
        movies: list // in the order you saw them
      };
    }).sort((a, b) => b.count - a.count || b.minutes - a.minutes);

    w.personality = computePersonality(w);
    w.twin = computeTwin(w);
    return w;
  }

  // Your movie personality: a few leanings from your stubs, each one between two sides. The strongest
  // names you and the next strongest describes you, like "The After-Dark Loyalist".
  const shortGenre = (g) => g === 'Science Fiction' ? 'Sci-Fi' : g;
  function computePersonality(w){
    if(w.count < 3) return null;
    const traits = [];
    const add = (n, hits, left, right) => {
      if(n < 3) return; // too few stubs with this detail to say
      const share = hits / n;
      traits.push({ share, left, right, side: share >= 0.5 ? left : right, strength: Math.abs(share - 0.5) * 2 });
    };
    // New releases or catching up: seen within two weeks of release, or before it at an early screening
    const gaps = w.movies.map(m => { const r = parseDate(m.releaseDate); return r ? dayNumber(parseDate(m.date)) - dayNumber(r) : null; }).filter(g => g !== null);
    add(gaps.length, gaps.filter(g => g <= 14).length,
      { label: 'New releases', adj: 'Opening-Week', noun: 'Premiere Chaser', line: 'You catch new movies in their first two weeks.' },
      { label: 'Catching up', adj: 'Slow-Burn', noun: 'Catch-Up Artist', line: 'You let the opening crowds pass and see movies later in their run.' });
    if(w.genres.length){
      const withGenres = w.movies.filter(m => Array.isArray(m.genres) && m.genres.length).length;
      const [genre, n] = w.genres[0];
      add(withGenres, n,
        { label: genre, adj: `${shortGenre(genre)}-Loving`, noun: `${shortGenre(genre)} Devotee`, line: `${genre} was in ${Math.round((n / withGenres) * 100)}% of your movies.` },
        { label: 'Mixed genres', adj: 'Eclectic', noun: 'Genre Hopper', line: `You moved between ${w.genres.length} genres.` });
    }
    if(w.theaters.length){
      const top = w.theaters[0];
      add(w.theaters.reduce((s, t) => s + t.count, 0), top.count,
        { label: 'One theater', adj: 'Hometown', noun: 'Loyalist', line: `${top.name} is your home base.` },
        { label: 'Many theaters', adj: 'Roaming', noun: 'Theater Hopper', line: `You spread your visits across ${w.theaters.length} theaters.` });
    }
    add(w.hours.length, w.hours.filter(h => h < 17).length,
      { label: 'Daytime', adj: 'Daylight', noun: 'Matinee Idol', line: 'Most of your shows started before 5 PM.' },
      { label: 'Nighttime', adj: 'After-Dark', noun: 'Moonlighter', line: 'Most of your shows started at 5 PM or later.' });
    // Back to back: another movie within two days (the movies are in date order)
    const days = w.movies.map(m => dayNumber(parseDate(m.date)));
    add(days.length, days.filter((d, i) => (i > 0 && d - days[i - 1] <= 2) || (i < days.length - 1 && days[i + 1] - d <= 2)).length,
      { label: 'Back to back', adj: 'Marathon', noun: 'Binger', line: 'You like your movies in bunches, two days apart or less.' },
      { label: 'Spread out', adj: 'Steady', noun: 'Creature of Habit', line: 'You spaced your movies out at an even pace.' });
    if(traits.length < 2) return null;
    const byStrength = traits.slice().sort((a, b) => b.strength - a.strength); // ties keep the order above
    const [first, second] = byStrength;
    return { name: `The ${second.side.adj} ${first.side.noun}`, blurb: `${first.side.line} ${second.side.line}`, traits: byStrength.slice(0, 4) };
  }

  // Your movie twin: the one movie most like your year as a whole, by genre, length, rating, showtime, day and theater
  function computeTwin(w){
    if(w.count < 3) return null;
    const avg = (list) => list.length ? list.reduce((s, v) => s + v, 0) / list.length : 0;
    const topGenres = w.genres.slice(0, 3).map(g => g[0]);
    const avgRuntime = Math.round(avg(w.movies.map(m => Number(m.runtime)).filter(v => v > 0)));
    const avgRating = avg(w.movies.map(m => Number(m.rating)).filter(v => v > 0));
    const home = w.theaters.length ? w.theaters[0].key : '';
    const movieNight = w.topWeekdays.length <= 2;
    let best = null;
    w.movies.forEach(m => {
      const traits = [];
      const genres = Array.isArray(m.genres) ? m.genres : [];
      if(topGenres.length && genres.length){
        const hit = genres.includes(topGenres[0]) ? topGenres[0] : genres.find(g => topGenres.includes(g));
        traits.push({ score: hit === topGenres[0] ? 1 : hit ? 0.75 : 0, text: hit === topGenres[0] ? `${hit}, your top genre` : `${hit}, one of your top genres` });
      }
      const runtime = Number(m.runtime);
      if(avgRuntime && runtime > 0) traits.push({ score: Math.max(0, 1 - Math.abs(runtime - avgRuntime) / 60), text: `${fmtHours(runtime)}, close to your ${fmtHours(avgRuntime)} average` });
      const rating = Number(m.rating);
      if(avgRating && rating > 0) traits.push({ score: Math.max(0, 1 - Math.abs(rating - avgRating) / 2), text: `Rated ${rating.toFixed(1)}, close to your ${avgRating.toFixed(1)} average` });
      const hour = showtimeHour(m.time);
      if(w.slot && hour !== null){
        const slot = TIME_SLOTS.find(s => hour < s.until).name;
        traits.push({ score: slot === w.slot ? 1 : 0, text: `${SLOT_SHOWS[slot]}, like most of yours` });
      }
      const day = parseDate(m.date).getDay();
      if(movieNight) traits.push({ score: w.topWeekdays.includes(day) ? 1 : 0, text: `On a ${WEEKDAYS[day]}, your movie night` });
      if(home && theaterKey(m.theater)) traits.push({ score: theaterKey(m.theater) === home ? 1 : 0, text: `At ${m.theater.trim()}, your home theater` });
      if(traits.length < 3) return;
      const match = traits.reduce((s, t) => s + t.score, 0) / traits.length;
      if(!best || match > best.match) best = { movie: m, match, traits };
    });
    if(!best || best.match < 0.5) return null;
    best.reasons = best.traits.filter(t => t.score >= 0.75).sort((a, b) => b.score - a.score).slice(0, 3).map(t => t.text);
    return best;
  }

  // ===== Wrapped terrain: glowing contour lines traced over a landscape made from the slide's data =====
  // Three colors per palette, from the low ground to the peaks. Each slide picks one.
  const WR_PALETTES = {
    ember: ['#FF2D55', '#FF7A1A', '#FFE04D'],
    lime: ['#1E9BFF', '#2BF5A0', '#DFFF3A'],
    pink: ['#7B3DFF', '#FF3DB4', '#FFA27A'],
    aqua: ['#3D5BFF', '#3DE1FF', '#D2FFF4'],
    violet: ['#4B2BFF', '#B44DFF', '#FF8BF0'],
    gold: ['#FF4D1F', '#FFB020', '#FFF59A'],
    holo: ['#3DE1FF', '#FF3DB4', '#DFFF3A']
  };
  const WR_RGB = Object.fromEntries(Object.entries(WR_PALETTES).map(([k, cols]) => [k, cols.map(c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)))]));
  const WR_BG = '#07070A';
  const WR_LEVEL_BASE = 0.06, WR_LEVEL_STEP = 0.07, WR_LEVELS = 20; // contour heights
  const WR_OUT = [0, 0];
  const wrSmooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const wrEase = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  // The size unit for hills and globes: the width, or about half the height on a wide, short screen
  const wrUnit = (W, H) => Math.min(W, H * 0.55);

  // Gradient noise for the gentle ripples between the hills (the same pattern every time)
  const WR_PERM = (() => {
    const a = Array.from({ length: 256 }, (_, i) => i);
    let s = 20261;
    for(let i = 255; i > 0; i--){ s = (s * 16807) % 2147483647; const j = s % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    return Uint8Array.from(a.concat(a));
  })();
  const wrGrad = (h, dx, dy) => ((h & 1) ? -dx : dx) + ((h & 2) ? -dy : dy);
  function wrNoise(x, y){
    const X = Math.floor(x), Y = Math.floor(y), xf = x - X, yf = y - Y, xi = X & 255, yi = Y & 255, P = WR_PERM;
    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10), v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
    const n00 = wrGrad(P[P[xi] + yi], xf, yf), n10 = wrGrad(P[P[xi + 1] + yi], xf - 1, yf);
    const n01 = wrGrad(P[P[xi] + yi + 1], xf, yf - 1), n11 = wrGrad(P[P[xi + 1] + yi + 1], xf - 1, yf - 1);
    const a = n00 + (n10 - n00) * u, b = n01 + (n11 - n01) * u;
    return a + (b - a) * v; // about -1 to 1
  }

  // A slide's scene in pixels: hills and a globe from the slide's data, plus any marked element on the slide
  // (data-peak puts a hill under it, data-globe a globe around it). Sizes are in units of wrUnit.
  function wrScene(spec, W, H, root){
    const U = wrUnit(W, H);
    const hill = (x, y, h, s) => ({ x, y, h, k: 1 / (2 * s * s), cut: 9 * s * s });
    const hills = (spec.hills || []).map(b => hill(b.x * W, b.y * H, b.h, b.s * U));
    let globe = spec.globe ? { x: spec.globe.x * W, y: spec.globe.y * H, h: spec.globe.h, r: spec.globe.r * U } : null;
    if(root) root.querySelectorAll('[data-peak], [data-globe]').forEach(el => {
      if(!el.offsetParent) return; // hidden on this screen size
      const c = wrCenter(el, root);
      if(el.dataset.globe) globe = { x: c.x, y: c.y, h: Number(el.dataset.globe), r: Number(el.dataset.r || 0.45) * U };
      else hills.push(hill(c.x, c.y, Number(el.dataset.peak), Number(el.dataset.s || 0.2) * U));
    });
    const top = globe || hills.reduce((a, b) => (!a || b.h > a.h ? b : a), null);
    return {
      tilt: spec.tilt || 0,
      colors: WR_RGB[spec.palette] || WR_RGB.ember,
      hills,
      globe: globe && { ...globe, k: 1 / (globe.r * globe.r) },
      glow: top ? { x: top.x, y: top.y, r: globe ? globe.r * 1.5 : U * 0.75 } : { x: W / 2, y: H * 0.75, r: U * 0.8 }
    };
  }
  // An element's center on the slide, from layout offsets, so rise-in animations don't move it
  function wrCenter(el, root){
    let x = el.offsetWidth / 2, y = el.offsetHeight / 2;
    for(let n = el; n && n !== root; n = n.offsetParent){ x += n.offsetLeft; y += n.offsetTop; }
    return { x, y };
  }
  function wrField(s, x, y){
    let f = 0;
    const hills = s.hills;
    for(let n = 0; n < hills.length; n++){
      const b = hills[n], dx = x - b.x, dy = y - b.y, d2 = dx * dx + dy * dy;
      if(d2 < b.cut) f += b.h * Math.exp(-d2 * b.k);
    }
    const g = s.globe;
    if(g){
      const dx = x - g.x, dy = y - g.y, r = 1 - (dx * dx + dy * dy) * g.k;
      if(r > 0) f += g.h * Math.sqrt(r); // a dome: the lines crowd together at its edge, like a globe
    }
    const cn = s.cone;
    if(cn){
      const dx = x - cn.x, dy = y - cn.y, d = Math.sqrt(dx * dx + dy * dy);
      if(d < cn.r) f += cn.h * (1 - d / cn.r); // a cone: evenly spaced rings
    }
    return f;
  }
  // The color at a height (0 is the low ground, 1 the peaks), part way from the last slide's palette
  function wrColor(cols, hf, fromCols, e){
    const at = (c) => { const p = hf * 2, i = Math.min(1, Math.floor(p)), f = p - i; return [0, 1, 2].map(k => c[i][k] + (c[i + 1][k] - c[i][k]) * f); };
    let rgb = at(cols);
    if(fromCols){ const o = at(fromCols); rgb = rgb.map((v, k) => o[k] + (v - o[k]) * e); }
    return rgb.map(Math.round).join(',');
  }
  // How deep the tilted landscape reaches up the screen: the words above it keep about 380px
  const wrGround = (H) => Math.min(Math.max(H - 380, 0.3 * H), 0.48 * H);
  // Tilts the map back into a landscape you look across, hills standing up out of it. tilt 0 is flat.
  function wrProjector(W, H, tilt){
    if(tilt < 0.001) return null;
    const G = wrGround(H), depth = 1.6 / W, sMin = 1 / (1 + H * depth), lift = 0.42 * G;
    return (x, y, h, out) => {
      const s = 1 / (1 + (H - y) * depth);
      const tx = W / 2 + (x - W / 2) * s * 1.3;
      const ty = H - (G * (1 - s)) / (1 - sMin) - h * lift * s;
      out[0] = x + (tx - x) * tilt;
      out[1] = y + (ty - y) * tilt;
      return out;
    };
  }
  // The spot on the ground under a point on screen (a tap above the land starts at its front edge)
  function wrUnproject(W, H, X, Y){
    const G = wrGround(H), depth = 1.6 / W, sMin = 1 / (1 + H * depth);
    if(Y < H - G * 0.9) return [X, H * 0.95];
    const s = Math.min(1, Math.max(sMin, 1 - ((H - Y) * (1 - sMin)) / G));
    return [W / 2 + (X - W / 2) / (s * 1.3), H - (1 / s - 1) / depth];
  }
  function wrGrid(W, H, step){
    const nx = Math.ceil(W / step) + 1, ny = Math.ceil(H / step) + 1;
    return { W, H, step, nx, ny, F: new Float32Array(nx * ny), segs: Array.from({ length: WR_LEVELS }, () => []) };
  }

  // One frame: the height of the land at every grid point, then the contour lines through it (marching
  // squares), drawn with a soft glow. Morphs from the last slide's scene while mix goes from 0 to 1.
  function paintTerrain(g, T, from, to, mix, t, opts){
    const { W, H, step, nx, ny, F, segs } = T;
    const U = opts.unit || wrUnit(W, H), q = 1.7 / U, sc = U / 400;
    const e = from ? wrEase(mix) : 1;
    const tilt = from ? from.tilt + (to.tilt - from.tilt) * e : to.tilt;
    const proj = wrProjector(W, H, tilt);
    const warp = 11 * sc, ripples = opts.ripples || [];
    for(let j = 0, p = 0; j < ny; j++){
      const y = j * step, yq = y * q;
      for(let i = 0; i < nx; i++, p++){
        const x = i * step, xq = x * q;
        // Wobble the hills a little, so their rings ripple instead of sitting as perfect circles
        const wx = x + wrNoise(xq * 1.6 + t * 0.05, yq * 1.6) * warp;
        const wy = y + wrNoise(xq * 1.6 + 7.31, yq * 1.6 - t * 0.04) * warp;
        let f = wrField(to, wx, wy);
        if(e < 1) f = f * e + wrField(from, wx, wy) * (1 - e);
        let amb = wrNoise(xq - t * 0.03, yq + t * 0.022) * 0.15 + wrNoise(xq * 2.6 + t * 0.045, yq * 2.6 + 3.7) * 0.05;
        // On a tilted landscape the far edge and the sides fade out instead of ending in a hard line
        if(tilt) amb *= 1 - tilt + tilt * wrSmooth(0.1 * H, 0.55 * H, y) * wrSmooth(0, 0.25 * W, Math.min(x, W - x) + 0.25 * W * (y / H) ** 3);
        f += amb;
        for(let r = 0; r < ripples.length; r++){
          const rp = ripples[r], age = t - rp.t;
          if(age < 0 || age > 1.6) continue;
          const dx = x - rp.x, dy = y - rp.y;
          const d = Math.sqrt(dx * dx + dy * dy) - age * 0.95 * U;
          if(d > -0.2 * U && d < 0.2 * U) f += 0.16 * Math.sin(d / (7 * sc)) * Math.exp(-(d * d) / (2 * (0.06 * U) ** 2)) * (1 - age / 1.6);
        }
        F[p] = f;
      }
    }

    const base = WR_LEVEL_BASE + (opts.phase || 0);
    for(let k = 0; k < WR_LEVELS; k++) segs[k].length = 0;
    for(let j = 0; j < ny - 1; j++){
      const y0 = j * step, y1 = y0 + step;
      for(let i = 0; i < nx - 1; i++){
        const p = j * nx + i;
        const a = F[p], b = F[p + 1], c = F[p + nx + 1], d = F[p + nx];
        const lo = Math.min(a, b, c, d), hi = Math.max(a, b, c, d);
        const k0 = Math.max(0, Math.ceil((lo - base) / WR_LEVEL_STEP)), k1 = Math.min(WR_LEVELS - 1, Math.floor((hi - base) / WR_LEVEL_STEP));
        if(k0 > k1) continue;
        const x0 = i * step, x1 = x0 + step;
        for(let k = k0; k <= k1; k++){
          const v = base + k * WR_LEVEL_STEP;
          const code = (a > v ? 8 : 0) | (b > v ? 4 : 0) | (c > v ? 2 : 0) | (d > v ? 1 : 0);
          if(code === 0 || code === 15) continue;
          // Where the level crosses each edge of the cell: top and bottom give x, left and right give y
          const top = x0 + (step * (v - a)) / (b - a), right = y0 + (step * (v - b)) / (c - b);
          const bottom = x0 + (step * (v - d)) / (c - d), left = y0 + (step * (v - a)) / (d - a);
          const s = segs[k];
          switch(code){
            case 1: case 14: s.push(x0, left, bottom, y1); break;
            case 2: case 13: s.push(bottom, y1, x1, right); break;
            case 3: case 12: s.push(x0, left, x1, right); break;
            case 4: case 11: s.push(top, y0, x1, right); break;
            case 6: case 9: s.push(top, y0, bottom, y1); break;
            case 7: case 8: s.push(top, y0, x0, left); break;
            default: // two opposite corners above the level: the cell's middle decides which pair joins
              if((code === 5) === ((a + b + c + d) / 4 > v)){ s.push(top, y0, x0, left); s.push(bottom, y1, x1, right); }
              else { s.push(top, y0, x1, right); s.push(x0, left, bottom, y1); }
          }
        }
      }
    }

    g.globalCompositeOperation = 'source-over';
    if(opts.opaque){ g.fillStyle = WR_BG; g.fillRect(0, 0, W, H); }
    else g.clearRect(0, 0, W, H); // the page's dark base shows through
    // A soft glow of the palette's deepest color under the main shape
    const glow = (s, alpha) => {
      let { x, y } = s.glow;
      const r = s.glow.r;
      if(proj){ proj(x, y, 0, WR_OUT); x = WR_OUT[0]; y = WR_OUT[1]; }
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      const c = s.colors[0].join(',');
      grd.addColorStop(0, `rgba(${c},${(0.3 * alpha).toFixed(3)})`);
      grd.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = grd;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    };
    if(e < 1) glow(from, 1 - e);
    glow(to, e);
    g.globalCompositeOperation = 'lighter'; // overlapping glows add up, like neon
    g.lineCap = 'round';
    for(let k = 0; k < WR_LEVELS; k++){
      const s = segs[k];
      if(!s.length) continue;
      const v = base + k * WR_LEVEL_STEP;
      const hf = Math.min(1, (v - WR_LEVEL_BASE) / 1.1);
      const col = wrColor(to.colors, hf, e < 1 ? from.colors : null, e);
      const alpha = (0.34 + 0.66 * hf) * wrSmooth(WR_LEVEL_BASE, WR_LEVEL_BASE + WR_LEVEL_STEP, v); // the lowest line fades in
      g.beginPath();
      for(let n = 0; n < s.length; n += 4){
        if(proj){
          proj(s[n], s[n + 1], v, WR_OUT); g.moveTo(WR_OUT[0], WR_OUT[1]);
          proj(s[n + 2], s[n + 3], v, WR_OUT); g.lineTo(WR_OUT[0], WR_OUT[1]);
        } else {
          g.moveTo(s[n], s[n + 1]);
          g.lineTo(s[n + 2], s[n + 3]);
        }
      }
      if(!opts.lite){ // a wide, faint pass under each line makes it glow
        g.lineWidth = 5 * sc;
        g.strokeStyle = `rgba(${col},${(alpha * 0.18).toFixed(3)})`;
        g.stroke();
      }
      g.lineWidth = (opts.lite ? 1.8 : 1.5) * sc;
      g.strokeStyle = `rgba(${col},${alpha.toFixed(3)})`;
      g.stroke();
    }
    g.globalCompositeOperation = 'source-over';
    return proj;
  }

  // Film grain, made once: light and dark specks on a transparent tile
  let wrGrainTile = null;
  function wrGrain(){
    if(wrGrainTile) return wrGrainTile;
    const c = document.createElement('canvas');
    c.width = c.height = 160;
    const g = c.getContext('2d');
    const img = g.createImageData(160, 160);
    for(let i = 0; i < img.data.length; i += 4){
      const light = Math.random() > 0.5;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = light ? 255 : 0;
      img.data[i + 3] = Math.random() * (light ? 26 : 40);
    }
    g.putImageData(img, 0, 0);
    return (wrGrainTile = c);
  }

  // The live landscape behind the open story
  const terrain = { canvas: null, g: null, shade: null, W: 0, H: 0, dpr: 1, maxDpr: 2, lite: false, cost: 0, frames: 0, grid: null, from: null, to: null, spec: null, root: null, mixStart: 0, start: 0, last: 0, raf: 0, still: false, pace: 6, ripples: [], anchors: [], anchorsPlaced: false, observer: null };
  function terrainStart(pace){
    const T = terrain;
    T.still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    T.start = performance.now();
    T.pace = pace;
    T.from = T.to = null;
    T.ripples = [];
    T.W = T.H = 0;
    T.cost = T.frames = 0;
    terrainResize();
    if(window.ResizeObserver){
      if(!T.observer) T.observer = new ResizeObserver(terrainResize);
      T.observer.observe(T.canvas.parentElement);
    } else window.addEventListener('resize', terrainResize);
    if(!T.still && !T.raf) T.raf = requestAnimationFrame(terrainLoop);
  }
  function terrainStop(){
    const T = terrain;
    cancelAnimationFrame(T.raf);
    T.raf = 0;
    if(T.observer) T.observer.disconnect();
    window.removeEventListener('resize', terrainResize);
    T.from = T.to = T.spec = T.root = null;
    T.anchors = [];
  }
  function terrainResize(){
    const T = terrain;
    const W = T.canvas.parentElement.offsetWidth, H = T.canvas.parentElement.offsetHeight; // its full size, also while it grows
    if(!W || !H || (W === T.W && H === T.H)) return;
    T.dpr = Math.min(window.devicePixelRatio || 1, T.maxDpr);
    T.canvas.width = W * T.dpr;
    T.canvas.height = H * T.dpr;
    T.W = W;
    T.H = H;
    T.grid = wrGrid(W, H, 8);
    if(T.spec){ T.to = wrScene(T.spec, W, H, T.root); T.from = null; T.anchorsPlaced = false; }
    terrainDraw(performance.now());
  }
  // A new slide: its landscape grows out of the last one
  function terrainShow(spec, root){
    const T = terrain;
    const next = wrScene(spec, T.W, T.H, root);
    T.from = T.to && !T.still ? T.to : null;
    T.to = next;
    T.mixStart = performance.now();
    T.spec = spec;
    T.root = root;
    T.anchors = [...root.querySelectorAll('.wr-anchor')].map(el => ({ el, x: Number(el.dataset.x), y: Number(el.dataset.y), h: Number(el.dataset.h) || 0, w: Number(el.dataset.w) || 0 }));
    T.anchorsPlaced = false;
    if(T.still) terrainDraw(performance.now());
  }
  function terrainLoop(now){
    terrain.raf = requestAnimationFrame(terrainLoop);
    if(now - terrain.last < 30) return; // about 30 frames a second is plenty for slow ripples
    terrain.last = now;
    terrainDraw(now);
  }
  function terrainDraw(now){
    const T = terrain;
    if(!T.to || !T.W) return;
    const t = T.still ? 0 : (now - T.start) / 1000;
    const mix = T.from ? Math.min(1, (now - T.mixStart) / 950) : 1;
    T.ripples = T.ripples.filter(r => t - r.t < 1.6);
    T.g.setTransform(T.dpr, 0, 0, T.dpr, 0, 0);
    const phase = T.still ? 0 : WR_LEVEL_STEP * (1 - ((t / T.pace) % 1)); // falling levels: rings flow outward
    const began = performance.now();
    const proj = paintTerrain(T.g, T.grid, T.from, T.to, mix, t, { phase, ripples: T.ripples, lite: T.lite });
    // A phone that can't keep up drops the glow pass, then draws at a lower resolution. The first frames
    // are skipped (the browser is still warming up), then 30 frames are averaged.
    if(!T.still){
      T.frames += 1;
      if(T.frames > 15) T.cost += performance.now() - began;
      if(T.frames === 45){
        if(T.cost / 30 > 14){
          if(!T.lite) T.lite = true;
          else if(T.maxDpr > 1){ T.maxDpr = 1; T.W = 0; terrainResize(); }
        }
        T.frames = T.cost = 0;
      }
    }
    if(mix < 1 || !T.anchorsPlaced){
      wrPlaceAnchors(proj, T.from ? wrEase(mix) : 1);
      T.anchorsPlaced = mix >= 1;
    }
    if(mix >= 1) T.from = null;
  }
  // Labels that sit on the landscape (x and y are fractions of the slide, h the height of the land there)
  function wrPlaceAnchors(proj, grow){
    const T = terrain;
    T.anchors.forEach(a => {
      let x = a.x * T.W, y = a.y * T.H;
      if(proj){ proj(x, y, a.h * grow, WR_OUT); x = WR_OUT[0]; y = WR_OUT[1]; }
      a.el.style.left = `${x.toFixed(1)}px`;
      a.el.style.top = `${y.toFixed(1)}px`;
      if(a.w){
        const half = (a.w * T.W) / 2;
        const width = proj ? proj(a.x * T.W + half, a.y * T.H, 0, [0, 0])[0] - proj(a.x * T.W - half, a.y * T.H, 0, [0, 0])[0] : half * 2;
        a.el.style.width = `${width.toFixed(1)}px`;
      }
    });
  }
  // A tap sends a ripple through the land from under the finger
  function terrainRipple(e){
    const T = terrain;
    if(T.still || !T.W || !T.to) return;
    const box = T.canvas.getBoundingClientRect();
    let x = e.clientX - box.left, y = e.clientY - box.top;
    if(T.to.tilt){
      const [gx, gy] = wrUnproject(T.W, T.H, x, y);
      x += (gx - x) * T.to.tilt;
      y += (gy - y) * T.to.tilt;
    }
    T.ripples.push({ x, y, t: (performance.now() - T.start) / 1000 });
    if(T.ripples.length > 4) T.ripples.shift();
  }

  // ===== Wrapped: the slides =====
  // A number that counts up when its slide appears; screen readers get the final value only.
  // Money shows whole dollars here, so the big number fits on one line; the exact amount is in the text.
  const fmtWhole = (v, money) => `${money ? '$' : ''}${Math.round(v).toLocaleString('en-US')}`;
  const wrNum = (value, format) => {
    const text = fmtWhole(value, format === 'money');
    return `<span class="wr-num${text.length >= 6 ? ' long' : ''}" aria-hidden="true" data-count="${value}" data-format="${format}">${text}</span><span class="visually-hidden">${text}</span>`;
  };
  const joinNames = (names) => names.length > 1 ? `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}` : names[0];
  // A label pinned to the landscape: x and y are fractions of the slide, h the height of the hill under it
  const wrTag = (x, y, h, cls, html, extra = '') => `<span class="wr-anchor ${cls}" data-x="${x.toFixed(4)}" data-y="${y.toFixed(4)}" data-h="${h.toFixed(3)}"${extra}>${html}</span>`;
  // A row of peaks along the front of the landscape, one per value, like a mountain-range chart
  function wrRange(values, labels){
    const max = Math.max(...values, 1), n = values.length;
    const hills = [], tags = [];
    values.forEach((v, i) => {
      const x = 0.1 + (0.8 * i) / (n - 1);
      const h = v ? 0.16 + (v / max) * 0.98 : 0;
      if(v) hills.push({ x, y: 0.9, h, s: n > 8 ? 0.028 : 0.042 });
      tags.push(wrTag(x, 0.9, 0, `wr-tag below${v === max ? ' on' : ''}`, labels[i]));
      if(v === max) tags.push(wrTag(x, 0.9, h + 0.05, 'wr-tag above on', String(v)));
    });
    return { hills, tags: tags.join('') };
  }
  const initials = (name) => name.split(/\s+/).filter(Boolean).map(p => Array.from(p)[0]).slice(0, 2).join('').toUpperCase();
  const wrPosterImg = (m) => `<img src="${TMDB_IMG_LG}${escapeHtml(m.posterPath)}" alt="" loading="eager" data-initials="${escapeAttr(initials(m.title || 'U'))}">`;

  // Each slide is { palette, layout, scene, html, anchors }; a slide only appears when the year's data has something to say
  function wrappedSlides(w, years){
    const slides = [];
    const e = escapeHtml;
    const thisYear = w.year === new Date().getFullYear();

    slides.push({ palette: 'ember', layout: 'intro', scene: { scrim: 0 }, html: `
      <div class="wr-kicker">AMC Savings</div>
      <div class="wr-hero" data-globe="1.15" data-r="0.47"><span class="wr-hero-year">${w.year}</span><span class="wr-hero-word">Wrapped</span></div>
      <div class="wr-foot">
        <div class="wr-title">Your year at the movies</div>
        <div class="wr-text">${plural(w.count, 'movie')}, one story. Tap the right side to go on, the left side to go back.</div>
        ${years.length > 1 ? `<div class="wr-years" role="group" aria-label="Pick a year">${years.map(y =>
          `<button type="button" class="wr-chip${y === w.year ? ' on' : ''}" data-wrapped-year="${y}" aria-pressed="${y === w.year}">${y}</button>`).join('')}</div>` : ''}
      </div>` });

    // The first movie of the year, like an opening track
    if(w.count >= 2){
      const m = w.first;
      const when = [fmtDay(m.date), m.time ? fmtTime(m.time) : ''].filter(Boolean).join(' at ');
      slides.push({ palette: 'aqua', layout: 'center', scene: { scrim: 0 }, html: `
        <div class="wr-kicker">Your opening night</div>
        <div class="wr-poster" data-peak="1.05" data-s="0.3">${m.posterPath ? wrPosterImg(m) : `<span class="wr-poster-blank" aria-hidden="true">${e(initials(m.title || 'U'))}</span>`}</div>
        <div class="wr-label">The first movie you saw in ${w.year}</div>
        <div class="wr-title wr-title-lg">${e(m.title || 'Untitled')}</div>
        <div class="wr-text">${e(when)}${m.theater ? ` · ${e(m.theater)}` : ''}</div>
        <div class="wr-text wr-small">${thisYear ? 'Most recent' : 'Last movie'}: ${e(w.last.title || 'Untitled')}, ${fmtDay(w.last.date)}</div>` });
    }

    // A hill for every week with a movie, left to right through the year
    const maxWeek = Math.max(...w.weeks.map(k => k.count));
    const weekHills = w.weeks.map(({ week, count }) => {
      const i = Math.min(52, Math.max(0, week - w.firstWeek));
      return { x: 0.08 + (0.84 * i) / 52, y: 0.76 + 0.018 * ((i * 37) % 11), h: 0.22 + (0.55 * count) / maxWeek, s: 0.045 };
    });
    const missing = w.count - w.withRuntime;
    const hours = w.minutes
      ? `That's ${fmtHours(w.minutes)} in a theater seat${w.minutes >= 1440 ? `, or ${(w.minutes / 1440).toFixed(1)} whole days` : ''}.${missing ? ` (${plural(missing, 'movie')} had no runtime to add.)` : ''}`
      : '';
    slides.push({ palette: 'lime', scene: { tilt: 1, hills: weekHills, scrim: 0.25 }, html: `
      <div class="wr-kicker">This year you saw</div>
      <div class="wr-big">${wrNum(w.count, 'int')}</div>
      <div class="wr-title">${w.count === 1 ? 'movie' : 'movies'} in theaters</div>
      ${hours ? `<div class="wr-text">${hours}</div>` : ''}
      <div class="wr-note">Each hill below is a week you went. The busier the week, the higher it rises.</div>` });

    const perTicket = `Your average ticket was worth ${fmtMoney(w.ticketValue / w.count)}.${w.fees > 0 ? ` You also skipped ${fmtMoney(w.fees)} in convenience fees.` : ''}`;
    const ahead = !w.bills || w.net >= 0;
    const lead = w.bills ? Math.min(1, Math.max(0, w.net / Math.max(w.subCost, 1))) : 0.6;
    const moneyScene = { tilt: 1, scrim: 0.25, hills: ahead
      ? [{ x: 0.64, y: 0.88, h: 0.55 + 0.65 * lead, s: 0.13 }, { x: 0.27, y: 0.94, h: 0.3 + 0.3 * lead, s: 0.08 }]
      : [{ x: 0.5, y: 0.9, h: 0.32, s: 0.1 }] };
    if(w.bills){
      slides.push({ palette: ahead ? 'gold' : 'violet', scene: moneyScene, html: `
        <div class="wr-kicker">${ahead ? 'Your A-List paid off' : 'Your A-List this year'}</div>
        <div class="wr-big">${wrNum(Math.abs(w.net), 'money')}</div>
        <div class="wr-title">${ahead ? 'saved this year' : 'short of breaking even'}</div>
        <div class="wr-text">${fmtMoney(w.ticketValue)} worth of tickets for ${fmtMoney(w.subCost)} in membership (${plural(w.bills, 'monthly bill')}).${ahead ? '' : ' A few more movies and you come out ahead.'}</div>
        <div class="wr-text">${perTicket}</div>` });
    } else {
      slides.push({ palette: 'gold', scene: moneyScene, html: `
        <div class="wr-kicker">Your tickets were worth</div>
        <div class="wr-big">${wrNum(w.ticketValue, 'money')}</div>
        <div class="wr-text">${perTicket}</div>
        <div class="wr-text">Add your billing periods under Subscription Details to see what your A-List saved you.</div>` });
    }

    const topMonths = w.topMonths.map(i => MONTH_NAMES[i]);
    const months = wrRange(w.months, MONTH_LABELS.map(l => l[0]));
    slides.push({ palette: 'pink', scene: { tilt: 1, hills: months.hills, scrim: 0.25 }, anchors: months.tags, html: `
      <div class="wr-kicker">Your biggest month</div>
      <div class="wr-title wr-title-xl">${topMonths.length > 2 ? `${topMonths.length} months tied` : joinNames(topMonths)}</div>
      <div class="wr-text">${plural(w.topMonthCount, 'movie')}${topMonths.length > 1 ? ' each' : ''}.</div>
      <div class="wr-note">Your year as a mountain range, one peak per month.</div>` });

    if(w.streak >= 2 || w.bestDay.count >= 2){
      const feature = w.bestDay.count === 2 ? 'A double feature!' : w.bestDay.count === 3 ? 'A triple feature!' : 'A true marathon!';
      const bestDayText = `${plural(w.bestDay.count, 'movie')} on ${fmtDay(w.bestDay.date)}. ${feature}`;
      const n = Math.min(w.streak, 18);
      const ridge = w.streak >= 2
        ? Array.from({ length: n }, (_, i) => { const p = i / (n - 1); return { x: 0.12 + 0.76 * p, y: 0.95 - 0.16 * p + 0.03 * Math.sin(i * 1.9), h: 0.55 + 0.25 * Math.sin(i * 0.8 + 1), s: 0.05 }; })
        : [{ x: 0.5, y: 0.88, h: Math.min(1.25, 0.4 * w.bestDay.count), s: 0.09 }];
      slides.push({ palette: 'aqua', scene: { tilt: 1, hills: ridge, scrim: 0.25 }, html: w.streak >= 2 ? `
        <div class="wr-kicker">Your longest streak</div>
        <div class="wr-big">${wrNum(w.streak, 'int')}</div>
        <div class="wr-title">weeks in a row with a movie</div>
        <div class="wr-text">From ${fmtDay(w.streakFirst.date)} to ${fmtDay(w.streakLast.date)}.</div>
        ${w.bestDay.count >= 2 ? `<div class="wr-text">Your biggest day: ${bestDayText}</div>` : ''}` : `
        <div class="wr-kicker">Your biggest day</div>
        <div class="wr-big">${wrNum(w.bestDay.count, 'int')}</div>
        <div class="wr-title">movies in one day</div>
        <div class="wr-text">${fmtDay(w.bestDay.date)}. ${feature}</div>` });
    }

    const topDays = w.topWeekdays.map(i => `${WEEKDAYS[i]}s`);
    const mondayFirst = [1, 2, 3, 4, 5, 6, 0];
    const weekRange = wrRange(mondayFirst.map(i => w.weekdays[i]), mondayFirst.map(i => WEEKDAYS[i][0]));
    slides.push({ palette: 'lime', scene: { tilt: 1, hills: weekRange.hills, scrim: 0.25 }, anchors: weekRange.tags, html: `
      <div class="wr-kicker">Your movie night</div>
      <div class="wr-title wr-title-xl">${topDays.length > 2 ? 'Any day of the week' : joinNames(topDays)}</div>
      <div class="wr-text">${topDays.length > 2 ? `No favorite: ${topDays.length} days tied with ${plural(w.topWeekdayCount, 'movie')} each.` : `${plural(w.topWeekdayCount, 'movie')}${topDays.length > 1 ? ' each' : ''}.`}</div>` });

    // The showtime type: a globe rising like the sun (or moon) at your favorite time of day, left to right
    if(w.persona){
      const sunX = 0.15 + 0.7 * Math.min(1, Math.max(0, (w.topHour - 9) / 16));
      slides.push({ palette: w.persona.palette, scene: { globe: { x: sunX, y: 1.02, r: 0.62, h: 1.1 }, scrim: 0.5 }, html: `
        <div class="wr-kicker">Your showtime</div>
        <div class="wr-title wr-title-xl">${w.persona.name}</div>
        <div class="wr-text">${w.persona.blurb}</div>
        <div class="wr-text">${Math.round(w.persona.share * 100)}% of your showtimes were ${w.persona.range}, and your most common start was the ${fmtHour(w.topHour)} hour.</div>` });
    }

    // Your movie place: a landscape with a peak for each theater and a pin on the one you visit most
    if(w.theaters.length){
      const top = w.theaters[0];
      const detail = w.theaters.length === 1 && top.count === w.count
        ? (w.count === 1 ? 'Your one movie this year.' : `All ${w.count} of your movies.`)
        : `${top.count} of your ${plural(w.count, 'movie')}, across ${plural(w.theaters.length, 'theater')} this year.`;
      const spots = [[0.5, 0.87], [0.2, 0.95], [0.8, 0.93], [0.33, 0.74]];
      const peaks = w.theaters.slice(0, 4).map((t, i) => ({ x: spots[i][0], y: spots[i][1], h: i ? 0.3 + (0.7 * t.count) / top.count : 1.1, s: i ? 0.07 : 0.1 }));
      slides.push({ palette: 'ember', scene: { tilt: 1, hills: peaks, scrim: 0.25 }, anchors: wrTag(0.5, 0.87, 1.12, 'wr-pin', `<b>${plural(top.count, 'visit')}</b><i></i>`), html: `
        <div class="wr-kicker">Your movie place</div>
        <div class="wr-title wr-title-lg">${e(top.name)}</div>
        <div class="wr-text">${detail}</div>
        ${w.theaters.length > 1 ? `<ol class="wr-rank">${w.theaters.slice(0, 3).map(t => `
          <li><span class="wr-rank-name">${e(t.name)}</span>
            <span class="wr-rank-line"><span class="wr-rank-bar" style="width:${(t.count / top.count) * 100}%"></span><span class="wr-rank-count">${t.count}</span></span></li>`).join('')}</ol>` : ''}` });
    }

    // Your seat: the seats you sat in as hills, looking across the theater toward the screen
    if(w.seated){
      const where = w.avgRow <= 5 ? 'Front-row fan: you like the screen up close.'
        : w.avgRow >= 13 ? 'Back-row viewer: you like to take in the whole screen.'
        : 'Middle of the theater: right in the sweet spot.';
      const rowsUsed = w.seats.map(s => s.row), nums = w.seats.map(s => s.number);
      const rMin = Math.min(...rowsUsed), rMax = Math.max(...rowsUsed), nMin = Math.min(...nums), nMax = Math.max(...nums);
      const spot = (s) => ({ x: 0.5 + (0.8 * (s.number - (nMin + nMax) / 2)) / Math.max(nMax - nMin, 8), y: 0.84 + (0.2 * (s.row - (rMin + rMax) / 2)) / Math.max(rMax - rMin, 6) });
      const seatHills = w.seats.slice(0, 40).map(s => ({ ...spot(s), h: 0.2 + (0.5 * s.count) / w.seats[0].count, s: 0.035 }));
      const mine = spot(w.seats[0]);
      const anchors = wrTag(0.5, 0.5, 0, 'wr-screen', '<span>Screen</span>', ' data-w="0.8"')
        + wrTag(mine.x, mine.y, seatHills[0].h + 0.05, 'wr-tag above on', e(w.topSeat));
      slides.push({ palette: 'aqua', scene: { tilt: 1, hills: seatHills, scrim: 0.25 }, anchors, html: w.topSeatCount >= 2 ? `
        <div class="wr-kicker">Your seat</div>
        <div class="wr-big">${e(w.topSeat)}</div>
        <div class="wr-title">${plural(w.topSeatCount, 'time')} this year</div>
        <div class="wr-text">Practically reserved for you. ${where}</div>` : `
        <div class="wr-kicker">Your row</div>
        <div class="wr-big">${e(w.topRow)}</div>
        <div class="wr-title">${w.topRowCount === w.seated ? `every seat you logged` : `${w.topRowCount} of your ${w.seated} seats`}</div>
        <div class="wr-text">${where}</div>` });
    }

    // Your genre map: an island for each of your top genres
    if(w.genres.length){
      const [name, n] = w.genres[0];
      const next = w.genres.slice(1, 3).map(g => e(g[0]));
      const spots = [[0.3, 0.68], [0.72, 0.75], [0.45, 0.88], [0.84, 0.91], [0.15, 0.86]];
      const top5 = w.genres.slice(0, 5);
      const islands = top5.map(([, count], i) => ({ x: spots[i][0], y: spots[i][1], h: 0.35 + (0.75 * count) / n, s: 0.05 + 0.06 * Math.sqrt(count / n) }));
      const tags = top5.map(([g, count], i) => wrTag(spots[i][0], spots[i][1], 0, `wr-tag island${i ? '' : ' on'}`, `${e(g)} <em>${count}</em>`)).join('');
      slides.push({ palette: 'lime', scene: { hills: islands, scrim: 0.5 }, anchors: tags, html: `
        <div class="wr-kicker">Your top genre</div>
        <div class="wr-title wr-title-xl">${e(name)}</div>
        <div class="wr-text">${n} of your ${plural(w.count, 'movie')}.${next.length ? ` Then came ${next.join(' and ')}.` : ''}</div>
        <div class="wr-note">Your genre map: the more movies, the bigger the island.</div>` });
    }

    // Your top director, dealt out as trading cards: one card for each of their movies you saw
    const director = w.directors[0];
    if(director && director.count >= 2){
      const MAX_CARDS = 6;
      const dealt = director.count > MAX_CARDS ? director.movies.slice(0, MAX_CARDS - 1) : director.movies;
      const rest = director.count - dealt.length;
      const day = (iso) => { const d = parseDate(iso); return d ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''; };
      const card = (m, i) => {
        const rating = Number(m.rating) > 0 ? Number(m.rating).toFixed(1) : '';
        return `
        <div class="wr-card" style="--i:${i}">
          <div class="wr-card-art">${m.posterPath ? wrPosterImg(m) : `<span aria-hidden="true">${e(initials(m.title || '?'))}</span>`}${rating ? `<b class="wr-card-rating" aria-label="Rated ${rating}">★ ${rating}</b>` : ''}</div>
          <div class="wr-card-name">${e(m.title || 'Untitled')}</div>
          <div class="wr-card-line"><span>${day(m.date)}</span>${m.runtime ? `<b>${fmtHours(Number(m.runtime))}</b>` : ''}</div>
        </div>`;
      };
      const more = rest ? `
        <div class="wr-card wr-card-more" style="--i:${dealt.length}"><strong>+${rest}</strong> <small>more</small></div>` : '';
      slides.push({ palette: 'pink', scene: { scrim: 0.5 }, html: `
        <div class="wr-kicker">Your top director</div>
        <div class="wr-title wr-title-lg">${e(director.name)}</div>
        <div class="wr-text">You saw ${plural(director.count, 'movie')} by them${director.minutes ? `, ${fmtHours(director.minutes)} in all` : ''}. ${rest ? `Here are the first ${dealt.length}, in the order you saw them.` : 'Here they are, in the order you saw them.'}</div>
        <div class="wr-cards${dealt.length + (rest ? 1 : 0) === 2 ? ' c2' : ''}" data-peak="0.75" data-s="0.42">${dealt.map(card).join('')}${more}</div>` });
    }

    // Your longest sit: the tallest peak, next to your next two longest
    if(w.longest){
      const m = w.longest;
      const peaks = w.runtimes.slice(0, 3).map((r, i) => ({ x: [0.5, 0.26, 0.75][i], y: [0.88, 0.95, 0.93][i], h: (1.1 * r) / w.runtimes[0], s: 0.085 }));
      slides.push({ palette: 'gold', scene: { tilt: 1, hills: peaks, scrim: 0.25 }, html: `
        <div class="wr-kicker">Your longest sit</div>
        <div class="wr-title wr-title-lg">${e(m.title || 'Untitled')}</div>
        <div class="wr-big wr-big-sm">${fmtHours(Number(m.runtime))}</div>
        <div class="wr-text">On ${fmtDay(m.date)}${m.theater ? ` at ${e(m.theater)}` : ''}.</div>` });
    }

    // Your movie twin: you and the movie most like your year, rings running into each other
    if(w.twin){
      const m = w.twin.movie, pct = Math.round(w.twin.match * 100);
      slides.push({ palette: 'violet', layout: 'center', scene: { scrim: 0 }, html: `
        <div class="wr-kicker">Your movie twin</div>
        <div class="wr-twin" aria-hidden="true">
          <span class="wr-twin-you" data-peak="0.85" data-s="0.17">You</span>
          <span class="wr-twin-pct">${pct}%</span>
          <span class="wr-twin-movie" data-peak="0.85" data-s="0.17">${m.posterPath ? wrPosterImg(m) : `<span>${e(initials(m.title || 'U'))}</span>`}</span>
        </div>
        <div class="wr-title wr-title-lg">${e(m.title || 'Untitled')}</div>
        <div class="wr-text">A ${pct}% match. Of your ${plural(w.count, 'movie')}, this one is the most like your year.</div>
        ${w.twin.reasons.length ? `<ul class="wr-traits">${w.twin.reasons.map(r => `<li>${e(r)}</li>`).join('')}</ul>` : ''}` });
    }

    // Your movie personality: the type, and a meter for each leaning behind it
    if(w.personality){
      const p = w.personality;
      const meters = p.traits.map(t => {
        const leftOn = t.share >= 0.5, pos = (1 - t.share) * 100, pct = Math.round((leftOn ? t.share : 1 - t.share) * 100);
        return `<div class="wr-meter">
          <div class="wr-meter-ends"><span${leftOn ? ' class="on"' : ''}>${e(t.left.label)}${leftOn ? ` ${pct}%` : ''}</span><span${leftOn ? '' : ' class="on"'}>${e(t.right.label)}${leftOn ? '' : ` ${pct}%`}</span></div>
          <div class="wr-meter-track" aria-hidden="true"><span class="wr-meter-fill" style="left:${Math.min(pos, 50).toFixed(1)}%;width:${Math.abs(pos - 50).toFixed(1)}%"></span><span class="wr-meter-dot" style="left:${pos.toFixed(1)}%"></span></div>
        </div>`;
      }).join('');
      const spots = [[0.2, 0.9], [0.44, 0.8], [0.66, 0.92], [0.86, 0.82]];
      const hills = p.traits.map((t, i) => ({ x: spots[i][0], y: spots[i][1], h: 0.4 + 0.8 * t.strength, s: 0.07 }));
      slides.push({ palette: 'holo', scene: { hills, scrim: 0.55 }, html: `
        <div class="wr-kicker">Your movie personality</div>
        <div class="wr-title wr-title-xl">${e(p.name)}</div>
        <div class="wr-text">${e(p.blurb)}</div>
        <div class="wr-meters">${meters}</div>` });
    }

    // The summary card, also drawn as a picture for Save image
    const rows = [['Movies', String(w.count)]];
    if(w.minutes) rows.push(['Hours watched', String(Math.round(w.minutes / 60))]);
    rows.push(w.bills ? [w.net >= 0 ? 'Saved' : 'Short of even', fmtMoney(Math.abs(w.net))] : ['Ticket value', fmtMoney(w.ticketValue)]);
    if(w.genres.length) rows.push(['Top genre', w.genres[0][0]]);
    if(w.theaters.length) rows.push(['Home theater', w.theaters[0].name]);
    rows.push(['Biggest month', topMonths.length > 2 ? 'A tie' : topMonths[0]]);
    if(w.seated && w.topSeatCount >= 2) rows.push(['Your seat', w.topSeat]);
    w.summaryRows = rows.slice(0, WRAPPED_MAX_ROWS);
    w.type = w.personality ? ['Movie personality', w.personality.name] : w.persona ? ['Showtime', w.persona.name] : null;
    slides.push({ palette: 'ember', summary: true, scene: { scrim: 0 }, html: `
      <div class="wr-sumhead">
        <div class="wr-kicker">AMC Savings</div>
        <div class="wr-hero sm" data-globe="1.1" data-r="0.36"><span class="wr-hero-year">${w.year}</span><span class="wr-hero-word">Wrapped</span></div>
        <div class="wr-label">My year at the movies</div>
      </div>
      <div class="wr-sumbody">
        ${w.type ? `<div class="wr-type"><span>${w.type[0]}</span><strong>${e(w.type[1])}</strong></div>` : ''}
        <dl class="wr-summary">${w.summaryRows.map(([label, value]) => `<div><dt>${label}</dt><dd>${e(value)}</dd></div>`).join('')}</dl>
        <div class="wr-actions">
          <button type="button" class="wr-action" data-wrapped-action="save">Save image</button>
          <button type="button" class="wr-action ghost" data-wrapped-action="replay">Watch again</button>
          <button type="button" class="wr-action ghost" data-wrapped-action="close">Done</button>
        </div>
      </div>` });
    return slides;
  }

  let wrapped = null; // the open story: { w, years, slides, index, image }
  function wrappedDialog(){
    let el = $('wrapped');
    if(el) return el;
    el = document.createElement('div');
    el.id = 'wrapped';
    el.className = 'wrapped';
    el.hidden = true;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'Your year at the movies');
    // The two tap halves are real buttons, under the slide text, so taps anywhere on a slide move the story
    el.innerHTML = `
      <div class="wr-story">
        <canvas class="wr-terrain" aria-hidden="true"></canvas>
        <div class="wr-shade" aria-hidden="true"></div>
        <div class="wr-progress" aria-hidden="true"></div>
        <button type="button" class="wr-zone wr-prev" data-wrapped-action="prev" aria-label="Previous slide"></button>
        <button type="button" class="wr-zone wr-next" data-wrapped-action="next" aria-label="Next slide"></button>
        <div class="wr-slide" aria-live="polite"></div>
        <button type="button" class="wr-close" data-wrapped-action="close" aria-label="Close Wrapped">&times;</button>
      </div>`;
    document.body.appendChild(el);
    const story = el.querySelector('.wr-story');
    terrain.canvas = el.querySelector('.wr-terrain');
    terrain.g = terrain.canvas.getContext('2d');
    terrain.shade = el.querySelector('.wr-shade');
    story.style.setProperty('--wr-grain', `url("${wrGrain().toDataURL()}")`);
    story.addEventListener('pointerdown', terrainRipple);
    el.addEventListener('click', (e) => {
      if(e.target === el){ closeWrapped(); return; } // the dark backdrop around the story on a computer
      const year = e.target.closest('[data-wrapped-year]');
      if(year){ openWrapped(Number(year.dataset.wrappedYear)); return; }
      const btn = e.target.closest('[data-wrapped-action]');
      if(!btn || !wrapped) return;
      const action = btn.dataset.wrappedAction;
      if(action === 'next') showWrappedSlide(wrapped.index + 1);
      else if(action === 'prev') showWrappedSlide(wrapped.index - 1);
      else if(action === 'replay') showWrappedSlide(0);
      else if(action === 'close') closeWrapped();
      else if(action === 'save') saveWrappedImage(btn);
    });
    el.addEventListener('keydown', (e) => {
      if(!wrapped) return;
      if(e.key === 'Escape'){ e.preventDefault(); closeWrapped(); }
      else if(e.key === 'ArrowRight'){ e.preventDefault(); showWrappedSlide(wrapped.index + 1); }
      else if(e.key === 'ArrowLeft'){ e.preventDefault(); showWrappedSlide(wrapped.index - 1); }
      else if(e.key === 'Tab'){
        // Keep Tab inside the story while it's open
        const stops = [...el.querySelectorAll('button')].filter(b => b.offsetParent !== null);
        const first = stops[0], last = stops[stops.length - 1];
        if(e.shiftKey && document.activeElement === first){ e.preventDefault(); last.focus(); }
        else if(!e.shiftKey && document.activeElement === last){ e.preventDefault(); first.focus(); }
      }
    });
    return el;
  }

  function openWrapped(year){
    const years = wrappedYears(loadMovies());
    if(!years.length) return;
    if(!years.includes(year)) year = years[0];
    const el = wrappedDialog();
    const w = computeWrapped(year);
    wrapped = { w, years, slides: wrappedSlides(w, years), index: 0, image: null };
    // The rings ripple outward once every 3 to 9 seconds: faster the more often you went
    const pace = Math.min(9, Math.max(3, 9 - 3 * w.perWeek));
    if(el.hidden){
      el.hidden = false;
      document.documentElement.classList.add('wrapped-open');
      terrainStart(pace);
      openStep('wrapped');
    } else terrain.pace = pace;
    showWrappedSlide(0);
    wrappedGrowsFromCard();
    el.querySelector('.wr-next').focus({ preventScroll: true });
  }
  // The story grows out of its card on the Home tab, and goes back into it (style.css moves it)
  function wrappedGrowsFromCard(){
    const story = $('wrapped').querySelector('.wr-story'), card = $('wrappedBtn').getBoundingClientRect();
    const left = (window.innerWidth - story.offsetWidth) / 2, top = (window.innerHeight - story.offsetHeight) / 2;
    story.style.transformOrigin = card.height ? `${card.left + card.width / 2 - left}px ${card.top + card.height / 2 - top}px` : '';
  }
  function closeWrapped(){
    const el = $('wrapped');
    if(!el || el.hidden) return;
    wrappedGrowsFromCard();
    el.hidden = true;
    document.documentElement.classList.remove('wrapped-open');
    terrainStop();
    wrapped = null;
    btnLandRun();
    if($('wrappedBtn')) $('wrappedBtn').focus({ preventScroll: true });
    closeStep();
  }

  function showWrappedSlide(i){
    if(i < 0 || i >= wrapped.slides.length) return;
    wrapped.index = i;
    const el = $('wrapped');
    const slide = wrapped.slides[i];
    const last = i === wrapped.slides.length - 1;
    const story = el.querySelector('.wr-story');
    story.dataset.palette = slide.palette;
    WR_PALETTES[slide.palette].forEach((c, k) => story.style.setProperty(`--wr-c${k + 1}`, c));
    el.querySelector('.wr-progress').innerHTML = wrapped.slides.map((s, k) => `<span${k <= i ? ' class="done"' : ''}></span>`).join('');
    el.querySelector('.wr-prev').setAttribute('aria-disabled', i === 0 ? 'true' : 'false');
    el.querySelector('.wr-next').setAttribute('aria-disabled', last ? 'true' : 'false');
    el.querySelector('.wr-next').setAttribute('aria-label', last ? 'Last slide' : `Next slide, ${i + 2} of ${wrapped.slides.length}`);
    const box = el.querySelector('.wr-slide');
    const hadFocus = box.contains(document.activeElement); // its buttons go away with the old slide
    box.className = `wr-slide ${slide.layout || 'top'}`;
    box.innerHTML = `<div class="wr-content">${slide.html}</div>${slide.anchors ? `<div class="wr-anchors" aria-hidden="true">${slide.anchors}</div>` : ''}`;
    if(hadFocus) el.querySelector('.wr-next').focus({ preventScroll: true }); // so the arrow keys and Escape still work
    terrainShow({ ...slide.scene, palette: slide.palette }, box);
    terrain.shade.style.opacity = slide.scene.scrim ?? 0.5; // shade at the top, behind the words
    countUp(box);
    // Draw the summary picture once the slide has settled, so it's ready before Save is tapped
    if(slide.summary && !wrapped.image){
      const open = wrapped;
      setTimeout(() => { if(wrapped === open && !open.image) open.image = wrappedImage(open.w); }, 1100);
    }
  }

  function countUp(root){
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    root.querySelectorAll('.wr-num').forEach(el => {
      const target = Number(el.dataset.count);
      const money = el.dataset.format === 'money';
      const show = (v) => { el.textContent = fmtWhole(v, money); };
      const start = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - start) / 900);
        show(target * (1 - Math.pow(1 - t, 3)));
        if(t < 1 && el.isConnected) requestAnimationFrame(step);
      };
      show(0);
      requestAnimationFrame(step);
    });
  }

  // The summary as a 1080x1920 picture, the size of a phone story: the year inside a contour globe
  async function wrappedImage(w){
    try { await Promise.all(['250px "Archivo Black"', '500 34px "IBM Plex Mono"', '600 46px "Public Sans"'].map(f => document.fonts.load(f))); }
    catch(e){ /* the picture falls back to system fonts */ }
    const W = 1080, H = 1920;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    const scene = wrScene({ palette: 'ember', globe: { x: 0.5, y: 0.3, r: 0.43, h: 1.15 } }, W, H, null);
    paintTerrain(g, wrGrid(W, H, 12), null, scene, 1, 0, { phase: 0, opaque: true });
    const vignette = g.createRadialGradient(540, 960, 430, 540, 960, 1240);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,0.55)');
    g.fillStyle = vignette;
    g.fillRect(0, 0, W, H);
    const [, c2, c3] = WR_PALETTES.ember;
    const spaced = (px) => { if('letterSpacing' in g) g.letterSpacing = `${px}px`; };
    // Shrinks the font, then trims with an ellipsis, until the text fits
    const fit = (text, maxWidth, size, family) => {
      let s = size;
      do { g.font = `${s}px ${family}`; s -= 4; } while(g.measureText(text).width > maxWidth && s >= 40);
      let t = text;
      while(g.measureText(t).width > maxWidth && t.length > 2) t = t.slice(0, -2) + '…';
      return t;
    };
    // A long value gets two lines before it's trimmed
    const fitLines = (text, maxWidth, size, family) => {
      g.font = `${size - 16}px ${family}`;
      const words = text.split(' ');
      if(g.measureText(text).width <= maxWidth || words.length < 2) return [fit(text, maxWidth, size, family)];
      let best = 1;
      for(let i = 1; i < words.length; i++){
        const a = g.measureText(words.slice(0, i).join(' ')).width, b = g.measureText(words.slice(i).join(' ')).width;
        const bestA = g.measureText(words.slice(0, best).join(' ')).width, bestB = g.measureText(words.slice(best).join(' ')).width;
        if(Math.max(a, b) < Math.max(bestA, bestB)) best = i;
      }
      const first = words.slice(0, best).join(' '), second = words.slice(best).join(' ');
      let s = size - 8;
      do { g.font = `${s}px ${family}`; s -= 2; } while(Math.max(g.measureText(first).width, g.measureText(second).width) > maxWidth && s >= 36);
      return [first, second].map(t => { let out = t; while(g.measureText(out).width > maxWidth && out.length > 2) out = out.slice(0, -2) + '…'; return out; });
    };
    const gradient = (x0, x1) => { const grd = g.createLinearGradient(x0, 0, x1, 0); grd.addColorStop(0, c2); grd.addColorStop(1, c3); return grd; };
    // A dark pool behind the year, so the lines ring it and the words still read
    const pool = g.createRadialGradient(540, 650, 0, 540, 650, 430);
    pool.addColorStop(0, 'rgba(7,7,10,0.85)');
    pool.addColorStop(1, 'rgba(7,7,10,0)');
    g.fillStyle = pool;
    g.fillRect(0, 0, W, H);
    g.textAlign = 'center';
    g.fillStyle = '#F5F5F7';
    g.font = '500 34px "IBM Plex Mono", monospace';
    spaced(8);
    g.fillText('AMC SAVINGS', 540, 110);
    spaced(-6);
    g.font = '250px "Archivo Black", sans-serif';
    g.fillText(String(w.year), 540, 650);
    spaced(2);
    g.font = '116px "Archivo Black", sans-serif';
    g.fillText('WRAPPED', 540, 780);
    spaced(0);
    g.fillStyle = 'rgba(245,245,247,0.85)';
    g.font = '600 46px "Public Sans", sans-serif';
    g.fillText('My year at the movies', 540, 1090);
    let y = 1185;
    if(w.type){
      g.fillStyle = 'rgba(245,245,247,0.62)';
      g.font = '500 30px "IBM Plex Mono", monospace';
      spaced(5);
      g.fillText(w.type[0].toUpperCase(), 540, y);
      spaced(0);
      const name = fit(w.type[1], 920, 80, '"Archivo Black", sans-serif');
      const width = g.measureText(name).width;
      g.fillStyle = gradient(540 - width / 2, 540 + width / 2);
      g.fillText(name, 540, y + 94);
      y += 190;
    }
    g.textAlign = 'left';
    w.summaryRows.forEach(([label, value], i) => {
      const x = i % 2 ? 576 : 96, top = y + Math.floor(i / 2) * 162;
      g.fillStyle = 'rgba(245,245,247,0.62)';
      g.font = '500 28px "IBM Plex Mono", monospace';
      spaced(4);
      g.fillText(label.toUpperCase(), x, top);
      spaced(0);
      g.fillStyle = i ? '#F5F5F7' : gradient(x, x + 300);
      fitLines(value, 410, 60, '"Archivo Black", sans-serif').forEach((line, n) => g.fillText(line, x, top + 68 + n * 52));
    });
    g.textAlign = 'center';
    g.fillStyle = 'rgba(245,245,247,0.5)';
    g.font = '500 28px "IBM Plex Mono", monospace';
    g.fillText('Made with AMC Savings', 540, 1880);
    g.fillStyle = g.createPattern(wrGrain(), 'repeat');
    g.fillRect(0, 0, W, H);
    const blob = await new Promise(res => c.toBlob(res, 'image/png'));
    return blob ? new File([blob], `amc-savings-wrapped-${w.year}.png`, { type: 'image/png' }) : null;
  }

  // A phone gets the share sheet (where Save Image lives on iPhone); a computer downloads the file
  async function saveWrappedImage(btn){
    if(!wrapped) return;
    if(!wrapped.image) wrapped.image = wrappedImage(wrapped.w);
    const file = await wrapped.image;
    if(!file) return;
    if(navigator.canShare && navigator.canShare({ files: [file] })){
      try {
        await navigator.share({ files: [file], title: `My ${wrapped.w.year} at the movies` });
        return;
      } catch(e){
        if(e.name === 'AbortError') return; // closed the share sheet
      }
    }
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    $('wrapped').appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    btn.textContent = 'Saved ✓';
  }

  // The header button opens the newest year with movies
  function renderWrappedButton(movies){
    const btn = $('wrappedBtn');
    if(!btn) return; // an older cached page without the button
    const years = wrappedYears(movies);
    btn.hidden = !years.length;
    if(!years.length) return;
    btn.dataset.year = years[0];
    $('wrappedBtnYear').textContent = years[0];
    btnLandInit(btn);
    btnLandRun();
  }

  // The button's landscape: a contour globe from the Wrapped story, its rings slowly flowing outward.
  // It only moves while the button is on screen and Wrapped is closed, and holds still with Reduce Motion.
  const btnLand = { btn: null, canvas: null, g: null, W: 0, H: 0, dpr: 1, grid: null, scene: null, raf: 0, last: 0, start: performance.now(), visible: true, still: false };
  function btnLandInit(btn){
    const L = btnLand;
    if(L.btn) return;
    const canvas = btn.querySelector('.wrapped-btn-land');
    if(!canvas || !canvas.getContext) return; // an older cached page without the canvas
    L.btn = btn;
    L.canvas = canvas;
    L.g = canvas.getContext('2d');
    L.still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    btn.style.setProperty('--wr-grain', `url("${wrGrain().toDataURL()}")`);
    if(window.IntersectionObserver) new IntersectionObserver((entries) => { L.visible = entries[entries.length - 1].isIntersecting; btnLandRun(); }).observe(btn);
    if(window.ResizeObserver) new ResizeObserver(() => btnLandDraw(performance.now())).observe(btn);
    document.addEventListener('visibilitychange', btnLandRun);
  }
  function btnLandDraw(now){
    const L = btnLand;
    if(!L.canvas) return;
    const W = Math.round(L.canvas.clientWidth), H = Math.round(L.canvas.clientHeight);
    if(!W || !H) return; // hidden
    if(W !== L.W || H !== L.H){
      L.dpr = Math.min(window.devicePixelRatio || 1, 2);
      L.canvas.width = W * L.dpr;
      L.canvas.height = H * L.dpr;
      L.W = W;
      L.H = H;
      L.grid = wrGrid(W, H, 4);
      const x = W - 70, y = H * 0.52;
      L.scene = { tilt: 0, colors: WR_RGB.ember, hills: [], globe: null, cone: { x, y, h: 1.2, r: 170 }, glow: { x, y, r: 100 } };
    }
    const t = L.still ? 0 : (now - L.start) / 1000;
    L.g.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
    paintTerrain(L.g, L.grid, null, L.scene, 1, t, { phase: L.still ? 0 : WR_LEVEL_STEP * (1 - ((t / 6) % 1)), unit: 340 });
  }
  const btnLandMoving = () => !btnLand.still && btnLand.visible && !document.hidden && !btnLand.btn.hidden && !document.documentElement.classList.contains('wrapped-open');
  function btnLandRun(){
    const L = btnLand;
    if(!L.btn) return;
    if(L.still || !L.W) btnLandDraw(performance.now()); // one still frame
    if(!L.raf && btnLandMoving()) L.raf = requestAnimationFrame(btnLandLoop);
  }
  function btnLandLoop(now){
    const L = btnLand;
    L.raf = 0;
    if(!btnLandMoving()) return; // btnLandRun starts it again
    L.raf = requestAnimationFrame(btnLandLoop);
    if(now - L.last < 30) return; // about 30 frames a second, as the story draws
    L.last = now;
    btnLandDraw(now);
  }
  if($('wrappedBtn')) $('wrappedBtn').addEventListener('click', () => openWrapped(Number($('wrappedBtn').dataset.year)));

  // Start with the theater from the most recently logged movie
  function prefillTheater(){
    const last = [...loadMovies()].reverse().find(m => m.theater);
    if(last) $('movieTheater').value = last.theater;
  }

  // Draw the saved data before wiring the Your Data section below, so the page still shows it
  // (and Save Subscription Info can't store an empty list) even if that wiring ever fails
  prefillTheater();
  initSubDraft();
  renderPeriodEditor();
  render();
  if(storeOff) showFormError(STORE_OFF);

  // Google drops old font addresses now and then, so when one in style.css fails, load Google's current list.
  // Safari never sends the loadingerror event. The promise of a font that is not in use yet just stays open.
  Promise.all([...document.fonts].map(f => f.loaded)).catch(() => {
    const list = document.createElement('link');
    // Safari holds back new parts of the page while a stylesheet loads, but not for one meant for print
    Object.assign(list, { rel: 'stylesheet', media: 'print', onload: () => { list.media = 'all'; } });
    list.href = 'https://fonts.googleapis.com/css2?family=Archivo+Black&family=Barlow:wght@400;500;600;700&family=Barlow+Condensed:wght@500;600;700&family=IBM+Plex+Mono:wght@400;500;600&family=Public+Sans:wght@400;500;600;700&display=swap';
    document.head.append(list);
  });

  // An app left open overnight can miss a billing day, so coming back to it on a new day redraws the totals
  let drawnDay = new Date().toDateString();
  const redrawOnNewDay = () => {
    const today = new Date().toDateString();
    if(document.hidden || today === drawnDay) return;
    drawnDay = today;
    updatePeriodSummaries();
    render();
  };
  document.addEventListener('visibilitychange', redrawOnNewDay);
  window.addEventListener('pageshow', redrawOnNewDay);

  const BACKUP_APP = 'alist-savings';
  const BACKUP_VERSION = 1;
  let pendingImport = null; // checked backup waiting for Replace, Merge or Cancel
  if(!$('exportBtn')) return; // an old cached page without the Your Data section; everything above already works

  function setDataStatus(message, isError){
    $('dataStatus').textContent = message;
    $('dataStatus').classList.toggle('hint-warn', Boolean(isError));
    if(message) $('dataStatus').scrollIntoView({ block: 'nearest' });
  }

  $('exportBtn').addEventListener('click', () => {
    const backup = {
      app: BACKUP_APP,
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      movies: loadMovies(),
      subscription: loadSub(),
      tmdbKey: getTmdbKey()
    };
    const now = new Date();
    const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `alist-savings-backup-${stamp}.json`;
    $('settingsDropdown').appendChild(link); // inside the menu, so this click doesn't close it
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000); // generous, since mobile Safari reads the file late
    setDataStatus(`Saved a backup with ${plural(backup.movies.length, 'movie')}. Send the file to your other device and use Import Backup there.`
      + (backup.tmdbKey ? ' The file includes your TMDB key, so keep it private.' : ''));
  });

  // A backup file can come from anywhere, so every field is coerced back to the shape
  // this app saves. Several fields are later placed into the page as HTML.
  // Format checks only run on real strings: test() would quietly turn ["2024-01-01"] into a match
  const text = (v) => typeof v === 'string' ? v : '';
  const isoDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(text(v)) ? v : '';
  function cleanMovie(m){
    const number = (v) => (v === null || v === '' || !Number.isFinite(Number(v))) ? null : Number(v);
    const seatRow = text(m.seatRow).trim().toUpperCase();
    const seatNumber = typeof m.seatNumber === 'string' && m.seatNumber.trim() ? Number(m.seatNumber) : m.seatNumber;
    const hasSeat = isSeatInRange(seatRow, seatNumber);
    return {
      // A movie without a usable id gets one made from its contents, so merging the same file twice adds it once
      id: /^[\w.-]{1,64}$/.test(String(m.id ?? '')) ? String(m.id) : `imported-${contentHash([m.title, m.date, m.time, m.price, m.theater])}`,
      title: text(m.title).trim() || 'Untitled',
      date: isoDate(m.date),
      time: /^([01]\d|2[0-3]):[0-5]\d$/.test(text(m.time)) ? m.time : '',
      price: number(m.price) || 0,
      fee: number(m.fee) || 0,
      theater: text(m.theater).trim().replace(/\s+/g, ' '),
      seatRow: hasSeat ? seatRow : '',
      seatNumber: hasSeat ? seatNumber : null,
      posterPath: /^\/[\w.-]+$/.test(text(m.posterPath)) ? m.posterPath : '',
      director: text(m.director),
      genres: Array.isArray(m.genres) ? m.genres.filter(g => typeof g === 'string') : [],
      runtime: number(m.runtime),
      rating: number(m.rating),
      releaseDate: isoDate(m.releaseDate)
    };
  }
  function contentHash(values){
    const str = JSON.stringify(values);
    let h = 5381;
    for(let i = 0; i < str.length; i++) h = (h * 33 + str.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }
  // Two movies sharing an id would be edited and removed together, so a repeat gets its own
  function uniqueIds(movies){
    const seen = new Set();
    return movies.map(m => {
      let id = m.id, n = 2;
      while(seen.has(id)) id = `${m.id}-${n++}`;
      seen.add(id);
      return id === m.id ? m : { ...m, id };
    });
  }
  function cleanPeriod(p){
    const price = Number(p.price);
    return { start: isoDate(p.start), end: isoDate(p.end), price: Number.isFinite(price) ? price : 0 };
  }
  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

  // Returns the backup's contents, or throws a message that can be shown as is
  function parseBackup(text){
    let raw = null;
    try { raw = JSON.parse(text); } catch(e){ /* reported below */ }
    if(!isObject(raw) || raw.app !== BACKUP_APP || !Array.isArray(raw.movies)){
      throw new Error("That file isn't an A-List Savings backup. Pick a file made with Export Backup.");
    }
    if(Number(raw.version) > BACKUP_VERSION){
      throw new Error('That backup was made by a newer version of this app. Reload this page to update it, then import again.');
    }
    return {
      exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : '',
      movies: uniqueIds(raw.movies.filter(isObject).map(cleanMovie)),
      // Same rules as Save: blank rows dropped, oldest first
      periods: normalizePeriods(subFromRaw(raw.subscription).periods.filter(isObject).map(cleanPeriod)),
      tmdbKey: typeof raw.tmdbKey === 'string' ? raw.tmdbKey.trim() : ''
    };
  }

  $('importBtn').addEventListener('click', () => {
    $('importFile').value = ''; // so picking the same file again still fires "change"
    $('importFile').click();
  });
  $('importFile').addEventListener('change', async () => {
    const file = $('importFile').files[0];
    if(!file) return;
    try {
      pendingImport = parseBackup(await file.text());
      setDataStatus('');
    } catch(err){
      pendingImport = null;
      setDataStatus(err.message, true);
    }
    renderImportReview();
  });

  function hasLocalData(){ return loadMovies().length > 0 || loadSub().periods.length > 0; }

  function renderImportReview(){
    const box = $('importReview');
    if(!pendingImport){
      box.style.display = 'none';
      box.innerHTML = '';
      return;
    }
    const b = pendingImport;
    const exported = new Date(b.exportedAt);
    const when = b.exportedAt && !isNaN(exported)
      ? exported.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
      : 'an unknown date';
    const localMovies = loadMovies().length;
    const deviceHasData = hasLocalData();
    const keepsPeriods = loadSub().periods.some(p => parseDate(p.start));
    box.style.display = 'block';
    box.innerHTML = `
      <div class="import-title">Backup from ${escapeHtml(when)}</div>
      <div class="import-counts">${plural(b.movies.length, 'movie')} · ${plural(b.periods.length, 'billing period')}</div>
      ${deviceHasData ? `
        <div class="hint">This device has ${plural(localMovies, 'movie')}. Replace makes it match the backup exactly. Merge keeps the movies from both and never removes any${keepsPeriods ? ", and keeps this device's billing periods" : ''}.</div>
        <button type="button" class="btn-primary" data-import="replace">Replace This Device's Data</button>
        <button type="button" class="btn-ghost" data-import="merge">Merge Both</button>
      ` : '<button type="button" class="btn-primary" data-import="replace">Import</button>'}
      <button type="button" class="import-cancel" data-import="cancel">Cancel</button>`;
    box.querySelectorAll('[data-import]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation(); // the button is gone after re-render, which would read as a click outside the menu
        const mode = btn.getAttribute('data-import');
        if(mode === 'cancel'){
          pendingImport = null;
          renderImportReview();
          $('importBtn').focus({ preventScroll: true });
        } else if(hasLocalData() !== deviceHasData){
          renderImportReview(); // another tab changed this device's data, so offer the right choices first
        } else {
          applyImport(mode);
        }
      });
    });
    box.scrollIntoView({ block: 'nearest' }); // on phones the review starts below the visible part of the menu
  }

  function applyImport(mode){
    const b = pendingImport;
    const localMovies = loadMovies();
    let movies = b.movies;
    let periods = b.periods;
    if(mode === 'merge'){
      // Movies are matched by id; one on both devices takes the backup's version
      const byId = new Map(localMovies.map(m => [String(m.id), m]));
      b.movies.forEach(m => byId.set(m.id, m));
      movies = [...byId.values()];
      // Billing periods have no ids to match, and an older backup would undo a newer price or break, so this
      // device keeps its own. The backup's are used only when none here bill anything.
      const mine = loadSub().periods, bills = (list) => list.some(p => parseDate(p.start));
      if(bills(mine) || !bills(periods)) periods = mine;
    }
    if(!saveMovies(movies) || !saveSub({ periods })){
      saveMovies(localMovies); // back to what fit before, so half a backup is never left behind
      setDataStatus(STORE_FULL, true);
      return;
    }
    if(b.tmdbKey && (mode === 'replace' || !getTmdbKey())) remember(LS_KEY, b.tmdbKey);

    pendingImport = null;
    renderImportReview();
    if(editingId){
      resetMovieForm();
      exitEdit();
    }
    $('tmdbKey').value = getTmdbKey();
    if(!$('movieTheater').value.trim()) prefillTheater();
    initSubDraft();
    renderPeriodEditor();
    render();
    $('importBtn').focus({ preventScroll: true });
    setDataStatus(mode === 'merge'
      ? `Merged. This device now has ${plural(movies.length, 'movie')}, ${movies.length - localMovies.length} of them new.`
      : `Imported. This device now has the backup's ${plural(movies.length, 'movie')}.`);
  }
})();
