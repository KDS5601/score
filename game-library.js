'use strict';

// Only game definitions are shared. The last match and its scores stay on this device.
function gameLibrary(examples, valid) {
  const endpoint = 'https://robinhood-score-sync.vivaciousaccordion32.chatgpt.site/api/sync';
  const cacheKey = 'robin-hood.shared-games.v1';
  const legacyKey = 'robin-hood.custom-games.v1';
  const fields = ['name', 'description', 'ends', 'shots', 'scope', 'seconds', 'high', 'decimal'];
  const conflict = '다른 기기에서 게임을 변경하거나 삭제했습니다. 목록을 다시 확인해 주세요.';
  const sameSettings = (a,b) => fields.every(key => a[key] === b[key]);
  const validPreset = game => valid(game) && typeof game.name === 'string' && typeof game.description === 'string';
  function readJSON(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  }
  function cache(key, data) {
    try { localStorage.setItem(key, JSON.stringify(data)); } catch { /* The server remains authoritative. */ }
  }

  // Older registrations used six shots per end and included the built-in examples.
  const old = readJSON(legacyKey);
  const local = Array.isArray(old) ? old.filter(validPreset).map(g => ({...g, shots:g.shots ?? 6}))
    .filter(g => !examples.some(e => sameSettings(e,g))) : [];
  let shared = [];
  let deleted = new Set();
  let revision = -1;

  function apply(state) {
    if (!state || !Number.isSafeInteger(state.revision) || !Array.isArray(state.games)
        || (state.deleted !== undefined && !Array.isArray(state.deleted))
        || !state.games.every(g => validPreset(g) && typeof g.id === 'string' && Number.isSafeInteger(g.version))) {
      throw new Error('게임 목록을 확인할 수 없습니다.');
    }
    if (state.revision <= revision) return false;
    shared = state.games;
    deleted = new Set(state.deleted);
    revision = state.revision;
    cache(cacheKey, state);
    return true;
  }
  const previous = readJSON(cacheKey);
  if (previous) {
    try { apply(previous); } catch { /* Ignore an invalid local copy. */ }
  }

  function all() {
    const ordered = new Map(examples.filter(g => !deleted.has(g.id)).map(g => [g.id,g]));
    for (const game of shared) ordered.set(game.id,game);
    const games = [...ordered.values()];
    return games.concat(local.filter(item => !games.some(g => sameSettings(item,g))));
  }

  async function request(payload) {
    const response = await fetch(endpoint, {
      method:'POST', body:JSON.stringify(payload), cache:'no-store', credentials:'omit',
      referrerPolicy:'no-referrer', signal:AbortSignal.timeout(8000)
    });
    if (response.status === 204) return null;
    if (response.status === 409) throw new Error(conflict);
    if (response.status === 413) throw new Error('공용 저장 공간이 부족합니다.');
    if (!response.ok) throw new Error('공용 목록에 연결할 수 없습니다. 다시 시도해 주세요.');
    return response.json();
  }

  async function persist(draft) {
    const game = Object.fromEntries(fields.map(key => [key,draft[key]]));
    game.id = draft.id;
    game.version = draft.version ?? 0;
    const state = await request({op:'save', game});
    apply(state);
    const result = shared.find(g => g.id === game.id);
    if (!result) throw new Error('저장 결과를 확인할 수 없습니다.');
    return result;
  }

  async function importGame(item) {
    // Same old game on two devices gets one ID, even if both upload at the same time.
    const bytes = new TextEncoder().encode(JSON.stringify(fields.map(key => item[key])));
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const hex = Array.from(digest.slice(0,16), b => b.toString(16).padStart(2,'0')).join('');
    const id = [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
    const result = deleted.has(id) ? null : shared.find(g => g.id === id || sameSettings(item,g))
      ?? await persist({...item, id, version:0});
    // Clear an old copy only after its shared game or deletion has been confirmed.
    const i = local.indexOf(item);
    if (i >= 0) {
      local.splice(i,1);
      cache(legacyKey, local);
    }
    return result;
  }

  async function refresh() {
    const state = await request({op:'read', revision});
    const changed = state ? apply(state) : false;
    const pending = local.slice();
    for (const item of pending) await importGame(item);
    return changed || pending.length > 0;
  }

  // An old card or built-in can be opened while the first sync is still in flight.
  async function resolve(original) {
    if (original.version) return original;
    const current = original.id ? shared.find(g => g.id === original.id) ?? original : await importGame(original);
    if (!current || !sameSettings(original,current)) throw new Error(conflict);
    return current;
  }

  async function save(draft, original) {
    if (original && !draft.version) {
      const imported = await resolve(original);
      draft.id = imported.id;
      draft.version = imported.version;
    }
    draft.id ??= crypto.randomUUID();
    return persist(draft);
  }

  async function remove(original) {
    const {id,version = 0} = await resolve(original);
    apply(await request({op:'delete',game:{id,version}}));
    if (!deleted.has(id)) throw new Error('삭제 결과를 확인할 수 없습니다.');
  }
  return {all,refresh,save,remove};
}
