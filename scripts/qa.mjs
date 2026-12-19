// Headless click-through: node scripts/qa.mjs [shotDir]
// Needs env QA_PLAYWRIGHT (path to playwright-core/index.js) and QA_CHROME (chrome.exe). Uses the real Open-Meteo API.
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { serve } from './serve.mjs';

const { chromium } = (await import(pathToFileURL(process.env.QA_PLAYWRIGHT).href)).default;
const shots = process.argv[2] || path.join(process.env.TEMP, 'hearth-qa');
fs.mkdirSync(shots, { recursive: true });
// QA_URL (e.g. the live GitHub Pages site) skips the local server
const server = process.env.QA_URL ? null : await serve(8837);
const url = process.env.QA_URL || 'http://127.0.0.1:8837/';
const browser = await chromium.launch({ executablePath: process.env.QA_CHROME, headless: true });
const fails = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };

async function open(w, h, scheme = 'light') {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', (d) => d.accept());
  await page.goto(url, { waitUntil: 'networkidle' });
  return { page, errors, ctx };
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const [w, h, scheme] of [[1280, 800, 'light'], [375, 812, 'light'], [1280, 800, 'dark']]) {
  const tag = `${w}-${scheme}`;
  const { page, errors } = await open(w, h, scheme);
  check(/safer/.test(await page.textContent('h1')), `${tag} fresh headline`);
  check(await page.isVisible('#load-example'), `${tag} example button visible`);
  check(await page.locator('#sign-grid input').count() === 14, `${tag} 14 CDC signs`);
  await page.screenshot({ path: `${shots}/fresh-${tag}.png` });

  await page.click('#load-example');
  await page.waitForSelector('.day .wx .t', { timeout: 20000 }).catch(() => {});
  check(await page.locator('.day').count() === 7, `${tag} seven days`);
  check(await page.locator('.day .wx .t').count() === 7, `${tag} forecast loaded for 7 days`);
  check(/Day 8/.test(await page.textContent('h1')), `${tag} example headline: ${await page.textContent('h1')}`);
  check(await page.isVisible('#best'), `${tag} best day shown: ${(await page.textContent('#best .b-head')).trim()}`);
  check(await page.isVisible('#example-banner'), `${tag} example banner`);
  check((await overflow(page)) <= 0, `${tag} no horizontal overflow after example (${await overflow(page)})`);
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: `${shots}/example-top-${tag}.png` });
  await page.locator('#week').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shots}/week-${tag}.png` });

  // wrong unit: 38.5 typed while in °F
  await page.fill('#temp', '38.5');
  await page.click('#checkin button[type=submit]');
  check(/looks off/.test(await page.textContent('#temp-err')), `${tag} °C reading in °F mode is rejected`);
  // a fever
  await page.fill('#temp', '100.6');
  await page.click('#checkin button[type=submit]');
  check(await page.getAttribute('#result', 'data-level') === 'emergency', `${tag} 100.6 °F -> emergency`);
  check((await page.textContent('h1')).startsWith('Call your cancer care team now'), `${tag} headline switches to call now`);
  check(await page.locator('#call-row a[href^="tel:"]').count() === 2, `${tag} two tap-to-call buttons`);
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: `${shots}/fever-${tag}.png` });
  await page.locator('#checkin').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shots}/fever-form-${tag}.png` });

  if (w === 1280 && scheme === 'light') {
    // exactly at the line in °C
    await page.click('[data-unit=C]');
    check((await page.textContent('#temp-unit')) === '°C', 'unit switch to °C');
    await page.fill('#temp', '37.9');
    await page.click('#checkin button[type=submit]');
    check(await page.getAttribute('#result', 'data-level') === 'watch', '37.9 °C -> no call');
    await page.fill('#temp', '');
    await page.check('#sign-grid input[value=cough]');
    await page.click('#checkin button[type=submit]');
    check(await page.getAttribute('#result', 'data-level') === 'call', 'new cough without fever -> call');
    check(await page.locator('#log-list li').count() >= 9, 'history lists the check-ins');
    check(await page.locator('#chart circle').count() >= 8, 'chart has points');
    await page.locator('#history').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${shots}/history.png` });
    await page.locator('#card').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${shots}/card.png` });
    await page.locator('#sources').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${shots}/sources.png` });
    // town search
    await page.click('#clear-example');
    await page.fill('#place-q', 'Oslo');
    await page.click('#place-go');
    await page.waitForSelector('#place-results .chip', { timeout: 15000 }).catch(() => {});
    check(await page.locator('#place-results .chip').count() > 0, 'town search returns choices');
    await page.click('#place-results .chip >> nth=0');
    await page.waitForSelector('.day .wx .t', { timeout: 20000 }).catch(() => {});
    check(await page.locator('.day .wx .t').count() === 7, 'forecast without a cycle still shows');
    check(await page.isHidden('#best'), 'no best-day callout without a cycle');
    // print view
    await page.click('#load-example');
    await page.waitForSelector('.day .wx .t', { timeout: 20000 }).catch(() => {});
    await page.emulateMedia({ media: 'print' });
    await page.screenshot({ path: `${shots}/print.png`, fullPage: true });
    check(await page.isHidden('#checkin'), 'print hides everything but the card');
    await page.emulateMedia({ media: 'screen' });
  }
  // WCAG AA contrast of every visible text node against its effective background
  const low = await page.evaluate(() => {
    const parse = (c) => { const m = c.match(/[\d.]+/g); if (!m) return null; const v = m.map(Number); return c.startsWith('color(srgb') ? [v[0] * 255, v[1] * 255, v[2] * 255, v[3] ?? 1] : v; };
    const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const blend = (fg, bg) => { const a = fg[3] ?? 1; return [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a)); };
    const bgOf = (el) => {
      const stack = [];
      for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && (c[3] ?? 1) > 0) stack.push(c); if (c && (c[3] ?? 1) === 1) break; }
      let bg = [255, 255, 255];
      for (const c of stack.reverse()) bg = blend(c, bg);
      return bg;
    };
    const out = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = walker.nextNode());) {
      const el = n.parentElement;
      if (!n.textContent.trim() || !el.checkVisibility() || el.closest('svg')) continue;
      const cs = getComputedStyle(el);
      const fg = blend(parse(cs.color), bgOf(el));
      const L1 = lum(fg), L2 = lum(bgOf(el));
      const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      const large = parseFloat(cs.fontSize) >= 24 || (parseFloat(cs.fontSize) >= 18.66 && +cs.fontWeight >= 700);
      if (ratio < (large ? 3 : 4.5)) out.push(`${n.textContent.trim().slice(0, 30)} ${ratio.toFixed(2)}`);
    }
    return [...new Set(out)];
  });
  check(low.length === 0, `${tag} text contrast AA ${low.join(' | ')}`);
  check(errors.length === 0, `${tag} no console errors ${errors.join(' | ')}`);
}

await browser.close();
server?.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall checks passed');
process.exit(fails.length ? 1 : 0);
