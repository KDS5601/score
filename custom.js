'use strict';

const customMenu = (() => {
  const get = id => document.getElementById(id);
  const panel = get('custom-panel');
  const form = get('custom-settings');
  const deleteDialog = get('delete-dialog');
  const features = {high:'10점 초과', decimal:'소수점'};
  const maxShots = 8;
  const defaults = {ends:3, shots:6, scope:'game', seconds:180, high:true, decimal:true};
  const shotPicker = get('custom-shots');
  for (let n = 1; n <= maxShots; n++) shotPicker.add(new Option(n + '발', n));
  const examples = [
    {...defaults, id:'target', name:'목표 점수 도전', description:'설정된 목표 점수에 도전', scope:'none', high:false, decimal:false},
    {...defaults, id:'speed', name:'스피드 챌린지', description:'제한 시간 안에 최고 점수 도전', high:false, decimal:false},
    {...defaults, id:'free', name:'자유 점수전', description:'이벤트 과녁의 점수를 자유롭게 입력', scope:'end', seconds:60}
  ];
  const library = gameLibrary(examples, valid);
  const status = get('sync-status');
  let selected, draft, view, launch;
  let refreshing = false;

  function valid(game) {
    return game && Number.isSafeInteger(game.ends) && game.ends > 0 && game.ends <= 9999
      && (game.shots === undefined || validShots(game.shots))
      && ['none','game','end'].includes(game.scope) && Number.isInteger(game.seconds)
      && game.seconds > 0 && game.seconds < 6000
      && Object.keys(features).every(key => typeof game[key] === 'boolean');
  }

  function validShots(count) {
    return Number.isInteger(count) && count >= 1 && count <= maxShots;
  }

  function list() {
    panel.hidden = false;
    form.hidden = true;
    get('custom-list').hidden = false;
    panel.scrollTop = 0;
    renderList();
    status.textContent = '공용 목록 확인 중…';
    refresh();
  }

  function showingList() {
    return !panel.hidden && !get('custom-list').hidden;
  }

  async function refresh() {
    if (!showingList() || refreshing || document.hidden) return;
    refreshing = true;
    try {
      const changed = await library.refresh();
      if (changed && showingList()) renderList();
      status.textContent = '공용 목록 · 자동 동기화';
    } catch (error) {
      if (showingList()) renderList();
      status.textContent = error instanceof TypeError || error.name === 'TimeoutError'
        ? '연결 안 됨 · 저장된 목록 표시 중' : error.message;
    } finally {
      refreshing = false;
    }
  }
  setInterval(refresh, 10000);
  window.addEventListener('online', refresh);
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', refresh);

  function renderList() {
    get('saved-games').replaceChildren(...library.all().map(game => {
      const card = document.createElement('button');
      card.className = 'cut';
      const title = document.createElement('strong');
      title.textContent = game.name;
      const description = document.createElement('small');
      description.textContent = game.description;
      card.append(title, description);
      card.onclick = () => settings('locked', game);
      return card;
    }));
  }

  function updateEnds(delta) {
    draft.ends += delta;
    get('less').disabled = view === 'locked' || draft.ends <= 1;
    get('more').disabled = view === 'locked' || draft.ends >= 9999;
    get('custom-ends').value = draft.ends + ' 엔드 (' + draft.ends * draft.shots + '발)';
  }

  function scope(value) {
    draft.scope = value;
    for (const button of form.querySelectorAll('[data-scope]')) {
      button.setAttribute('aria-pressed', String(button.dataset.scope === value));
    }
    get('time-help').textContent = {
      game:'게임 시작부터 설정한 시간을 셉니다.',
      end:'매 엔드 시작 시 타이머가 초기화됩니다.',
      none:'제한 시간 없음'
    }[value];
    get('minutes').disabled = get('seconds').disabled = value === 'none' || view === 'locked';
  }

  function settings(next, game) {
    selected = game;
    view = next;
    draft = {...defaults, ...game};
    get('custom-list').hidden = true;
    form.hidden = false;
    panel.scrollTop = 0;
    form.dataset.view = view;
    const fresh = view === 'new';
    const locked = view === 'locked';
    get('settings-error').textContent = '';
    get('settings-title').textContent = fresh ? '게임 설정' : '커스텀 게임';
    get('to-list').hidden = view === 'edit';
    get('to-list').textContent = fresh ? '게임 목록으로' : '수정하기';
    get('delete-game').hidden = !locked;
    get('name-label').textContent = fresh ? '게임 이름 (등록 시 모든 사용자에게 공개)' : '게임 이름';
    get('game-name').value = draft.name || '';
    get('game-description').value = draft.description || '';
    get('minutes').value = String(Math.floor(draft.seconds / 60)).padStart(2,'0');
    get('seconds').value = String(draft.seconds % 60).padStart(2,'0');
    for (const field of form.querySelectorAll('input, [data-scope]')) field.disabled = locked;
    shotPicker.value = draft.shots;
    shotPicker.disabled = locked;
    updateEnds(0);
    scope(draft.scope);
    get('extras').open = false;
    for (const key of Object.keys(features)) get(key).checked = draft[key];
    get('saved-summary').querySelector('small').textContent = [true,false].map(on => {
      const names = Object.keys(features).filter(key => draft[key] === on).map(key => features[key]);
      return names.length ? names.join(' · ') + (on ? ' ON' : ' OFF') : '';
    }).filter(Boolean).join(' / ');
    get('secondary').textContent = fresh ? '게임 등록' : '취소';
    get('primary').textContent = fresh ? '바로 시작' : locked ? '게임 시작하기' : '저장하기';
  }

  async function finish(save) {
    if (form.inert || !form.reportValidity()) return;
    // The name field is for registration only, even if filled before quick start.
    draft.name = view === 'new' && !save ? '' : get('game-name').value.trim();
    draft.description = get('game-description').value.trim();
    const error = get('settings-error');
    if (save && !draft.name) {
      error.textContent = '게임 이름을 입력하세요.';
      get('game-name').focus();
      return;
    }
    if (draft.scope !== 'none') draft.seconds = Number(get('minutes').value) * 60 + Number(get('seconds').value);
    if (!valid(draft)) {
      error.textContent = '제한 시간을 1초 이상으로 설정하세요.';
      return;
    }
    for (const key of Object.keys(features)) draft[key] = get(key).checked;
    if (!save) {
      panel.hidden = true;
      launch({...draft});
      return;
    }
    const pending = draft;
    form.inert = true;
    error.textContent = '공용 목록에 저장 중…';
    try {
      const saved = await library.save(pending, selected);
      if (!panel.hidden && pending === draft) settings('locked', saved);
    } catch (e) {
      error.textContent = e instanceof TypeError || e.name === 'TimeoutError'
        ? '저장하지 못했습니다. 네트워크 연결을 확인하고 다시 시도해 주세요.' : e.message;
    } finally {
      form.inert = false;
    }
  }

  get('custom-new').onclick = () => settings('new');
  get('to-list').onclick = () => view === 'new' ? list() : settings('edit', selected);
  get('delete-game').onclick = () => {
    get('delete-name').textContent = selected.name;
    deleteDialog.showModal();
  };
  get('delete-cancel').onclick = () => deleteDialog.close();
  deleteDialog.onclose = () => { get('delete-name').textContent = ''; };
  get('delete-confirm').onclick = async () => {
    if (!deleteDialog.open || view !== 'locked' || form.inert) return;
    deleteDialog.close();
    const error = get('settings-error');
    const pending = selected;
    form.inert = true;
    error.textContent = '공용 목록에서 삭제 중…';
    try {
      await library.remove(pending);
      if (!panel.hidden && selected === pending) list();
    } catch (e) {
      error.textContent = e instanceof TypeError || e.name === 'TimeoutError'
        ? '삭제하지 못했습니다. 네트워크 연결을 확인하고 다시 시도해 주세요.' : e.message;
    } finally {
      form.inert = false;
    }
  };
  get('less').onclick = () => updateEnds(-1);
  get('more').onclick = () => updateEnds(1);
  shotPicker.onchange = () => {
    draft.shots = Number(shotPicker.value);
    updateEnds(0);
  };
  for (const button of form.querySelectorAll('[data-scope]')) button.onclick = () => scope(button.dataset.scope);
  get('secondary').onclick = () => {
    if (view === 'new') finish(true);
    else if (view === 'edit') settings('locked', selected);
    else list();
  };
  form.onsubmit = event => {
    event.preventDefault();
    finish(view === 'edit');
  };
  form.addEventListener('click', e => {
    if (!e.target.closest('details')) get('extras').open = false;
  });
  return {valid, validShots, open(onLaunch, onBack) {
    launch = onLaunch;
    get('custom-back').onclick = () => { panel.hidden = true; onBack(); };
    list();
  }};
})();
