'use strict';

const byId = (id) => document.getElementById(id);
const ends = 6;
const endsPerSet = 3;
const current = byId('current');
const historyTable = byId('history');
const cameraStatus = byId('camera-status');
const video = byId('video');
const start = byId('start');
const pause = byId('pause');
const stop = byId('stop');
const confirmEnd = byId('confirm');

const mode = byId('mode');
const ranking = byId('ranking');
let shots = ranking.checked ? 6 : Number(mode.querySelector(':checked').value);
let scores = [];
let endIndex = 0;
let activeGame = false;
let cameraRequest = null;
const storageKey = byId('game').dataset.storageKey || 'robin-hood.previous-game.v1';
const scorePattern = /^(?:[0-9]+|[Xx])$/;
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
    if (!game || ![3, 6].includes(game.shots) || (game.ranking === true && game.shots !== 6) || !Number.isFinite(game.startedAt)
        || !Number.isFinite(game.playedMs) || game.playedMs < 0) return null;
    const validRows = Array.isArray(game.scores) && game.scores.length <= ends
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

function displayTimes() {
  const seconds = Math.floor(elapsedMs() / 1000);
  byId('elapsed').textContent = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(n => String(n).padStart(2, '0')).join(':');
  byId('started').textContent = startedAt
    ? new Date(startedAt).toLocaleTimeString('ko-KR', { hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '--:--:--';
}

function syncClock() {
  clearInterval(clockInterval);
  displayTimes();
  if (resumedAt !== null) clockInterval = setInterval(displayTimes, 500);
}

function saveGame() {
  const draft = [...current.querySelectorAll('input')].map(input => input.value);
  if (!startedAt || (previousGame && !scores.length && draft.every(value => value === ''))) return;
  previousGame = { shots, ranking: ranking.checked, scores: scores.map(row => [...row]), draft, startedAt, playedMs: elapsedMs() };
  persistPreviousGame();
}

function persistPreviousGame() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(previousGame));
    byId('storage-status').textContent = '';
  } catch {
    byId('storage-status').textContent = '브라우저 저장이 차단되어 이 탭에서만 불러올 수 있습니다.';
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
  const row = table.createTHead().insertRow();
  const labels = ['엔드', ...Array.from({length: shots}, (_, i) => i + 1), '계'];
  for (const label of labels) cell(row, 'th', label).scope = 'col';
}

function scoreInput(end, shot) {
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'point';
  input.inputMode = 'text';
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.pattern = scorePattern.source;
  input.title = '0 이상의 정수 또는 X를 입력하세요. 빈칸은 0점입니다.';
  input.addEventListener('input', () => {
    input.pattern = scorePattern.source;
    input.setCustomValidity('');
    if (input.validity.patternMismatch) input.setCustomValidity(input.title);
    if (input.validity.valid) clearScoreWarning(input);
  });
  input.addEventListener('blur', () => {
    if (!input.validity.valid) showScoreWarning(input);
  });
  input.addEventListener('invalid', event => {
    event.preventDefault();
    showScoreWarning(input);
    input.focus();
  });
  input.setAttribute('aria-label', end + '엔드 ' + shot + '발 점수');
  return input;
}

function showScoreWarning(input) {
  if (input.getAttribute('aria-invalid') === 'true') return;
  const warning = document.createElement('span');
  warning.className = 'score-warning';
  warning.id = input.closest('table').id + '-warning-' + input.parentElement.cellIndex
    + '-' + input.closest('tr').rowIndex;
  warning.setAttribute('role', 'alert');
  input.after(warning);
  warning.textContent = '0 이상의 정수 또는 X를 입력하세요.';
  input.setAttribute('aria-invalid', 'true');
  input.setAttribute('aria-describedby', warning.id);
}

function clearScoreWarning(input) {
  input.parentElement?.querySelector('.score-warning')?.remove();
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
  }
  cell(row, 'td', '', 'sum');
  updateControls();
}

function isX(point) {
  return point === 'X' || point === 'x';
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
  byId('average-value').textContent = averageScore(points);
  byId('x-count').textContent = 'X : ' + points.filter(isX).length;
}

function historyInput(end, shot) {
  const input = scoreInput(end + 1, shot + 1);
  function resetToSaved() {
    input.value = scores[end][shot];
    // An untouched score from an older game may contain a decimal.
    input.pattern = scorePattern.test(input.value) ? scorePattern.source : storedScorePattern.source;
    input.setCustomValidity('');
    clearScoreWarning(input);
  }
  resetToSaved();
  input.addEventListener('focus', () => input.select());
  input.addEventListener('keydown', event => {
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
    if (input.value === '') input.value = '0';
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
  const totalColumn = historyTable.tHead.rows[0].cells.length;
  if (ranking.checked) cell(historyTable.tHead.rows[0], 'th', '세트 계').scope = 'col';
  byId('history-block').style.gridTemplateColumns = 'repeat(' + historyTable.tHead.rows[0].cells.length + ', minmax(0, 1fr))';
  byId('shot-average').style.gridColumn = totalColumn - 1;
  byId('x-count').style.gridColumn = totalColumn;
  const body = historyTable.createTBody();
  for (let end = 0; end < ends; end++) {
    const row = body.insertRow();
    const saved = scores[end];
    const heading = cell(row, 'th', end + 1);
    heading.scope = 'row';
    if (saved) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'edit-score';
      button.textContent = end + 1;
      button.setAttribute('aria-label', (end + 1) + '엔드 점수 수정');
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
      label.textContent = (end / endsPerSet + 1) + '세트';
      const count = document.createElement('small');
      count.className = 'set-x-count';
      setCell.append(label, document.createElement('span'), count);
    }
  }
  const foot = historyTable.createTFoot().insertRow();
  cell(foot, 'th', '합계').scope = 'row';
  for (let i = 0; i <= shots; i++) cell(foot, 'th', '');
  if (ranking.checked) foot.lastElementChild.colSpan = 2;
  updateHistoryTotals();
}

function updateControls() {
  const paused = activeGame && resumedAt === null;
  start.disabled = activeGame;
  pause.disabled = !activeGame;
  pause.textContent = paused ? 'RESUME' : 'PAUSE';
  pause.classList.toggle('resume', paused);
  stop.disabled = !startedAt;
  window.idleSlides?.show(!startedAt);
  restore.disabled = paused || !previousGame || (activeGame && scores.length === ends);
  for (const field of historyTable.querySelectorAll('input, button')) field.disabled = paused;
  mode.disabled = activeGame;
  const canEnterScore = activeGame && !paused && scores.length < ends;
  confirmEnd.disabled = !canEnterScore;
  for (const input of current.querySelectorAll('input')) input.disabled = !canEnterScore;
  updateTotal();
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
  cameraStatus.textContent = '카메라 연결 중';
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } }, audio: false
    });
    if (request !== cameraRequest) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    video.srcObject = stream;
    cameraStatus.textContent = '';
  } catch (error) {
    if (request !== cameraRequest) return;
    cameraStatus.textContent = error.name === 'NotAllowedError'
      ? '카메라 사용 권한이 필요합니다' : '카메라를 연결할 수 없습니다';
  } finally {
    if (cameraRequest === request) cameraRequest = null;
  }
}

function newBoard(begin) {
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

mode.addEventListener('change', event => {
  shots = ranking.checked ? 6 : Number(event.target.value);
  newBoard(false);
});

start.addEventListener('click', () => {
  newBoard(true);
  showCamera();
  current.querySelector('input').focus();
});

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
  newBoard(false);
});

restore.addEventListener('click', () => {
  const game = previousGame;
  if (!game) return;
  if (activeGame) saveGame();
  shots = game.shots;
  mode.querySelector('input[value="' + (game.ranking === true ? 'ranking' : shots) + '"]').checked = true;
  scores = game.scores.map(row => [...row]);
  endIndex = Math.min(scores.length, ends - 1);
  startedAt = game.startedAt;
  playedMs = game.playedMs;
  activeGame = true;
  resumedAt = performance.now();
  renderCurrent(game.draft);
  renderHistory();
  syncClock();
  if (!confirmEnd.disabled) focusNextShot();
});

current.addEventListener('input', updateTotal);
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
  renderCurrent();
  current.querySelector('input').focus();
});

window.addEventListener('pagehide', () => {
  if (activeGame && scores.length === ends) saveGame();
  releaseCamera();
});
window.addEventListener('pageshow', showCamera);

newBoard(false);
