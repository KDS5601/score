'use strict';

window.idleSlides = (() => {
  const panel = document.getElementById('slides');
  const listUrl = 'https://raw.githubusercontent.com/KDS5601/score/slide-list/slides.json';
  const interval = 45_000;
  let ids = [];
  let timer;
  let generation = 0;
  let lastCheck = 0;

  async function refresh() {
    try {
      const response = await fetch(listUrl, {
        cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000)
      });
      if (!response.ok) return;
      const list = await response.json();
      if (Array.isArray(list)) {
        ids = list.filter(id => typeof id === 'string' && /^[\w-]{10,100}$/.test(id));
        lastCheck = Date.now();
      }
    } catch {
      // Retain the last known list during temporary network failures.
    }
  }

  async function advance(session) {
    const current = panel.querySelector('img');
    const start = ids.indexOf(current?.dataset.id) + 1;
    const order = ids.slice(start).concat(ids.slice(0, start));
    for (const id of order) {
      if (current?.dataset.id === id) break;
      const image = new Image();
      image.alt = '매장 광고';
      image.dataset.id = id;
      image.referrerPolicy = 'no-referrer';
      image.src = 'https://lh3.googleusercontent.com/d/' + id + '=w1600';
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
    if (current && !ids.includes(current.dataset.id)) current.remove();
    timer = setTimeout(() => cycle(session), interval);
  }

  async function cycle(session) {
    if (Date.now() - lastCheck >= 5 * 60_000) await refresh();
    if (session === generation) await advance(session);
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
