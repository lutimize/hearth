import {
  SYMPTOMS, DEFAULT_CYCLE, FEVER_F, FEVER_C, assess, parseTemp, fToC, cToF, round1, localToday, addDays,
  daysSinceDose, cycleFlags, planWeek, parseDaily, forecastUrl, geocodeUrl, toCsv,
} from './src/logic.js';
import { SOURCES } from './src/sources.js';

const KEY = 'hearth.v1';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (name, cls = 'ic') => `<svg class="${cls}" aria-hidden="true"><use href="assets/icons.svg#i-${name}"/></svg>`;

const blank = () => ({
  unit: 'F', example: false,
  cycle: { ...DEFAULT_CYCLE },
  place: null, // { name, lat, lon }
  card: { who: '', telDay: '', telNight: '' },
  checkins: [], // { at, value, unit, symptoms, note }
});

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && typeof s === 'object') return { ...blank(), ...s, cycle: { ...DEFAULT_CYCLE, ...s.cycle }, card: { ...blank().card, ...s.card } };
  } catch { /* corrupted storage: start fresh */ }
  return blank();
}
let state = load();
let weather = {}; // day -> parsed forecast, not stored
let wxStatus = 'idle'; // idle | loading | ok | error
const save = () => localStorage.setItem(KEY, JSON.stringify(state));

// ---------- formatting ----------
const fmtTemp = (c) => (c == null ? '' : state.unit === 'F' ? `${Math.round(cToF(c))}°` : `${Math.round(c)}°`);
const reading = (ci) => (ci.value == null ? 'no reading' : `${ci.value} °${ci.unit}`);
const feverLine = () => (state.unit === 'F' ? `${FEVER_F} °F (${FEVER_C.toFixed(1)} °C)` : `${FEVER_C.toFixed(1)} °C (${FEVER_F} °F)`);
const dayName = (day, opts = { weekday: 'short' }) => new Date(`${day}T12:00:00`).toLocaleDateString('en-US', opts);
const timeOf = (iso) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const dateTime = (iso) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const telHref = (t) => `tel:${String(t).replace(/[^\d+]/g, '')}`;

function callButtons() {
  const { telDay, telNight } = state.card;
  const b = [];
  if (telDay) b.push(`<a class="btn urgent" href="${telHref(telDay)}">${icon('phone-call-fill')}Office: ${esc(telDay)}</a>`);
  if (telNight) b.push(`<a class="btn urgent" href="${telHref(telNight)}">${icon('phone-call-fill')}Nights: ${esc(telNight)}</a>`);
  if (!b.length) b.push(`<a class="btn ghost" href="#card">${icon('phone')}Add your care team's numbers</a>`);
  return b.join('');
}

// ---------- today ----------
function renderToday() {
  const today = localToday();
  $('#dateline').textContent = dayName(today, { weekday: 'long', month: 'long', day: 'numeric' });
  const todays = state.checkins.filter((c) => localToday(new Date(c.at)) === today);
  const last = todays[todays.length - 1];
  const a = last ? assess(last) : null;
  const cf = cycleFlags(today, state.cycle);
  const head = $('#status-head'), sub = $('#status-sub'), calls = $('#call-row');
  const top = $('#top');
  top.dataset.level = a?.level || 'none';
  calls.hidden = true;
  $('#start-row').hidden = !!state.cycle.lastDose || state.checkins.length > 0;

  if (a?.level === 'emergency') {
    head.textContent = 'Call your cancer care team now.';
    sub.textContent = `Your ${timeOf(last.at)} check-in reads ${reading(last)}. CDC: a fever during chemotherapy is a medical emergency. Don't wait until morning.`;
    calls.innerHTML = callButtons(); calls.hidden = false;
  } else if (a?.level === 'call') {
    head.textContent = 'Call your care team right away.';
    sub.textContent = `At ${timeOf(last.at)} you noted: ${a.signs.map((id) => SYMPTOMS.find((s) => s.id === id).label.toLowerCase()).join('; ')}. CDC lists these as possible signs of infection during chemotherapy.`;
    calls.innerHTML = callButtons(); calls.hidden = false;
  } else if (cf.d != null && cf.low) {
    head.textContent = `Day ${cf.d} after treatment: white cells are often lowest now.`;
    sub.textContent = 'Skip crowds and anyone who is sick, wash your hands often, and check in whenever you feel warm, chilled or unwell.';
  } else if (cf.d != null && cf.cold) {
    head.textContent = cf.dose ? 'Treatment day. Cold-sensitive days start now.' : `Day ${cf.d} after treatment: still a cold-sensitive day.`;
    sub.textContent = 'No cold drinks, cold air or cold objects if you can avoid them. Wear gloves, and go out only if you must.';
  } else if (cf.d != null) {
    head.textContent = cf.dose ? 'Treatment day.' : `Day ${cf.d} after treatment.`;
    sub.textContent = last ? `Last check-in at ${timeOf(last.at)}: ${reading(last)}, no signs that need a call. Check in again whenever you feel unwell.` : 'No check-in yet today. Check in whenever you feel warm, chilled or unwell.';
  } else {
    head.textContent = 'Winter chemo days, a little safer.';
    sub.textContent = 'Log your temperature and infection signs. Hearth tells you when CDC guidance says to call your care team, and plans the week around your treatment and the weather.';
  }

  const notes = [];
  if (cf.d != null) {
    if (cf.low) notes.push(['users-three', 'low', `Low white-cell window, days ${state.cycle.lowStart} to ${state.cycle.lowEnd}`]);
    if (cf.cold) notes.push(['snowflake', 'cold', `Cold-sensitive, through day ${state.cycle.coldDays}`]);
    const next = state.cycle.length ? addDays(today, state.cycle.length - cf.d) : null;
    if (next && !cf.dose) notes.push(['syringe', '', `Next treatment ${dayName(next, { month: 'short', day: 'numeric' })}`]);
  }
  const w = weather[today];
  if (w) notes.push([w.snow > 0 ? 'cloud-snow' : 'thermometer-simple', '', `Today ${fmtTemp(w.tMin)} to ${fmtTemp(w.tMax)}, feels like ${fmtTemp(w.feelsMin)}`]);
  if (a?.level === 'watch' && last) notes.push(['check-circle', '', `Checked in at ${timeOf(last.at)}: ${reading(last)}`]);
  $('#today-notes').innerHTML = notes.map(([ic, k, t]) => `<li class="${k}">${icon(ic)}${esc(t)}</li>`).join('');
}

// ---------- check-in ----------
function renderSigns() {
  $('#sign-grid').innerHTML = SYMPTOMS.map((s) => `<label class="sign"><input type="checkbox" name="sign" value="${s.id}"><span>${esc(s.label)}</span></label>`).join('');
}

function renderUnit() {
  document.querySelectorAll('[data-unit]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.unit === state.unit)));
  $('#temp-unit').textContent = `°${state.unit}`;
  $('#temp-unit-label').textContent = `(°${state.unit})`;
  $('#temp').placeholder = state.unit === 'F' ? 'e.g. 98.6' : 'e.g. 37.0';
}

function showResult(a, ci) {
  const r = $('#result');
  r.hidden = false;
  r.dataset.level = a.level;
  if (a.level === 'emergency') {
    r.innerHTML = `<p class="r-head">${icon('warning-octagon-fill')}Fever: call your care team now</p>
      <p>${esc(reading(ci))} is at or above ${feverLine()}. CDC calls a fever during chemotherapy a medical emergency, even in the middle of the night.</p>
      <div class="call-row">${callButtons()}</div>`;
  } else if (a.level === 'call') {
    r.innerHTML = `<p class="r-head">${icon('warning')}Call your care team right away</p>
      <p>CDC lists ${a.signs.length === 1 ? 'this' : 'these'} as possible signs of infection: ${esc(a.signs.map((id) => SYMPTOMS.find((s) => s.id === id).label.toLowerCase()).join('; '))}.</p>
      <div class="call-row">${callButtons()}</div>`;
  } else {
    r.innerHTML = `<p class="r-head">${icon('check-circle')}Saved. Nothing here needs a call.</p>
      <p>Below ${feverLine()} and no CDC infection signs ticked. Check in again whenever you feel warm, chilled or unwell.</p>`;
  }
}

function onCheckin(e) {
  e.preventDefault();
  const t = parseTemp($('#temp').value.trim(), state.unit);
  const err = $('#temp-err');
  err.textContent = t.ok ? '' : t.error;
  $('#temp').setAttribute('aria-invalid', String(!t.ok));
  if (!t.ok) { $('#temp').focus(); return; }
  const symptoms = [...document.querySelectorAll('input[name=sign]:checked')].map((i) => i.value);
  if (t.value == null && !symptoms.length) {
    err.textContent = 'Type a temperature or tick a sign to save a check-in.';
    $('#temp').focus();
    return;
  }
  const ci = { at: new Date().toISOString(), value: t.value, unit: state.unit, symptoms, note: $('#note').value.trim().slice(0, 200) };
  state.checkins.push(ci);
  save();
  showResult(assess(ci), ci);
  e.target.reset();
  renderAll();
}

// ---------- week ----------
function renderSetup() {
  const c = state.cycle;
  $('#last-dose').value = c.lastDose || '';
  $('#cycle-len').value = String(c.length);
  $('#low-start').value = c.lowStart;
  $('#low-end').value = c.lowEnd;
  $('#cold-sens').checked = !!c.coldSensitive;
  $('#place-now').textContent = state.place ? `Forecast for ${state.place.name}.` : 'Optional. Without a town, the week shows treatment days only.';
}

function readSetup() {
  const c = state.cycle;
  c.lastDose = $('#last-dose').value || null;
  c.length = Number($('#cycle-len').value);
  let s = Math.round(Number($('#low-start').value)), en = Math.round(Number($('#low-end').value));
  if (!Number.isFinite(s) || s < 1) s = DEFAULT_CYCLE.lowStart;
  if (!Number.isFinite(en) || en < s) en = Math.max(s, DEFAULT_CYCLE.lowEnd);
  c.lowStart = s; c.lowEnd = en;
  c.coldSensitive = $('#cold-sens').checked;
  save();
  renderAll();
}

const NOTE_ICON = { dose: 'syringe', low: 'users-three', cold: 'snowflake', icy: 'warning', snow: 'cloud-snow', freezing: 'thermometer-simple', bitter: 'thermometer-simple' };
function wxIcon(w) {
  if (!w) return 'cloud';
  if (w.snow > 0 || [71, 73, 75, 77, 85, 86].includes(w.code)) return 'cloud-snow';
  if (w.precip > 0) return 'cloud-rain';
  return w.code != null && w.code <= 1 ? 'sun' : 'cloud';
}

function renderWeek() {
  const today = localToday();
  const days = [...Array(7).keys()].map((i) => addDays(today, i));
  const { plan, best } = planWeek(days, state.cycle, weather);
  const haveCycle = !!state.cycle.lastDose;
  const haveWx = Object.keys(weather).length > 0;
  const el = $('#days');
  if (!haveCycle && !haveWx && wxStatus !== 'loading') {
    el.innerHTML = `<div class="empty">${icon('calendar-dots')}<p>Add your last treatment date above. Your low white-cell days${state.cycle.coldSensitive ? ', cold-sensitive days' : ''} and the forecast will line up here.</p></div>`;
    $('#best').hidden = true; $('#legend').hidden = true;
    return;
  }
  el.innerHTML = plan.map((p) => {
    const w = p.weather;
    const wx = w
      ? `<div class="wx">${icon(wxIcon(w))}<span class="t">${fmtTemp(w.tMax)}<small> / ${fmtTemp(w.tMin)}</small></span><span class="feels">feels ${fmtTemp(w.feelsMin)}</span></div>`
      : wxStatus === 'loading' ? '<div class="wx skel" aria-hidden="true"></div>' : '';
    const notes = p.notes.length
      ? `<ul>${p.notes.map((n) => `<li class="${n.k}">${icon(NOTE_ICON[n.k])}${esc(n.text)}</li>`).join('')}</ul>`
      : '<p class="clear">No flags</p>';
    const isBest = best && p.day === best.day && haveCycle;
    return `<article class="day${p.day === today ? ' is-today' : ''}${isBest ? ' is-best' : ''}${p.low ? ' low' : ''}${p.cold ? ' cold' : ''}">
      <header><span class="dn">${p.day === today ? 'Today' : dayName(p.day)}</span><span class="dd">${dayName(p.day, { month: 'short', day: 'numeric' })}</span>${p.d != null ? `<span class="dc">Day ${p.d}</span>` : ''}</header>
      ${wx}${notes}</article>`;
  }).join('');

  $('#legend').hidden = false;
  const b = $('#best');
  if (haveCycle && best) {
    const flags = best.notes.filter((n) => n.k !== 'dose');
    b.hidden = false;
    b.innerHTML = `${icon('person-simple-walk')}<div><p class="b-head">Fewest flags this week: <b>${best.day === today ? 'today' : dayName(best.day, { weekday: 'long' })}</b></p>
      <p>${flags.length ? `Still: ${esc(flags.map((n) => n.text.toLowerCase()).join(', '))}.` : 'No treatment or weather flags that day.'} Good for errands or a short walk${haveWx ? '' : '. Add a town to weigh the weather too'}.</p></div>`;
  } else b.hidden = true;
  $('#wx-credit').hidden = !haveWx;
}

async function fetchJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function loadWeather() {
  if (!state.place) { weather = {}; return; }
  wxStatus = 'loading'; renderWeek();
  try {
    const j = await fetchJson(forecastUrl(state.place.lat, state.place.lon));
    weather = parseDaily(j.daily);
    wxStatus = 'ok';
  } catch {
    weather = {}; wxStatus = 'error';
    $('#place-now').textContent = `Could not load the forecast for ${state.place.name}. Treatment days still show. Try again later.`;
  }
  renderToday(); renderWeek();
}

async function searchPlace() {
  const q = $('#place-q').value.trim();
  const box = $('#place-results');
  if (q.length < 2) { box.innerHTML = '<p class="help">Type at least two letters.</p>'; return; }
  box.innerHTML = '<p class="help">Searching...</p>';
  try {
    const j = await fetchJson(geocodeUrl(q));
    const res = j.results || [];
    if (!res.length) { box.innerHTML = `<p class="help">No town called "${esc(q)}". Try adding the country.</p>`; return; }
    box.innerHTML = res.map((r, i) => `<button type="button" class="chip" data-i="${i}">${icon('map-pin')}${esc([r.name, r.admin1, r.country].filter(Boolean).join(', '))}</button>`).join('');
    box.querySelectorAll('button').forEach((btn) => btn.addEventListener('click', () => {
      const r = res[+btn.dataset.i];
      state.place = { name: [r.name, r.admin1 || r.country].filter(Boolean).join(', '), lat: r.latitude, lon: r.longitude };
      save(); box.innerHTML = ''; $('#place-q').value = '';
      renderSetup(); loadWeather();
    }));
  } catch {
    box.innerHTML = '<p class="help">The town search is not reachable right now. Try again later.</p>';
  }
}

// ---------- history ----------
function renderHistory() {
  const list = [...state.checkins].reverse().slice(0, 12);
  $('#log-list').innerHTML = list.length
    ? list.map((c) => {
      const a = assess(c);
      const signs = c.symptoms.map((id) => SYMPTOMS.find((s) => s.id === id)?.label).filter(Boolean);
      const lab = { emergency: 'Fever: call now', call: 'Call', watch: 'No call needed' }[a.level];
      return `<li data-level="${a.level}"><span class="when">${esc(dateTime(c.at))}</span><span class="val">${esc(reading(c))}</span><span class="lv">${lab}</span>${signs.length || c.note ? `<span class="more">${esc([signs.join('; '), c.note].filter(Boolean).join('. '))}</span>` : ''}</li>`;
    }).join('')
    : `<li class="empty-row">No check-ins yet. Your first one will appear here.</li>`;
  renderChart();
}

function renderChart() {
  const pts = state.checkins.filter((c) => c.value != null).slice(-20);
  const fig = $('#chart');
  if (pts.length < 2) {
    fig.innerHTML = `<div class="empty">${icon('thermometer-simple')}<p>Two or more temperature check-ins draw a chart here, with the CDC fever line.</p></div>`;
    return;
  }
  const toUnit = (c) => (state.unit === 'F' ? (c.unit === 'F' ? c.value : cToF(c.value)) : (c.unit === 'C' ? c.value : fToC(c.value)));
  const line = state.unit === 'F' ? FEVER_F : FEVER_C;
  const vals = pts.map(toUnit);
  const lo = Math.min(...vals, line) - (state.unit === 'F' ? 1 : 0.5);
  const hi = Math.max(...vals, line) + (state.unit === 'F' ? 1 : 0.5);
  const W = 640, H = 260, L = 48, R = 16, T = 16, B = 36;
  const x = (i) => L + (i * (W - L - R)) / (pts.length - 1);
  const y = (v) => T + ((hi - v) * (H - T - B)) / (hi - lo);
  const step = state.unit === 'F' ? 1 : 0.5;
  const ticks = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(round1(v));
  const path = vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  fig.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Temperature check-ins with the fever line at ${line} °${state.unit}">
    ${ticks.map((v) => `<g class="tick"><line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 8}" y="${y(v) + 4}">${v}</text></g>`).join('')}
    <line class="fever" x1="${L}" x2="${W - R}" y1="${y(line)}" y2="${y(line)}"/>
    <text class="fever-t" x="${L + 8}" y="${y(line) - 7}">Fever line ${state.unit === 'F' ? line : line.toFixed(1)} °${state.unit} (CDC)</text>
    <path class="trace" d="${path}"/>
    ${pts.map((c, i) => `<circle class="pt ${assess(c).level}" cx="${x(i)}" cy="${y(vals[i])}" r="5"><title>${esc(dateTime(c.at))}: ${esc(reading(c))}</title></circle>`).join('')}
    <text class="axis" x="${L}" y="${H - 10}">${esc(dateTime(pts[0].at))}</text>
    <text class="axis end" x="${W - R}" y="${H - 10}">${esc(dateTime(pts[pts.length - 1].at))}</text>
  </svg><figcaption>Last ${pts.length} temperature check-ins, in °${state.unit}.</figcaption>`;
}

function exportCsv() {
  if (!state.checkins.length) return;
  const blob = new Blob([toCsv(state.checkins)], { type: 'text/csv' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `hearth-checkins-${localToday()}.csv` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- fridge card ----------
function renderCard() {
  const c = state.card, cy = state.cycle, today = localToday();
  $('#who').value = c.who; $('#tel-day').value = c.telDay; $('#tel-night').value = c.telNight;
  let cycleLine = '';
  const d = daysSinceDose(today, cy);
  if (d != null) {
    const dose = addDays(today, -d);
    cycleLine = `<p class="f-cycle">${icon('calendar-dots')}Last treatment ${dayName(dose, { month: 'short', day: 'numeric' })}. Low white-cell days about ${dayName(addDays(dose, cy.lowStart), { month: 'short', day: 'numeric' })} to ${dayName(addDays(dose, cy.lowEnd), { month: 'short', day: 'numeric' })}.${cy.coldSensitive ? ` Cold-sensitive through ${dayName(addDays(dose, cy.coldDays), { month: 'short', day: 'numeric' })}.` : ''}</p>`;
  }
  $('#fridge').innerHTML = `
    <p class="f-kicker">${icon('fire-fill')}${c.who ? `${esc(c.who)} is getting chemotherapy` : 'Someone here is getting chemotherapy'}</p>
    <p class="f-big">${FEVER_F} °F <span>(${FEVER_C.toFixed(1)} °C)</span> or higher?</p>
    <p class="f-act">Call the care team now. Do not wait until morning.</p>
    <dl class="f-tels">
      <div><dt>Office hours</dt><dd>${esc(c.telDay) || '<span class="blank">add number</span>'}</dd></div>
      <div><dt>Nights and weekends</dt><dd>${esc(c.telNight) || '<span class="blank">add number</span>'}</dd></div>
    </dl>
    <p class="f-also">Also call right away for:</p>
    <ul class="f-signs">${SYMPTOMS.map((s) => `<li>${esc(s.label.replace(/, including.*$/, ''))}</li>`).join('')}</ul>
    ${cycleLine}
    <p class="f-src">Source: CDC, Preventing Infections in Cancer Patients. Made with Hearth. Not medical advice; follow your care team.</p>`;
}

function readCard() {
  state.card = { who: $('#who').value.trim(), telDay: $('#tel-day').value.trim(), telNight: $('#tel-night').value.trim() };
  save(); renderCard(); renderToday();
}

// ---------- sources ----------
function renderSources() {
  $('#source-list').innerHTML = SOURCES.map((s) => `<li>
    <p class="s-org">${esc(s.org)}</p>
    <a href="${s.url}" rel="noopener">${esc(s.title)}</a>
    ${s.quote ? `<blockquote>${esc(s.quote)}</blockquote>` : ''}
    <p class="s-used">${esc(s.used)}</p></li>`).join('');
}

// ---------- example ----------
function loadExample() {
  const today = localToday();
  const ex = blank();
  ex.example = true;
  ex.unit = state.unit;
  ex.cycle = { ...DEFAULT_CYCLE, lastDose: addDays(today, -8), length: 21, coldSensitive: true };
  ex.place = { name: 'Minneapolis, Minnesota', lat: 44.98, lon: -93.264 };
  ex.card = { who: 'Ruth', telDay: '(612) 555-0142', telNight: '(612) 555-0199' };
  const at = (daysAgo, h, m) => { const d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(h, m, 0, 0); return d.toISOString(); };
  ex.checkins = [
    { at: at(6, 8, 10), value: 98.2, unit: 'F', symptoms: [], note: '' },
    { at: at(5, 19, 40), value: 98.6, unit: 'F', symptoms: [], note: 'tingling fingers when I opened the fridge' },
    { at: at(4, 8, 5), value: 98.4, unit: 'F', symptoms: [], note: '' },
    { at: at(3, 20, 15), value: 99.1, unit: 'F', symptoms: [], note: 'tired' },
    { at: at(2, 7, 55), value: 98.7, unit: 'F', symptoms: [], note: '' },
    { at: at(1, 21, 0), value: 99.0, unit: 'F', symptoms: ['throat'], note: 'scratchy throat, called the nurse line' },
  ];
  state = ex; save(); weather = {}; renderAll(); loadWeather();
  $('#top').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---------- wiring ----------
function renderAll() {
  renderUnit(); renderToday(); renderSetup(); renderWeek(); renderHistory(); renderCard();
  $('#example-banner').hidden = !state.example;
}

renderSigns(); renderSources(); renderAll(); loadWeather();

$('#checkin').addEventListener('submit', onCheckin);
$('#temp').addEventListener('input', () => { $('#temp-err').textContent = ''; $('#temp').removeAttribute('aria-invalid'); });
document.querySelectorAll('[data-unit]').forEach((b) => b.addEventListener('click', () => { state.unit = b.dataset.unit; save(); renderAll(); }));
['#last-dose', '#cycle-len', '#low-start', '#low-end', '#cold-sens'].forEach((s) => $(s).addEventListener('change', readSetup));
$('#place-go').addEventListener('click', searchPlace);
$('#place-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); searchPlace(); } });
$('#setup').addEventListener('submit', (e) => e.preventDefault());
['#who', '#tel-day', '#tel-night'].forEach((s) => $(s).addEventListener('change', readCard));
$('#print').addEventListener('click', () => { readCard(); window.print(); });
$('#export').addEventListener('click', exportCsv);
$('#clear-all').addEventListener('click', () => {
  if (!confirm('Delete every check-in and setting stored by Hearth in this browser?')) return;
  localStorage.removeItem(KEY); state = blank(); weather = {}; $('#result').hidden = true; renderAll();
});
$('#load-example').addEventListener('click', loadExample);
$('#clear-example').addEventListener('click', () => { localStorage.removeItem(KEY); state = blank(); weather = {}; $('#result').hidden = true; renderAll(); });
// a new day while the page is open
document.addEventListener('visibilitychange', () => { if (!document.hidden) { renderToday(); renderWeek(); } });
