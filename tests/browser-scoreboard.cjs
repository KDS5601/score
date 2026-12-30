// Run: PLAYWRIGHT_CORE_PATH=/path/to/playwright-core node tests/browser-scoreboard.cjs
// Optional: CHROME_PATH=/path/to/chrome SCORE_SCREENSHOTS=/path/to/output
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core');
const root = path.resolve(__dirname, '..');
const mime = {'.html':'text/html', '.css':'text/css', '.js':'text/javascript', '.svg':'image/svg+xml', '.woff2':'font/woff2'};
const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  fs.readFile(file, (error, data) => {
    res.writeHead(error ? 404 : 200, {'Content-Type': mime[path.extname(file)] || 'application/octet-stream'});
    res.end(error ? 'Not found' : data);
  });
});
const regular = [['5','X','7','8','8','6'], ['8','8','9','X','8','8'], ['6','7','7','7','8','8'], ['7','7','9','9','9','X'], ['9','9','9','10','10','10'], ['8','8','9','10','10','10']];
const mini = regular.map(row => row.slice(0,3));
const storageKey = 'robin-hood.previous-game.v1';
const labels = {
  ko: ['지금 이 자리 광고주 모집', '점수표', '확인', '회'],
  en: ['Advertise here', 'SCORECARD', 'CONFIRM', ''],
  zh: ['广告位招租', '计分表', '确认', '次'],
  ja: ['広告募集中', 'スコア表', '確認', '回']
};
let browser;
let checks = 0;
const errors = [];
const failedAssets = [];
function check(condition, message) { assert.ok(condition, message); checks++; }
async function checkMenuModes(page) {
  const menu = page.locator('.menu-modes');
  check(await menu.getAttribute('lang')==='ko', 'mode names marked as Korean');
  assert.deepEqual(await menu.locator('button').allTextContents(), ['미니','정규','랭킹','커스텀']);
  checks++;
}
async function checkCamera(page) {
  await page.waitForFunction(() => document.querySelector('#video').readyState >= 2);
  check(await page.locator('#video').evaluate(video => {
    const style = getComputedStyle(video);
    const frame = video.closest('.camera').getBoundingClientRect();
    const box = video.getBoundingClientRect();
    return box.width>0 && style.visibility==='visible' && style.objectFit==='cover' && style.objectPosition==='50% 50%'
      && ['top','right','bottom','left'].every(edge => Math.abs(box[edge]-frame[edge])<1);
  }), 'playing video fills the frame and stays centered');
}
async function checkPreview(page) {
  const toggle = page.locator('#camera-toggle');
  await page.locator('.camera').click();
  await checkCamera(page);
  check(await toggle.getAttribute('aria-pressed')==='true' && await page.locator('#slides').isHidden(), 'idle click shows camera');
  check(await page.locator('#menu-start').isVisible() && await page.locator('#stop').isDisabled(), 'preview does not start a game');
  await page.locator('.camera').click();
  check(await toggle.getAttribute('aria-pressed')==='false' && await page.locator('#slides').isVisible() && await page.locator('#video').isHidden(), 'second click shows ads');
}
async function checkStaffBar(page, paused=false) {
  const staff = await page.locator('.controls').evaluate(header => [
    header.lang, header.querySelector('#mode').getAttribute('aria-label'),
    ...Array.from(header.querySelectorAll('button, [data-i18n="elapsed"], #mode span'), e => e.textContent)
  ]);
  assert.deepEqual(staff, ['ko','경기 방식','직전 경기 불러오기','START',paused?'RESUME':'PAUSE','STOP','경과 시간','미니','정규','랭킹','커스텀']);
  checks++;
}
async function checkWarning(page, table) {
  const warning = page.locator('#'+table+'-warning');
  check(await warning.isVisible(), table+' warning visible');
  check(await warning.evaluate(el => {
    const box = el.getBoundingClientRect();
    const frame = el.nextElementSibling.getBoundingClientRect();
    return box.bottom <= frame.top && box.left >= frame.left && box.right <= frame.right+1
      && el.textContent.includes('10') && el.textContent.includes('X');
  }), table+' warning fits above the table and explains the score limit');
}
async function shotValues(page) { return page.locator('#current input').evaluateAll(fields => fields.map(field => field.value)); }
async function fillEnd(page, row) {
  for (let i=0; i<row.length; i++) await page.locator('#current input').nth(i).fill(row[i]);
}
async function submitEnd(page, row) {
  await fillEnd(page, row);
  await page.locator('#current input').last().press('Tab');
}
async function snapshot(page, name) {
  if (!process.env.SCORE_SCREENSHOTS) return;
  fs.mkdirSync(process.env.SCORE_SCREENSHOTS, {recursive:true});
  // Hide the synthetic camera test pattern for readable design review images.
  await page.waitForTimeout(120);
  await page.screenshot({path:path.join(process.env.SCORE_SCREENSHOTS, name+'.png'), fullPage:true,
    style:'#video {visibility:hidden !important} #camera-status {visibility:hidden}'});
}
// Keep test registrations off the live scoreboard, even when testing from a local server.
const presets = new Map();
const deleted = new Set();
let revision = 0;
async function syncGames(route) {
  const {op, game, revision:seen} = route.request().postDataJSON();
  const headers = {'Access-Control-Allow-Origin':'*'};
  if (op === 'save') {
    assert.equal(game.version, presets.get(game.id)?.version ?? 0);
    assert.ok(!('scores' in game));
    presets.set(game.id, {...game, version:++revision});
  } else if (op === 'delete') {
    assert.equal(game.version, presets.get(game.id)?.version ?? 0);
    presets.delete(game.id);
    deleted.add(game.id);
    revision++;
  } else if (seen === revision) {
    return route.fulfill({status:204,headers});
  }
  return route.fulfill({headers,json:{revision,games:[...presets.values()],deleted:[...deleted]}});
}
async function freshPage(viewport={width:1287,height:724}) {
  const context = await browser.newContext({viewport});
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.url().startsWith(base) && response.status() >= 400) failedAssets.push(response.url());
  });
  await page.route('**/slides.json?*', route => route.fulfill({json:[]}));
  await page.route('**/api/sync', syncGames);
  await page.goto(base + '/');
  await page.waitForSelector('#menu-start');
  await page.evaluate(() => document.fonts.ready);
  return {page, context};
}
let base;
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless:true, args:['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']
  });
  try {
    {
      const {page, context} = await freshPage();
      await checkMenuModes(page);
      page.setDefaultTimeout(4000);
      const menu = '.menu-modes [data-mode="custom"]';
      const title = page.locator('#custom-title');
      const options = ['10점 초과 입력', '소수점 입력'];
      const legacy = {name:'기존 연습', description:'종전 설정', ends:5, scope:'none',
        seconds:180, high:false, decimal:false};
      const seedLegacy = async target => {
        await target.evaluate(game => localStorage.setItem('robin-hood.custom-games.v1', JSON.stringify([game])), legacy);
        await target.reload();
        await target.click(menu);
        await target.getByText('공용 목록 · 자동 동기화').waitFor({timeout:4000});
        assert.equal(await target.getByText(legacy.name, {exact:true}).count(), 1);
        assert.equal(await target.evaluate(() => localStorage.getItem('robin-hood.custom-games.v1')), '[]');
      };
      await seedLegacy(page);
      assert.equal(presets.size, 1);
      assert.equal([...presets.values()][0].shots, 6);
      await snapshot(page, 'custom-list');
      await page.click('#custom-new');
      assert.ok(await page.isHidden('#delete-game'));
      assert.equal(await page.inputValue('#custom-shots'), '6');
      assert.deepEqual(await page.locator('#custom-shots option').allTextContents(),
        ['1발','2발','3발','4발','5발','6발','7발','8발']);
      await page.click('#extras summary');
      assert.deepEqual(await page.locator('#extras label').allTextContents(), options);
      await snapshot(page, 'custom-options');
      await page.click('#extras summary');
      await page.fill('#game-name', '연습');
      await page.click('#secondary');
      await page.waitForSelector('#custom-settings[data-view="locked"]');
      assert.ok(await page.isDisabled('#more'));
      assert.ok(await page.isDisabled('#custom-shots'));
      assert.equal(await page.textContent('#saved-summary small'), '10점 초과 · 소수점 ON');
      await page.click('#to-list');
      assert.ok(await page.isHidden('#delete-game'));
      assert.deepEqual(await page.locator('#extras label').allTextContents(), options);
      await page.fill('#game-name', '주말 연습');
      await page.fill('#game-description', '일곱 엔드');
      await page.selectOption('#custom-shots', '8');
      for (let i=0; i<4; i++) await page.click('#more');
      assert.equal(await page.textContent('#custom-ends'), '7 엔드 (56발)');
      await page.click('[data-scope="none"]');
      await page.click('#primary');
      await page.waitForSelector('#custom-settings[data-view="locked"]');
      await snapshot(page, 'custom-locked');
      const [edit,remove] = await page.locator('.settings-actions button').evaluateAll(buttons =>
        buttons.map(button => {
          const {x,y,width,height} = button.getBoundingClientRect();
          const {backgroundImage,color,font} = getComputedStyle(button);
          return {x,style:{y,width,height,backgroundImage,color,font}};
        }));
      assert.ok(remove.x > edit.x);
      assert.deepEqual(remove.style,edit.style);
      await page.click('#delete-game');
      assert.equal(await page.textContent('#delete-name'), '주말 연습');
      await snapshot(page, 'custom-delete');
      await page.click('#delete-cancel');
      assert.equal(deleted.size,0);
      const second = await freshPage({width:390,height:844});
      await seedLegacy(second.page);
      assert.equal(presets.size, 2);
      await second.page.getByText('주말 연습', {exact:true}).click({timeout:4000});
      assert.equal(await second.page.inputValue('#custom-shots'), '8');
      await second.page.click('#primary');
      assert.equal(await second.page.textContent('#custom-title'), '주말 연습');
      assert.equal(await second.page.locator('#current input').count(), 8);
      await snapshot(second.page, 'custom-second-device');
      await page.reload();
      await page.click(menu);
      await page.getByText('주말 연습', {exact:true}).click();
      await page.click('#primary');
      assert.ok(await title.isVisible());
      assert.equal(await title.textContent(), '주말 연습');
      assert.equal(await page.textContent('#maximum-value'), '/ 560');
      assert.ok(await page.isHidden('#countdown'));
      await submitEnd(page, ['X','12.5','8','7','2','1','4','5']);
      await fillEnd(page, ['6']);
      await page.click('#stop');
      await second.page.click('#stop');
      await second.page.click(menu);
      await second.page.getByText('주말 연습', {exact:true}).click();
      await second.page.click('#delete-game');
      await second.page.click('#delete-confirm');
      await second.page.waitForSelector('#custom-list', {timeout:4000});
      assert.equal(presets.size,1);
      await second.context.close();
      await page.reload();
      await page.click('#restore');
      assert.equal(await title.textContent(), '주말 연습');
      assert.deepEqual(await shotValues(page), ['6','','','','','','','']);
      assert.equal(await page.textContent('#total-value'), '55.5');
      assert.equal(await page.textContent('#composition'), '7엔드 · 56발');
      assert.ok(await page.locator('#history tbody').evaluate(el => el.scrollHeight > el.clientHeight));
      assert.ok(await page.locator('#total-value').evaluate(el => el.scrollWidth <= el.clientWidth));
      await snapshot(page, 'custom-seven');
      await page.click('#stop');
      await page.click(menu);
      await page.getByText('공용 목록 · 자동 동기화').waitFor();
      const cards = page.locator('#saved-games');
      assert.equal(await cards.getByText('주말 연습', {exact:true}).count(),0);
      assert.equal(await cards.getByText(legacy.name, {exact:true}).count(),1);
      await page.getByText('스피드 챌린지', {exact:true}).click();
      await page.click('#delete-game');
      await page.click('#delete-confirm');
      await page.waitForSelector('#custom-list');
      assert.equal(await cards.getByText('스피드 챌린지', {exact:true}).count(),0);
      await page.click('#custom-new');
      await page.click('[data-scope="end"]');
      await page.fill('#game-name', '등록하지 않은 이름');
      await page.fill('#minutes','00');
      await page.fill('#seconds','01');
      await page.click('#primary');
      await page.waitForSelector('#current input:disabled');
      assert.equal(await title.textContent(), '커스텀 게임');
      assert.equal(await page.textContent('#remaining'), '00:00');
      await page.click('#confirm');
      assert.ok(await page.locator('#current input').first().isEnabled());
      await page.click('#stop');
      await page.click(menu);
      await page.click('#custom-new');
      await page.fill('#minutes','00');
      await page.fill('#seconds','01');
      await page.click('#primary');
      await page.waitForSelector('#current input:disabled');
      assert.equal(await title.textContent(), '커스텀 게임');
      assert.ok(await page.isDisabled('#confirm'));
      await snapshot(page, 'custom-expired');
      await page.click('#stop');
      await page.click('.menu-modes [data-mode="3"]');
      await page.click('#menu-start');
      assert.equal(await page.textContent('#maximum-value'), '/ 180');
      assert.ok(await title.isHidden());
      assert.equal(presets.size, 1);
      assert.equal(deleted.size, 2);
      await context.close();
    }
    if (process.argv.includes('--custom')) {
      assert.deepEqual(errors, []);
      assert.deepEqual(failedAssets, []);
      console.log('PASS: custom game and return to mini');
      return;
    }
    // The complete four-language, three-mode matrix, including both ranking sets.
    for (const language of ['ko','en','zh','ja']) {
      const {page, context} = await freshPage();
      await page.click('[data-language="'+language+'"]');
      const [ad, scorecard, confirm, countSuffix] = labels[language];
      await checkStaffBar(page);
      await checkMenuModes(page);
      check(await page.locator('#menu-start').textContent()==='START', language+' menu start');
      check(await page.locator('.language-panel h2').textContent()==='언어 / Language', language+' menu language heading');
      check(await page.locator('#slides strong').textContent()===ad && await page.locator('#video').isHidden(), language+' idle ad without camera bleed');
      await snapshot(page, 'start-'+language);
      await checkPreview(page);
      for (const mode of ['3','6','ranking']) {
        await page.click('.menu-modes [data-mode="'+mode+'"]');
        await page.click('#menu-start');
        const rows = mode === '3' ? mini : regular;
        await checkStaffBar(page);
        await checkCamera(page);
        check(await page.locator('#camera-toggle').isHidden(), 'no ad toggle during a game');
        check(await page.locator('#confirm').textContent()===confirm && await page.locator('#history').getAttribute('aria-label')===scorecard, language+' customer scorecard');
        check(await page.locator('#video').isVisible() && await page.locator('#slides').isHidden(), 'game camera replaces idle ad');
        check(await page.locator('#current input').count() === rows[0].length, language+' '+mode+' shot count');
        check(await page.locator('#mode input:checked + span').evaluate(element=>getComputedStyle(element).backgroundImage.includes('mode-active.svg')), 'selected mode uses active color');
        for (let end=0; end<6; end++) {
          await fillEnd(page, rows[end]);
          const expected = rows[end].reduce((sum, score) => sum+(score==='X'?10:Number(score)),0);
          check(await page.locator('#current .sum').textContent() === String(expected), 'live end total');
          if (end===0) {
            check(await page.locator('#current .is-x').count()===1, 'X is highlighted in current input');
            check(await page.locator('.summary #x-count').textContent()==='1'+countSuffix, 'live X count in summary');
            await snapshot(page, 'playing-'+mode+'-'+language);
          }
          await page.locator('#current input').last().press('Tab');
          const heights = await page.locator('#history tbody tr').evaluateAll(elements=>elements.map(e=>e.getBoundingClientRect().height));
          check(Math.max(...heights)-Math.min(...heights) < 1, 'filled and empty rows keep equal heights');
        }
        const expectedTotal = mode==='3'?'142':'301';
        check(await page.locator('#total-value').textContent() === expectedTotal, 'summary total');
        check(await page.locator('#history tfoot th').last().textContent() === expectedTotal, 'footer total');
        check(await page.locator('#average-value').textContent() === (mode==='3'?'7.89':'8.36'), 'average');
        check(await page.locator('.summary #x-count').textContent()===(mode==='3'?'1':'3')+countSuffix, 'ordinary tens excluded from X count');
        check(await page.locator('#current input:enabled').count() === 0, 'completed entry locks');
        check(await page.locator('#pause').isEnabled(), 'completed clock can pause');
        if (mode==='ranking') {
          check(JSON.stringify(await page.locator('.set-total > span').allTextContents()) === '["138","163"]', 'ranking set totals');
          check(JSON.stringify(await page.locator('.set-x-count').allTextContents()) === '["X : 2","X : 1"]', 'ranking set X counts');
          check(await page.locator('.set-total').evaluateAll(cells=>cells.every(cell=>cell.rowSpan===3)), 'ranking merged sets');
        }
        const geometry=await page.evaluate(()=>({
          overflow:document.documentElement.scrollWidth>innerWidth,
          currentWidths:[...document.querySelector('#current thead tr').cells].map(c=>c.getBoundingClientRect().width),
          offscreen:[...document.querySelectorAll('.summary,.current-frame,.history-frame,.controls button')].filter(e=>{const b=e.getBoundingClientRect();return b.width && (b.right>innerWidth+1||b.left<0||b.bottom>innerHeight+1)}).length
        }));
        check(!geometry.overflow && geometry.offscreen===0,'desktop layout fits');
        check(geometry.currentWidths[0] < geometry.currentWidths[1], 'end column is smallest');
        check(Math.max(...geometry.currentWidths.slice(1))-Math.min(...geometry.currentWidths.slice(1))<1,'remaining current columns have equal widths');
        await snapshot(page, 'completed-'+mode+'-'+language);
        await page.click('#pause');
        await checkStaffBar(page, true);
        const elapsed=await page.locator('#elapsed').textContent();
        await page.waitForTimeout(1100);
        check(await page.locator('#elapsed').textContent()===elapsed,'paused clock freezes');
        await page.click('#pause');
        await page.click('#stop');
        check(await page.locator('#game').getAttribute('data-screen')==='start','STOP returns to menu');
        check(await page.locator('#video').isHidden() && await page.locator('#slides').isVisible(), 'STOP restores idle ad');
        await page.click('#restore');
        check(await page.locator('#total-value').textContent()===expectedTotal,'complete game restores');
        await page.click('#stop');
      }
      await page.reload();
      await page.waitForSelector('#menu-start');
      check(await page.locator('html').getAttribute('lang')===(language==='zh'?'zh-Hans':language),'language preference persists');
      await checkMenuModes(page);
      await context.close();
    }

    const {page, context} = await freshPage();
    await page.locator('#camera-toggle').press('Space');
    await page.click('[data-language="zh"]');
    await page.click('.menu-modes [data-mode="6"]');
    await checkCamera(page);
    check(await page.locator('#camera-toggle').getAttribute('aria-label')==='预览靶面摄像头', 'preview control follows customer language');
    await page.click('#menu-start');
    await page.locator('.camera').click();
    check(await page.locator('#slides').isHidden(), 'clicking the game camera cannot open ads');
    await submitEnd(page, regular[0]);
    await fillEnd(page, ['8','x','','','','']);
    // Language changes preserve the actual input nodes, including selection/focus.
    await page.locator('#current input').nth(1).focus();
    await page.evaluate(() => {window.testInput=document.querySelectorAll('#current input')[1];window.i18n.setLocale('ja')});
    check(await page.evaluate(()=>window.testInput===document.activeElement),'language switch preserves input focus');
    check(JSON.stringify(await shotValues(page))==='["8","x","","","",""]','draft survives language switch');
    await page.click('#pause');
    check(await page.locator('#current input:enabled').count()===0,'pause disables draft entry');
    check(await page.locator('#history input:enabled').count()===0,'pause disables record edits');
    await page.selectOption('#quick-language','en');
    await checkStaffBar(page, true);
    check(await page.locator('#confirm').textContent()==='CONFIRM', 'customer language switches while paused');
    await page.click('#pause');
    await page.click('#stop');
    await checkMenuModes(page);
    check(await page.locator('#slides').isVisible(), 'STOP returns to ads after a camera preview');
    await page.reload();
    await page.waitForSelector('#restore:enabled');
    await page.click('#restore');
    check(JSON.stringify(await shotValues(page))==='["8","x","","","",""]','STOP and reload restore draft');
    check(await page.locator('#total-value').textContent()==='62','restored history and draft sum');
    await page.locator('#current input').first().fill('-1');
    await page.click('#confirm');
    check(await page.locator('#current input[aria-invalid="true"]').count()===1,'invalid score is blocked');
    check(await page.locator('#current tbody th').textContent()==='2','invalid score does not advance');
    const first = page.locator('#current input').first();
    await first.fill('8');
    await first.fill('9007199254740993');
    check(await first.inputValue()==='8', 'oversized paste rejected without changing previous score');
    await checkWarning(page, 'current');
    await page.click('#confirm');
    check(await page.locator('#current tbody th').textContent()==='2', 'rejected score cannot advance');
    await page.locator('#current input').nth(1).fill('7');
    check(await page.locator('#current .sum').textContent()==='15', 'rejected score excluded from total');
    await first.fill('8');
    const saved = page.locator('#history input').first();
    await saved.fill('11');
    await saved.press('Enter');
    check(await saved.inputValue()==='5' && await page.locator('#history tbody .sum').first().textContent()==='44', 'history rejects values above 10');
    await checkWarning(page, 'history');
    await saved.press('Escape');
    check(await page.locator('#history-warning').isHidden(), 'Escape clears history warning');
    await page.locator('#history input').first().fill('9');
    await page.locator('#history input').first().press('Enter');
    check(await page.locator('#history tbody .sum').first().textContent()==='48','history edit updates end total');
    check(await page.locator('#total-value').textContent()==='63','history edit updates live total');
    await page.locator('#history input').first().fill('X');
    await page.locator('#history input').first().press('Escape');
    check(await page.locator('#history input').first().inputValue()==='9','Escape cancels history edit');
    await page.click('#stop');
    // Existing decimal records remain compatible and use exact decimal sums.
    await page.evaluate(key => localStorage.setItem(key, JSON.stringify({shots:3,ranking:false,scores:[['.1','0.2','X']],draft:['','',''],startedAt:Date.now(),playedMs:12000})), storageKey);
    await page.reload();
    await page.waitForSelector('#restore:enabled');
    await page.click('#restore');
    check(await page.locator('#total-value').textContent()==='10.3','legacy decimal record restores exactly');
    check(await page.locator('#average-value').textContent()==='3.43','legacy decimal average');
    await page.click('#stop');

    // Reject a bad last shot before Tab can confirm it, including after a language change.
    await page.click('.menu-modes [data-mode="ranking"]');
    await page.click('#start');
    await fillEnd(page, ['１０','Ｘ','x','0','']);
    const last = page.locator('#current input').last();
    await last.pressSequentially('11');
    check(await last.inputValue()==='1' && await last.getAttribute('aria-invalid')==='true', 'second digit above 10 is refused');
    await page.selectOption('#quick-language','ja');
    await checkStaffBar(page);
    check(await page.locator('#current-warning').textContent()==='0～10の整数またはXを入力してください。', 'live warning changes language');
    await last.press('Tab');
    check(await page.locator('#history input').count()===0, 'Tab cannot confirm a rejected last shot');
    await last.fill('１０');
    check(await page.locator('#current-warning').isHidden(), 'valid correction clears warning');
    await last.press('Tab');
    check(await page.locator('#total-value').textContent()==='40' && await page.locator('#average-value').textContent()==='6.67', 'full-width scores, zero and blank count correctly');
    check(await page.locator('#x-count').textContent()==='2回' && await page.locator('.set-x-count').first().textContent()==='X : 2', 'X and x count in both summaries');
    await saved.fill('X');
    await saved.press('Enter');
    check(await page.locator('#total-value').textContent()==='40' && await page.locator('#x-count').textContent()==='3回', 'changing 10 to X only increments X count');
    check(await page.locator('.set-x-count').first().textContent()==='X : 3', 'ranking set X count follows the edit');
    await context.close();

    // Portrait layout and localized headings retain all columns and controls.
    for (const language of ['ko','en','zh','ja']) {
      const {page,context}=await freshPage({width:390,height:844});
      await page.click('[data-language="'+language+'"]');
      await checkMenuModes(page);
      await snapshot(page,'mobile-start-'+language);
      await checkPreview(page);
      await page.click('.menu-modes [data-mode="ranking"]');
      await page.click('#menu-start');
      await checkCamera(page);
      await submitEnd(page,regular[0]);
      check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile has no horizontal overflow');
      check(await page.locator('#history thead th').count()===9,'mobile ranking keeps all columns');
      check(await page.locator('#history tfoot th').first().evaluate(element=>element.scrollHeight<=element.clientHeight), 'mobile total label fits');
      await snapshot(page,'mobile-ranking-'+language);
      await page.locator('#current input').first().fill('11');
      await checkWarning(page, 'current');
      await context.close();
    }
    check(errors.length===0,'no page errors: '+errors.join('; '));
    check(failedAssets.length===0,'no missing assets: '+failedAssets.join('; '));
    console.log('PASS: '+checks+' scoreboard browser checks (4 languages × 3 modes, mobile, restore, editing, validation, precision and clocks).');
  } finally {await browser.close();server.close();}
})().catch(error=>{console.error(error);server.close();process.exitCode=1});
