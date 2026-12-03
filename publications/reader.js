(async function initializeReader() {
  const byId = id => document.getElementById(id);
  const reader = byId('reader');
  const image = byId('book-page');
  const stage = byId('reader-stage');
  const status = byId('page-status');
  const pageInput = byId('page-number');
  let chapterData;
  let total;
  let page = 1;
  let displayed = null;
  let zoom = 100;
  let request;
  let imageUrl;
  let session;
  let lastEngaged = 0;
  let opened = false;
  let activeSeconds = 0;
  let lastTick = performance.now();

  function stored(key, value) {
    try {
      if (value === undefined) return localStorage.getItem(key);
      localStorage.setItem(key, value);
    } catch { /* Optional reading preferences. */ }
  }

  async function checkedFetch(url, options) {
    const response = await fetch(url, options);
    if (response.status === 400) throw new Error('Escribe de una a tres palabras, sin signos de puntuación.');
    if (response.status === 429) throw new Error('Límite temporal de solicitudes. Espera unos minutos y vuelve a intentarlo.');
    if (!response.ok) throw new Error('El lector no está disponible en este momento.');
    return response;
  }

  let base;
  try {
    const config = await (await checkedFetch('/api/publication-config')).json();
    base = config.origin + '/publication/herencia';
    ({ chapters: chapterData, pageCount: total } = await (await checkedFetch(base + '/metadata')).json());
  } catch (error) {
    byId('reader-error').textContent = error.message;
    return;
  }

  function record(type, details = {}) {
    if (session) void trackPortfolioEvent(type, { reading_session: session, ...details });
  }

  function flushActiveTime() {
    const seconds = Math.min(60, Math.floor(activeSeconds));
    if (displayed && seconds) record('book_active', { page: displayed, seconds });
    activeSeconds = 0;
  }

  function engage() {
    if (document.hidden || !document.hasFocus()) return;
    const now = Date.now();
    const newSession = !session || now - lastEngaged >= 30 * 60 * 1000;
    if (newSession) {
      session = window.crypto?.randomUUID?.();
      activeSeconds = 0;
    }
    if (!opened) {
      opened = true;
      record('book_open');
      if (displayed) record('book_page', { page: displayed });
    } else if (newSession && displayed) {
      record('book_page', { page: displayed });
    }
    lastEngaged = now;
    try {
      sessionStorage.setItem('herencia-reading-session', JSON.stringify({ session, lastEngaged }));
    } catch { /* The reader still works with in-memory analytics. */ }
  }

  try {
    const savedSession = JSON.parse(sessionStorage.getItem('herencia-reading-session'));
    if (savedSession && Date.now() - savedSession.lastEngaged < 30 * 60 * 1000) {
      ({ session, lastEngaged } = savedSession);
    }
  } catch { /* Optional session continuity across reloads. */ }

  function refreshNavigation() {
    pageInput.value = page;
    byId('previous').disabled = page === 1;
    byId('next').disabled = page === total;
    byId('chapters').value = chapterData.findLast(chapter => chapter.page <= page).page;
  }

  async function showPage(next) {
    if (!Number.isInteger(next) || next < 1 || next > total) return;
    if (next === displayed) return;
    request?.abort();
    const current = new AbortController();
    request = current;
    page = next;
    flushActiveTime();
    displayed = null;
    refreshNavigation();
    byId('retry-page').hidden = true;
    status.textContent = `Cargando página ${page}…`;
    image.hidden = true;
    image.removeAttribute('src');
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    imageUrl = null;
    try {
      const response = await checkedFetch(`${base}/page/${next}`, { signal: current.signal });
      const blob = await response.blob();
      if (current.signal.aborted) return;
      imageUrl = URL.createObjectURL(blob);
      image.src = imageUrl;
      await image.decode();
      if (current.signal.aborted) return;
      engage();
      displayed = next;
      stored('herencia-reading-page', next);
      image.alt = `Herencia e interpretación, página ${next} de ${total}`;
      image.hidden = false;
      stage.scrollTo(0, 0);
      status.textContent = '';
      if (!document.hidden && document.hasFocus()) record('book_page', { page: next });
    } catch (error) {
      if (current.signal.aborted) return;
      status.textContent = error.message || 'No se pudo mostrar la página.';
      byId('retry-page').hidden = false;
    }
  }

  function applyTheme(theme) {
    reader.dataset.theme = ['light', 'dark', 'sepia'].includes(theme) ? theme : 'light';
    byId('theme').value = reader.dataset.theme;
    stored('herencia-reading-theme', reader.dataset.theme);
  }

  function setZoom(value) {
    zoom = Math.max(75, Math.min(250, value));
    stage.style.setProperty('--page-width', `min(${zoom}%, ${760 * zoom / 100}px)`);
    byId('zoom').textContent = `${zoom} %`;
    byId('zoom-out').disabled = zoom === 75;
    byId('zoom-in').disabled = zoom === 250;
  }

  for (const { page: start, title } of chapterData) {
    byId('chapters').add(new Option(title, start));
  }
  pageInput.max = total;
  byId('page-total').textContent = `/ ${total}`;
  byId('reader-controls').hidden = false;
  byId('previous').onclick = () => showPage(page - 1);
  byId('next').onclick = () => showPage(page + 1);
  byId('retry-page').onclick = () => showPage(page);
  byId('chapters').onchange = event => {
    void trackPortfolioEvent('click', { kind: 'publication', element: 'Seleccionar capítulo', section: 'reader' });
    void showPage(Number(event.target.value));
  };
  byId('page-form').onsubmit = event => {
    event.preventDefault();
    void showPage(Number(pageInput.value));
  };
  byId('zoom-in').onclick = () => setZoom(zoom + 25);
  byId('zoom-out').onclick = () => setZoom(zoom - 25);
  byId('theme').onchange = event => applyTheme(event.target.value);
  applyTheme(stored('herencia-reading-theme'));
  setZoom(100);

  const fullscreen = byId('fullscreen');
  fullscreen.hidden = false;
  const supportsFullscreen = document.fullscreenEnabled && reader.requestFullscreen;
  function updateFullscreen() {
    const expanded = document.fullscreenElement || reader.classList.contains('reader-expanded');
    fullscreen.textContent = expanded ? 'Salir de pantalla completa' : 'Pantalla completa';
    fullscreen.setAttribute('aria-pressed', String(Boolean(expanded)));
  }
  fullscreen.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (supportsFullscreen) await reader.requestFullscreen();
      else reader.classList.toggle('reader-expanded');
    } catch {
      reader.classList.toggle('reader-expanded');
    }
    updateFullscreen();
  };
  document.addEventListener('fullscreenchange', updateFullscreen);

  stage.addEventListener('keydown', event => {
    if (zoom > 100 || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    void showPage(page + (event.key === 'ArrowLeft' ? -1 : 1));
  });

  byId('book-search').onsubmit = async event => {
    event.preventDefault();
    const results = byId('search-results');
    const submit = event.target.querySelector('button');
    submit.disabled = true;
    results.textContent = 'Buscando…';
    try {
      const response = await checkedFetch(base + '/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: byId('search-word').value })
      });
      const { pages } = await response.json();
      results.textContent = pages.length ? 'Páginas encontradas ' : 'Sin coincidencias.';
      for (const match of pages) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = match;
        button.setAttribute('aria-label', `Ir a la página ${match}`);
        button.onclick = () => {
          void trackPortfolioEvent('click', { kind: 'publication', element: 'Abrir resultado de búsqueda', section: 'reader' });
          void showPage(match);
        };
        results.append(button);
      }
      if (pages.length === 40) results.append(' Refina la búsqueda para encontrar otras coincidencias.');
    } catch (error) {
      results.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  };

  for (const event of ['focus', 'pointerdown', 'keydown', 'scroll']) {
    (event === 'scroll' ? stage : window).addEventListener(event, engage, { passive: true });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flushActiveTime();
    else engage();
  });
  setInterval(() => {
    const now = performance.now();
    const delta = Math.min(5, (now - lastTick) / 1000);
    lastTick = now;
    if (!displayed || document.hidden || !document.hasFocus() || Date.now() - lastEngaged > 120000) return;
    activeSeconds += delta;
    if (activeSeconds >= 30) flushActiveTime();
  }, 5000);

  const saved = Number(stored('herencia-reading-page'));
  await showPage(Number.isInteger(saved) && saved >= 1 && saved <= total ? saved : 1);
})();
