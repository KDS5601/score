'use strict';

window.idleSlides = (() => {
  const panel = document.getElementById('slides');
  const listUrl = 'https://raw.githubusercontent.com/KDS5601/score/slide-list/slides.json';
  const interval = 45_000;
  let timer;
  let generation = 0;

  async function loadOnce() {
    try {
      const root = document.documentElement;
      let list;
      if (root.dataset.driveSlides !== undefined) {
        if (root.dataset.driveSlides === 'loading') {
          await new Promise(resolve => {
            document.addEventListener('drive-slides-ready', resolve, { once: true });
            setTimeout(resolve, 10000);
          });
        }
        list = JSON.parse(root.dataset.driveSlides);
      } else {
        const response = await fetch(listUrl + '?t=' + Date.now(), {
          cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000)
        });
        if (!response.ok) return [];
        list = await response.json();
      }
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
      image.alt = '매장 광고';
      image.dataset.id = id;
      image.referrerPolicy = 'no-referrer';
      image.src = 'https://lh3.googleusercontent.com/d/' + id + '=w1600?t=' + version;
      const loaded = await Promise.race([
        image.decode().then(() => true, () => false),
        new Promise(resolve => setTimeout(() => resolve(false), 8000))
      ]);
      if (session !== generation) return;
      if (loaded) {
        current?.remove();
        panel.append(image);
        break;
      }
    }
    if (ids.length > 1) timer = setTimeout(() => cycle(session), interval);
  }

  return {
    show(idle) {
      if (idle === !panel.hidden) return;
      panel.hidden = !idle;
      clearTimeout(timer);
      generation++;
      panel.querySelector('img')?.remove();
      if (idle) cycle(generation);
    }
  };
})();
