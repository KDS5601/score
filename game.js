'use strict';

const byId = (id) => document.getElementById(id);
const standardEnds = 6;
let rules = null;
let endStartedMs = 0;
let expired = false;
let deadline;
let ends = standardEnds;
const endsPerSet = 3;
const current = byId('current');
const historyTable = byId('history');
const cameraStatus = byId('camera-status');
const cameraToggle = byId('camera-toggle');
const video = byId('video');
const start = byId('start');
const pause = byId('pause');
const stop = byId('stop');
const confirmEnd = byId('confirm');
const t = (key, values) => window.i18n.t(key, values);
let cameraMessage = '';

const mode = byId('mode');
const ranking = byId('ranking');
const custom = byId('custom');
let shots;
let scores = [];
let endIndex = 0;
let activeGame = false;
let cameraRequest = null;
let previewCamera = false;
const storageKey = 'robin-hood.previous-game.v1';
const standardPattern = /^(?:0*(?:[0-9]|10)|[Xx])$/;
let scorePattern = standardPattern;
const storedScorePattern = /^(?:[0-9]+|[0-9]*\.[0-9]+|[Xx])$/;
const restore = byId('restore');
let previousGame = readPreviousGame();
let startedAt = 0;
let playedMs = 0;
let resumedAt = null;
let clockInterval;

function readPreviousGame() {
  try {
    const game = JSON.parse(localStorage.getItem(storageKey));
    if (!game || !Number.isFinite(game.startedAt)
        || !Number.isFinite(game.playedMs) || game.playedMs < 0) return null;
    if (game.rules && (!customMenu.valid(game.rules) || game.rules.ends !== game.customEnds
        || game.shots !== (game.rules.shots ?? 6) || !Number.isFinite(game.endStartedMs) || game.endStartedMs < 0
        || game.endStartedMs > game.playedMs)) return null;
    if (game.customEnds !== undefined) {
      if (game.ranking || !Number.isInteger(game.customEnds) || game.customEnds < 1 || (!game.rules && game.customEnds > 12)
          || !customMenu.validShots(game.shots)) return null;
    } else if (![3, 6].includes(game.shots) || (game.ranking === true && game.shots !== 6)) return null;
    const validRows = Array.isArray(game.scores) && game.scores.length <= (game.customEnds ?? standardEnds)
      && game.scores.every(row => Array.isArray(row) && row.length === game.shots
        && row.every(point => (typeof point === 'string' && storedScorePattern.test(point))
          || (Number.isSafeInteger(point) && point >= 0)));
    const validDraft = Array.isArray(game.draft) && game.draft.length === game.shots
      && game.draft.every(value => typeof value === 'string');
    return validRows && validDraft ? game : null;
  } catch {
    return null;
  }
}

function elapsedMs() {
  return playedMs + (resumedAt === null ? 0 : performance.now() - resumedAt);
}

function remainingMs() {
  if (!rules || rules.scope === 'none') return Infinity;
  return rules.seconds * 1000 - (elapsedMs() - (rules.scope === 'end' ? endStartedMs : 0));
}

function timeLabel(seconds) {
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
}

function displayTimes() {
  const left = remainingMs();
  if (Number.isFinite(left)) byId('remaining').textContent = timeLabel(Math.max(0, Math.ceil(left / 1000)));
  if (activeGame && !expired && left <= 0) {
    // Resolve unfinished edits before disabling validation on the inputs.
    for (const field of document.querySelectorAll('.point:invalid')) {
      field.value = field.defaultValue;
      validateScore(field);
    }
    expired = true;
    updateControls();
  }
  const seconds = Math.floor(elapsedMs() / 1000);
  byId('elapsed').textContent = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(n => String(n).padStart(2, '0')).join(':');
  byId('started').textContent = startedAt
    ? new Date(startedAt).toLocaleTimeString('ko-KR', { hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '--:--:--';
}

function syncClock() {
  clearInterval(clockInterval);
  clearTimeout(deadline);
  displayTimes();
  if (resumedAt !== null) {
    clockInterval = setInterval(displayTimes, 250);
    const left = remainingMs();
    if (Number.isFinite(left) && left > 0) deadline = setTimeout(displayTimes, Math.ceil(left));
  }
}

function saveGame() {
  const draft = [...current.querySelectorAll('input')].map(input => input.value);
  if (!startedAt || (previousGame && !scores.length && draft.every(value => value === ''))) return;
  previousGame = { shots, ranking: ranking.checked, scores: scores.map(row => [...row]), draft, startedAt, playedMs: elapsedMs() };
  if (custom.checked) {
    previousGame.customEnds = ends;
    if (rules) Object.assign(previousGame, {rules, endStartedMs});
  }
  persistPreviousGame();
}

function persistPreviousGame() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(previousGame));
    byId('storage-status').textContent = '';
  } catch {
    byId('storage-status').textContent = window.i18n.staffText('storageWarning');
  }
}

function cell(row, tag, value, className = '') {
  const element = document.createElement(tag);
  element.textContent = value;
  element.className = className;
  row.append(element);
  return element;
}

function makeHeader(table) {
  table.replaceChildren();
  const columns = document.createElement('colgroup');
  for (let i = 0; i < shots + 2 + (table === historyTable && ranking.checked ? 1 : 0); i++) {
    const column = document.createElement('col');
    column.className = i === 0 ? 'end-column' : i <= shots ? 'shot-column' : i === shots + 1 ? 'total-column' : 'set-column';
    columns.append(column);
  }
  table.append(columns);
  const row = table.createTHead().insertRow();
  const labels = [t('end'), ...Array.from({length: shots}, (_, i) => i + 1), t(table === current ? 'total' : 'endTotal')];
  for (const label of labels) cell(row, 'th', label).scope = 'col';
}

function customPattern(options) {
  const number = options.high ? '[0-9]+' : '0*[0-9]';
  const fraction = options.decimal ? '(?:[.][0-9]+)?' : '';
  const ten = options.decimal ? '0*10(?:[.]0+)?' : '0*10';
  return new RegExp('^(?:' + number + fraction + '|' + ten + '|[Xx])$');
}

function scoreHint() {
  if (!rules) return t('scoreHint');
  return [rules.high ? '0 이상' : '0~10', rules.decimal ? '소수 가능' : '정수', 'X'].join(' · ');
}

function scoreInput(end, shot) {
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'point';
  input.inputMode = 'text';
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.pattern = scorePattern.source;
  input.title = scoreHint();
  input.dataset.end = end;
  input.dataset.shot = shot;
  input.addEventListener('input', event => {
    if (!event.isComposing) validateScore(input);
  });
  input.addEventListener('compositionend', () => validateScore(input));
  input.addEventListener('keydown', event => {
    // Deleting an already empty field after a rejected paste emits no input event.
    if (!event.isComposing && !input.value && ['Backspace', 'Delete'].includes(event.key)) validateScore(input);
  });
  input.addEventListener('blur', () => {
    if (!input.validity.valid) showScoreWarning(input);
  });
  input.addEventListener('invalid', event => {
    event.preventDefault();
    showScoreWarning(input);
    input.focus();
  });
  input.setAttribute('aria-label', t('scoreLabel', {end, shot}));
  return input;
}

function validateScore(input) {
  // Convert only full-width digits and X, after the IME has finished composing.
  const value = input.value.replace(/[０-９Ｘｘ]+/g, text => text.normalize('NFKC'));
  const tooHigh = !rules?.high && Number(value) > 10;
  // Reject the entire edit, including a paste. Never truncate 100 to 10.
  if (tooHigh) input.value = input.defaultValue;
  else if (value !== input.value) input.value = value;
  input.pattern = scorePattern.source;
  decorateScore(input);
  input.setCustomValidity(tooHigh || input.validity.patternMismatch ? input.title : '');
  if (tooHigh) showScoreWarning(input);
  if (input.validity.valid) {
    input.defaultValue = input.value;
    clearScoreWarning(input);
  }
}

function showScoreWarning(input) {
  input.setAttribute('aria-invalid', 'true');
  input.setAttribute('aria-describedby', input.closest('table').id + '-warning');
}

function clearScoreWarning(input) {
  input.removeAttribute('aria-invalid');
  input.removeAttribute('aria-describedby');
}

function renderCurrent(draft = []) {
  makeHeader(current);
  const row = current.createTBody().insertRow();
  cell(row, 'th', endIndex + 1).scope = 'row';
  for (let i = 0; i < shots; i++) {
    const input = scoreInput(endIndex + 1, i + 1);
    input.value = scores[endIndex]?.[i] ?? draft[i] ?? '';
    cell(row, 'td', '').append(input);
    if (scores[endIndex]) decorateScore(input);
    else validateScore(input);
  }
  cell(row, 'td', '', 'sum');
  updateControls();
}

function isX(point) {
  return point === 'X' || point === 'x';
}

function decorateScore(input) {
  input.classList.toggle('is-x', isX(input.value));
}

function scaledTotal(points) {
  const parts = points.map(point => {
    const value = isX(point) ? '10' : String(point);
    const [whole, fraction = ''] = value.split('.');
    return { whole, fraction };
  });
  // Add integers at a common decimal scale to preserve every entered digit.
  const scale = Math.max(0, ...parts.map(part => part.fraction.length));
  const sum = parts.reduce((total, { whole, fraction }) =>
    total + BigInt(whole + fraction.padEnd(scale, '0')), 0n);
  return { sum, scale };
}

function averageScore(points) {
  if (!points.length) return '0.00';
  const { sum, scale } = scaledTotal(points);
  const divisor = BigInt(points.length) * 10n ** BigInt(scale);
  // Round once, to the nearest hundredth, including exact half points.
  const hundredths = (sum * 100n + divisor / 2n) / divisor;
  return (hundredths / 100n) + '.' + String(hundredths % 100n).padStart(2, '0');
}

function sumScores(points) {
  const { sum, scale } = scaledTotal(points);
  const digits = String(sum).padStart(scale + 1, '0');
  const split = digits.length - scale;
  const fraction = digits.slice(split).replace(/0+$/, '');
  return fraction ? digits.slice(0, split) + '.' + fraction : digits.slice(0, split);
}

function updateTotal() {
  const entered = scores[endIndex] ?? [...current.querySelectorAll('input')].map(input => input.value).filter(value => scorePattern.test(value));
  current.querySelector('.sum').textContent = sumScores(entered);
  const points = scores.slice(0, endIndex).flat().concat(entered);
  const total = byId('total-value');
  total.textContent = total.title = sumScores(points);
  // Fit longer decimal totals without changing the standard scoreboard.
  total.style.fontSize = rules && total.textContent.length > 3
    ? Math.max(0.36, 3.15 / total.textContent.length) + 'em' : '';
  byId('maximum-value').textContent = '/ ' + (ends * shots * 10);
  byId('average-value').textContent = averageScore(points);
  byId('average-value').title = averageScore(points);
  byId('x-count').textContent = t('count', {n: points.filter(isX).length});
}

function historyInput(end, shot) {
  const input = scoreInput(end + 1, shot + 1);
  function resetToSaved() {
    input.value = scores[end][shot];
    input.defaultValue = input.value;
    decorateScore(input);
    // An untouched score from an older game may contain a decimal.
    input.pattern = scorePattern.test(input.value) ? scorePattern.source : storedScorePattern.source;
    input.setCustomValidity('');
    clearScoreWarning(input);
  }
  resetToSaved();
  input.addEventListener('focus', () => input.select());
  input.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      resetToSaved();
      input.blur();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (input.reportValidity()) input.blur();
    }
  });
  input.addEventListener('blur', () => {
    if (!input.validity.valid) return;
    if (input.value === '') input.value = input.defaultValue = '0';
    if (input.value === String(scores[end][shot])) return;
    scores[end][shot] = input.value;
    updateHistoryTotals();
    if (end === endIndex) renderCurrent();
    else updateTotal();
    if (scores.length === ends) saveGame();
  });
  return input;
}

function updateHistoryTotals() {
  const body = historyTable.tBodies[0];
  const totals = Array.from({ length: shots }, (_, shot) => sumScores(scores.map(row => row[shot])));
  scores.forEach((points, end) => {
    body.rows[end].querySelector('.sum').textContent = sumScores(points);
  });
  historyTable.querySelectorAll('.set-total').forEach((setCell, set) => {
    const first = set * endsPerSet;
    const points = scores.slice(first, first + endsPerSet).flat();
    setCell.querySelector('span').textContent = points.length ? sumScores(points) : '–';
    setCell.querySelector('.set-x-count').textContent = 'X : ' + points.filter(isX).length;
  });
  const footer = historyTable.tFoot.rows[0];
  [...totals, sumScores(totals)].forEach((total, i) => {
    footer.cells[i + 1].textContent = scores.length ? total : '';
  });
}

function renderHistory() {
  makeHeader(historyTable);
  if (ranking.checked) cell(historyTable.tHead.rows[0], 'th', t('setTotal')).scope = 'col';
  const body = historyTable.createTBody();
  for (let end = 0; end < ends; end++) {
    const row = body.insertRow();
    row.classList.toggle('current-end', activeGame && end === endIndex && scores.length < ends);
    const saved = scores[end];
    const heading = cell(row, 'th', end + 1);
    heading.scope = 'row';
    if (saved) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'edit-score';
      button.textContent = end + 1;
      button.dataset.end = end + 1;
      button.setAttribute('aria-label', t('editEnd', {end: end + 1}));
      button.addEventListener('click', () => row.querySelector('input').focus());
      heading.replaceChildren(button);
    }
    for (let shot = 0; shot < shots; shot++) {
      const point = cell(row, 'td', '');
      if (saved) point.append(historyInput(end, shot));
    }
    cell(row, 'td', '', 'sum');
    if (ranking.checked && end % endsPerSet === 0) {
      row.classList.add('set-start');
      const setCell = cell(row, 'td', '', 'set-total');
      setCell.rowSpan = endsPerSet;
      const label = document.createElement('small');
      label.className = 'set-label';
      label.dataset.set = end / endsPerSet + 1;
      label.textContent = t('set', {n: label.dataset.set});
      const count = document.createElement('small');
      count.className = 'set-x-count';
      setCell.append(label, document.createElement('span'), count);
    }
  }
  const foot = historyTable.createTFoot().insertRow();
  cell(foot, 'th', t('footer')).scope = 'row';
  for (let i = 0; i <= shots; i++) cell(foot, 'th', '');
  if (ranking.checked) foot.lastElementChild.colSpan = 2;
  updateHistoryTotals();
}

function updateCameraPanel() {
  if (activeGame) previewCamera = false;
  const cameraOnly = activeGame || !byId('custom-panel').hidden;
  cameraToggle.hidden = cameraOnly;
  cameraToggle.setAttribute('aria-pressed', String(previewCamera));
  window.idleSlides?.show(!cameraOnly, previewCamera);
}

cameraToggle.addEventListener('click', () => {
  if (activeGame) return;
  previewCamera = !previewCamera;
  updateCameraPanel();
  if (previewCamera) showCamera();
});

function updateControls() {
  const paused = activeGame && resumedAt === null;
  const inMenu = !byId('custom-panel').hidden;
  byId('game').dataset.screen = startedAt ? 'game' : inMenu ? 'custom' : 'start';
  byId('composition').textContent = custom.checked ? ends + '엔드 · ' + ends * shots + '발' : '';
  byId('countdown').hidden = !activeGame || !rules || rules.scope === 'none';
  if (rules?.scope === 'end') byId('timer-label').textContent = (endIndex + 1) + ' / ' + ends + '엔드 남은 시간';
  byId('countdown').classList.toggle('expired', expired);
  for (const warning of document.querySelectorAll('.score-warning')) {
    warning.textContent = rules ? scoreHint() : t('scoreWarning');
  }
  byId('game').dataset.mode = mode.querySelector(':checked').value;
  document.querySelectorAll('.menu-modes button').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.mode === byId('game').dataset.mode));
  });
  start.disabled = activeGame || inMenu;
  pause.disabled = !activeGame;
  pause.textContent = window.i18n.staffText(paused ? 'resume' : 'pause');
  pause.classList.toggle('resume', paused);
  stop.disabled = !startedAt;
  updateCameraPanel();
  restore.disabled = paused || !previousGame || (activeGame && scores.length === ends);
  for (const field of historyTable.querySelectorAll('input, button')) field.disabled = paused || expired;
  mode.disabled = activeGame;
  const canEnterScore = activeGame && !paused && scores.length < ends;
  [...historyTable.tBodies[0]?.rows ?? []].forEach((row, index) => {
    row.classList.toggle('current-end', activeGame && index === endIndex && scores.length < ends);
  });
  confirmEnd.disabled = !canEnterScore || (expired && rules?.scope !== 'end');
  for (const input of current.querySelectorAll('input')) input.disabled = !canEnterScore || expired;
  if (ends > 6 && activeGame) {
    const body = historyTable.tBodies[0];
    const row = body?.rows[endIndex];
    if (row) body.scrollTop = Math.max(0, (endIndex + 1) * row.getBoundingClientRect().height - body.clientHeight);
  }
  updateTotal();
}

// A delayed timer callback in a background tab must not allow late edits.
for (const table of [current, historyTable]) {
  table.addEventListener('beforeinput', event => {
    if (remainingMs() <= 0) {
      event.preventDefault();
      displayTimes();
    }
  }, true);
}

function releaseCamera() {
  cameraRequest = null;
  if (video.srcObject) {
    for (const track of video.srcObject.getTracks()) track.stop();
    video.srcObject = null;
  }
}

async function showCamera() {
  if (cameraRequest || video.srcObject?.active) return;
  const request = Symbol();
  cameraRequest = request;
  cameraMessage = 'cameraConnecting';
  cameraStatus.textContent = t(cameraMessage);
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } }, audio: false
    });
    if (request !== cameraRequest) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    video.srcObject = stream;
    cameraMessage = '';
    cameraStatus.textContent = '';
  } catch (error) {
    if (request !== cameraRequest) return;
    cameraMessage = error.name === 'NotAllowedError' ? 'cameraPermission' : 'cameraUnavailable';
    cameraStatus.textContent = t(cameraMessage);
  } finally {
    if (cameraRequest === request) cameraRequest = null;
  }
}

function newBoard(begin) {
  expired = false;
  endStartedMs = 0;
  activeGame = begin;
  startedAt = begin ? Date.now() : 0;
  resumedAt = begin ? performance.now() : null;
  playedMs = 0;
  scores = [];
  endIndex = 0;
  renderCurrent();
  renderHistory();
  syncClock();
}

function applySettings(options = null, legacy = null) {
  rules = options;
  const title = byId('custom-title');
  const name = typeof rules?.name === 'string' ? rules.name.trim() : '';
  title.textContent = title.title = custom.checked ? name || '커스텀 게임' : '';
  scorePattern = rules ? customPattern(rules) : standardPattern;
  ends = rules?.ends ?? legacy?.customEnds ?? standardEnds;
  shots = legacy?.shots ?? rules?.shots ?? (ranking.checked || custom.checked ? 6 : Number(mode.querySelector(':checked').value));
  historyTable.style.setProperty('--ends', ends);
  historyTable.classList.toggle('scrolling', ends > 6);
  if (rules) {
    const perEnd = rules.scope === 'end';
    const duration = timeLabel(rules.seconds);
    if (!perEnd) byId('timer-label').textContent = '게임 전체 남은 시간';
    byId('timer-note').textContent = perEnd ? '새 엔드마다 ' + duration + '으로 초기화' : '경기 중 계속 차감';
    byId('duration-label').textContent = '/ ' + duration;
  }
}

function resetBoard() {
  byId('custom-panel').hidden = true;
  if (custom.checked) mode.querySelector('[value="6"]').checked = true;
  configureBoard();
}

function configureBoard() {
  if (activeGame) return;
  applySettings();
  newBoard(false);
}

mode.addEventListener('change', configureBoard);

document.querySelectorAll('.menu-modes button').forEach(button => {
  button.addEventListener('click', () => {
    if (activeGame) return;
    const field = mode.querySelector('input[value="' + button.dataset.mode + '"]');
    if (field === custom) {
      customMenu.open(options => {
        custom.checked = true;
        applySettings(options);
        beginGame();
      }, updateControls);
      updateControls();
      showCamera();
      return;
    }
    field.checked = true;
    configureBoard();
  });
});

byId('menu-start').addEventListener('click', () => start.click());

// Translate existing nodes in place so drafts, edits and focus survive a language change.
window.addEventListener('languagechange', () => {
  for (const table of [current, historyTable]) {
    if (!table.tHead) continue;
    table.tHead.rows[0].cells[0].textContent = t('end');
    table.tHead.rows[0].cells[shots + 1].textContent = t(table === current ? 'total' : 'endTotal');
  }
  if (ranking.checked) historyTable.tHead.rows[0].cells[shots + 2].textContent = t('setTotal');
  if (historyTable.tFoot) historyTable.tFoot.rows[0].cells[0].textContent = t('footer');
  document.querySelectorAll('.point').forEach(input => {
    input.title = scoreHint();
    input.setAttribute('aria-label', t('scoreLabel', input.dataset));
    if (input.validity.customError) input.setCustomValidity(input.title);
  });
  document.querySelectorAll('.edit-score').forEach(button => button.setAttribute('aria-label', t('editEnd', button.dataset)));
  document.querySelectorAll('.set-label').forEach(label => label.textContent = t('set', {n: label.dataset.set}));
  cameraStatus.textContent = cameraMessage ? t(cameraMessage) : '';
  updateControls();
});

start.addEventListener('click', beginGame);

function beginGame() {
  newBoard(true);
  showCamera();
  current.querySelector('input').focus();
}

function freezeClock() {
  playedMs = elapsedMs();
  resumedAt = null;
}

function focusNextShot() {
  const fields = [...current.querySelectorAll('input')];
  (fields.find(input => !input.value || !input.validity.valid) ?? fields[0]).focus();
}

pause.addEventListener('click', () => {
  if (resumedAt === null) {
    resumedAt = performance.now();
  } else {
    freezeClock();
  }
  updateControls();
  syncClock();
  if (!confirmEnd.disabled) focusNextShot();
});

stop.addEventListener('click', () => {
  saveGame();
  activeGame = false;
  resetBoard();
});

restore.addEventListener('click', () => {
  const game = previousGame;
  if (!game) return;
  if (activeGame) saveGame();
  if (game.customEnds) {
    custom.checked = true;
  } else {
    mode.querySelector('input[value="' + (game.ranking === true ? 'ranking' : game.shots) + '"]').checked = true;
  }
  byId('custom-panel').hidden = true;
  applySettings(game.rules, game);
  expired = false;
  endStartedMs = game.endStartedMs || 0;
  scores = game.scores.map(row => [...row]);
  endIndex = Math.min(scores.length, ends - 1);
  startedAt = game.startedAt;
  playedMs = game.playedMs;
  activeGame = true;
  resumedAt = performance.now();
  renderCurrent(game.draft);
  renderHistory();
  updateControls();
  syncClock();
  if (!confirmEnd.disabled) focusNextShot();
});

current.addEventListener('input', updateTotal);
current.addEventListener('compositionend', updateTotal);
current.addEventListener('keydown', event => {
  if (!event.target.matches('.point') || event.isComposing) return;
  const next = event.target.parentElement.nextElementSibling?.querySelector('input');
  if (event.key === 'Tab' && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey
      && !next && event.target.value !== '') {
    event.preventDefault();
    if (!event.repeat) event.target.form.requestSubmit(confirmEnd);
  } else if (event.key === 'Enter' && next) {
    event.preventDefault();
    if (event.target.reportValidity()) next.focus();
  }
});

byId('end-form').addEventListener('submit', event => {
  event.preventDefault();
  if (remainingMs() <= 0) displayTimes();
  if (confirmEnd.disabled) return;
  const invalidEdit = historyTable.querySelector('input:invalid');
  if (invalidEdit) {
    invalidEdit.reportValidity();
    return;
  }
  scores.push([...current.querySelectorAll('input')].map(input => input.value || '0'));
  renderHistory();
  if (scores.length === ends) {
    // Lock score entry but keep the match clock running until PAUSE or STOP.
    renderCurrent();
    saveGame();
    return;
  }
  endIndex++;
  if (rules?.scope === 'end') {
    endStartedMs = elapsedMs();
    expired = false;
    syncClock();
  }
  renderCurrent();
  current.querySelector('input').focus();
});

window.addEventListener('pagehide', () => {
  if (activeGame && scores.length === ends) saveGame();
  releaseCamera();
});
window.addEventListener('pageshow', showCamera);

configureBoard();
