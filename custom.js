'use strict';

const customMenu = (() => {
  const get = id => document.getElementById(id);
  const panel = get('custom-panel');
  const form = get('custom-settings');
  const storage = 'robin-hood.custom-games.v1';
  const features = {high:'10점 초과', decimal:'소수점'};
  const defaults = {ends:3, scope:'game', seconds:180, high:true, decimal:true};
  const examples = [
    {...defaults, name:'목표 점수 도전', description:'설정된 목표 점수에 도전', scope:'none', high:false, decimal:false},
    {...defaults, name:'스피드 챌린지', description:'제한 시간 안에 최고 점수 도전', high:false, decimal:false},
    {...defaults, name:'자유 점수전', description:'이벤트 과녁의 점수를 자유롭게 입력', scope:'end', seconds:60}
  ];
  let games = examples;
  let index, draft, view, launch;

  function valid(game) {
    return game && Number.isSafeInteger(game.ends) && game.ends > 0 && game.ends <= 9999
      && ['none','game','end'].includes(game.scope) && Number.isInteger(game.seconds)
      && game.seconds > 0 && game.seconds < 6000
      && Object.keys(features).every(key => typeof game[key] === 'boolean');
  }

  function list() {
    panel.hidden = false;
    form.hidden = true;
    get('custom-list').hidden = false;
    panel.scrollTop = 0;
    try {
      const saved = JSON.parse(localStorage.getItem(storage));
      if (Array.isArray(saved) && saved.every(valid)) games = saved;
    } catch { /* Retain in-memory games if storage is unavailable. */ }
    get('saved-games').replaceChildren(...games.map((game, i) => {
      const card = document.createElement('button');
      card.className = 'cut';
      const title = document.createElement('strong');
      title.textContent = game.name;
      const description = document.createElement('small');
      description.textContent = game.description;
      card.append(title, description);
      card.onclick = () => settings('locked', i);
      return card;
    }));
  }

  function updateEnds(delta) {
    draft.ends += delta;
    get('less').disabled = view === 'locked' || draft.ends <= 1;
    get('more').disabled = view === 'locked' || draft.ends >= 9999;
    get('custom-ends').value = draft.ends + ' 엔드' + (view === 'new' ? ' (' + draft.ends * 6 + '발)' : '');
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

  function settings(next, i) {
    index = i;
    view = next;
    draft = {...(games[i] || defaults)};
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
    get('name-label').textContent = fresh ? '게임 이름 (등록할 때만 입력)' : '게임 이름';
    get('game-name').value = draft.name || '';
    get('game-description').value = draft.description || '';
    get('minutes').value = String(Math.floor(draft.seconds / 60)).padStart(2,'0');
    get('seconds').value = String(draft.seconds % 60).padStart(2,'0');
    for (const field of form.querySelectorAll('input, [data-scope]')) field.disabled = locked;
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

  function finish(save) {
    if (!form.reportValidity()) return;
    draft.name = get('game-name').value.trim();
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
    const updated = [...games];
    const target = index ?? games.length;
    updated[target] = draft;
    try {
      localStorage.setItem(storage, JSON.stringify(updated));
    } catch {
      error.textContent = '저장할 수 없습니다. 브라우저 저장 공간을 확인하세요.';
      return;
    }
    games = updated;
    settings('locked', target);
  }

  get('custom-new').onclick = () => settings('new');
  get('to-list').onclick = () => view === 'new' ? list() : settings('edit', index);
  get('less').onclick = () => updateEnds(-1);
  get('more').onclick = () => updateEnds(1);
  for (const button of form.querySelectorAll('[data-scope]')) button.onclick = () => scope(button.dataset.scope);
  get('secondary').onclick = () => {
    if (view === 'new') finish(true);
    else if (view === 'edit') settings('locked', index);
    else list();
  };
  form.onsubmit = event => {
    event.preventDefault();
    finish(view === 'edit');
  };
  form.addEventListener('click', e => {
    if (!e.target.closest('details')) get('extras').open = false;
  });
  return {valid, open(onLaunch, onBack) {
    launch = onLaunch;
    get('custom-back').onclick = () => { panel.hidden = true; onBack(); };
    list();
  }};
})();
