'use strict';

window.idleSlides = (() => {
  const panel = document.getElementById('slides');
  const listUrl = 'https://robinhood-score-slides.vivaciousaccordion32.chatgpt.site/slides.json';
  const interval = 45_000;
  let timer;
  let generation = 0;
  let cycling = false;

  async function loadOnce() {
    try {
      const response = await fetch(listUrl + '?t=' + Date.now(), {
        cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(10000)
      });
      if (!response.ok) return [];
      const list = await response.json();
      return Array.isArray(list)
        ? list.filter(id => typeof id === 'string' && /^[\w-]{10,100}$/.test(id)) : [];
    } catch {
      return [];
    }
  }

  const slides = loadOnce();
  const version = Date.now();

  async function cycle(session) {
    const ids = await slides;
    if (session !== generation || !ids.length) return;
    const current = panel.querySelector('img');
    const start = ids.indexOf(current?.dataset.id) + 1;
    const order = ids.slice(start).concat(ids.slice(0, start));
    for (const id of order) {
      if (current?.dataset.id === id) break;
      const image = new Image();
      image.dataset.id = id;
      image.referrerPolicy = 'no-referrer';
      image.src = 'https://lh3.googleusercontent.com/d/' + id + '=w1600?t=' + version;
      const loaded = await Promise.race([
        image.decode().then(() => true, () => false),
        new Promise(resolve => setTimeout(() => resolve(false), 8000))
      ]);
      if (session !== generation) return;
      if (loaded) {
        // The user may have switched languages while the image was decoding.
        image.alt = window.i18n?.t('advertisement') ?? '매장 광고';
        current?.remove();
        panel.append(image);
        break;
      }
    }
    if (ids.length > 1) timer = setTimeout(() => cycle(session), interval);
  }

  return {
    show(idle, previewCamera = false) {
      // Previewing the camera leaves the current ad and its 45-second rotation intact.
      panel.hidden = !idle || previewCamera;
      if (cycling === idle) return;
      cycling = idle;
      clearTimeout(timer);
      generation++;
      panel.querySelector('img')?.remove();
      if (idle) cycle(generation);
    }
  };
})();
