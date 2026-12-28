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
let browser;
let checks = 0;
const errors = [];
const failedAssets = [];
function check(condition, message) { assert.ok(condition, message); checks++; }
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
  await page.addStyleTag({content:'#video {visibility:hidden !important} #camera-status {visibility:hidden}'});
  await page.waitForTimeout(120);
  await page.screenshot({path:path.join(process.env.SCORE_SCREENSHOTS, name+'.png'), fullPage:true});
}
async function freshPage(viewport={width:1287,height:724}) {
  const context = await browser.newContext({viewport});
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.url().startsWith(base) && response.status() >= 400) failedAssets.push(response.url());
  });
  await page.route('**/slides.json?*', route => route.fulfill({json:[]}));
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
    // The complete four-language, three-mode matrix, including both ranking sets.
    for (const language of ['ko','en','zh','ja']) {
      const {page, context} = await freshPage();
      await page.click('[data-language="'+language+'"]');
      await snapshot(page, 'start-'+language);
      for (const mode of ['3','6','ranking']) {
        await page.click('.menu-modes [data-mode="'+mode+'"]');
        await page.click('#menu-start');
        const rows = mode === '3' ? mini : regular;
        check(await page.locator('#current input').count() === rows[0].length, language+' '+mode+' shot count');
        check(await page.locator('#mode input:checked + span').evaluate(element=>getComputedStyle(element).backgroundImage.includes('mode-active.svg')), 'selected mode uses active color');
        for (let end=0; end<6; end++) {
          await fillEnd(page, rows[end]);
          const expected = rows[end].reduce((sum, score) => sum+(score==='X'?10:Number(score)),0);
          check(await page.locator('#current .sum').textContent() === String(expected), 'live end total');
          if (end===0) {
            check(await page.locator('#current .is-x').count() === (mode==='3'||mode==='6'||mode==='ranking'?1:0), 'X is highlighted in current input');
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
        const elapsed=await page.locator('#elapsed').textContent();
        await page.waitForTimeout(1100);
        check(await page.locator('#elapsed').textContent()===elapsed,'paused clock freezes');
        await page.click('#pause');
        await page.click('#stop');
        check(await page.locator('#game').getAttribute('data-screen')==='start','STOP returns to menu');
        await page.click('#restore');
        check(await page.locator('#total-value').textContent()===expectedTotal,'complete game restores');
        await page.click('#stop');
      }
      await page.reload();
      await page.waitForSelector('#menu-start');
      check(await page.locator('html').getAttribute('lang')===(language==='zh'?'zh-Hans':language),'language preference persists');
      await context.close();
    }

    const {page, context} = await freshPage();
    await page.click('#menu-start');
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
    check(await page.locator('#pause').textContent()==='RESUME','paused label is translated');
    await page.click('#pause');
    await page.click('#stop');
    await page.reload();
    await page.waitForSelector('#restore:enabled');
    await page.click('#restore');
    check(JSON.stringify(await shotValues(page))==='["8","x","","","",""]','STOP and reload restore draft');
    check(await page.locator('#total-value').textContent()==='62','restored history and draft sum');
    await page.locator('#current input').first().fill('-1');
    await page.click('#confirm');
    check(await page.locator('#current input[aria-invalid="true"]').count()===1,'invalid score is blocked');
    check(await page.locator('#current tbody th').textContent()==='2','invalid score does not advance');
    await page.locator('#current input').first().fill('9007199254740993');
    await page.locator('#current input').nth(1).fill('7');
    check(await page.locator('#current .sum').textContent()==='9007199254741000','large integer precision');
    await page.locator('#current input').first().fill('8');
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
    await context.close();

    // Portrait layout and localized headings retain all columns and controls.
    for (const language of ['ko','en','zh','ja']) {
      const {page,context}=await freshPage({width:390,height:844});
      await page.click('[data-language="'+language+'"]');
      await snapshot(page,'mobile-start-'+language);
      await page.click('.menu-modes [data-mode="ranking"]');
      await page.click('#menu-start');
      await submitEnd(page,regular[0]);
      check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile has no horizontal overflow');
      check(await page.locator('#history thead th').count()===9,'mobile ranking keeps all columns');
      check(await page.locator('#history tfoot th').first().evaluate(element=>element.scrollHeight<=element.clientHeight), 'mobile total label fits');
      await snapshot(page,'mobile-ranking-'+language);
      await context.close();
    }
    check(errors.length===0,'no page errors: '+errors.join('; '));
    check(failedAssets.length===0,'no missing assets: '+failedAssets.join('; '));
    console.log('PASS: '+checks+' scoreboard browser checks (4 languages × 3 modes, mobile, restore, editing, validation, precision and clocks).');
  } finally {await browser.close();server.close();}
})().catch(error=>{console.error(error);server.close();process.exitCode=1});
