// Run with node --test tests/manual-slides.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const read = file => fs.readFileSync(file, 'utf8');

test('Drive reader ignores unrelated rows and sends no cookies', async () => {
  const html = '<tr data-id="image-file-1"><td data-tooltip="a.jpg Image"></td></tr>' +
    '<tr data-id="other-file-2"><td data-tooltip="b.pdf"></td></tr>';
  const scope = vm.createContext({
    chrome: { runtime: { onMessage: { addListener() {} } } },
    AbortSignal, Date, fetch: async (url, options) => {
      assert.equal(options.credentials, 'omit');
      assert.equal(options.cache, 'no-store');
      return new Response(html);
    }
  });
  vm.runInContext(read('drive-refresh/folder.js'), scope);
  assert.deepEqual([...await scope.readFolder()], ['image-file-1']);
  scope.fetch = async () => new Response('');
  assert.equal((await scope.readFolder()).length, 0);
});

test('one folder request per page, even after rotation and STOP', async () => {
  let ids = ['image-file-1', 'image-file-2'];
  let calls = 0;
  async function open() {
    let image, next;
    const panel = {
      hidden: true, querySelector: () => image, append: value => { image = value; }
    };
    const document = Object.assign(new EventTarget(), {
      documentElement: { dataset: {} }, getElementById: () => panel
    });
    const scope = vm.createContext({
      chrome: { runtime: { sendMessage: async () => { calls++; return ids; } } },
      window: {}, document, Event, clearTimeout() {},
      setTimeout(fn, ms) { if (ms === 45000) next = fn; },
      Image: class {
        dataset = {};
        decode() { return Promise.resolve(); }
        remove() { image = null; }
      }
    });
    vm.runInContext(read('drive-refresh/scoreboard.js'), scope);
    vm.runInContext(read('slides.js'), scope);
    scope.window.idleSlides.show(true);
    await new Promise(setImmediate);
    return { current: () => image?.dataset.id, advance: () => next(), ...scope.window.idleSlides };
  }
  const page = await open();
  assert.equal(page.current(), ids[0]);
  ids = [];
  await page.advance();
  assert.equal(page.current(), 'image-file-2');
  page.show(false);
  page.show(true);
  await new Promise(setImmediate);
  assert.equal(calls, 1);
  assert.equal((await open()).current(), undefined);
  assert.equal(calls, 2);
});
