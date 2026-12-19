import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assess, isFever, parseTemp, fToC, daysSinceDose, cycleFlags, planDay, planWeek, weatherFlags,
  parseDaily, addDays, diffDays, parseDay, toCsv, forecastUrl, DEFAULT_CYCLE, SYMPTOMS,
} from '../src/logic.js';

test('CDC fever line: 100.4 °F and 38.0 °C both count, just below does not', () => {
  assert.equal(isFever(100.4, 'F'), true);
  assert.equal(isFever(100.3, 'F'), false);
  assert.equal(isFever(38.0, 'C'), true);
  assert.equal(isFever(37.9, 'C'), false);
  assert.equal(isFever(null, 'F'), false);
});

test('100.4 °F converts to 38.0 °C', () => {
  assert.equal(Math.round(fToC(100.4) * 10) / 10, 38.0);
});

test('assess: fever is an emergency even with no other sign', () => {
  const a = assess({ value: 101, unit: 'F', symptoms: [] });
  assert.equal(a.level, 'emergency');
  assert.equal(a.fever, true);
});

test('assess: any CDC sign without fever means call', () => {
  const a = assess({ value: 98.6, unit: 'F', symptoms: ['cough'] });
  assert.equal(a.level, 'call');
  assert.deepEqual(a.signs, ['cough']);
});

test('assess: no reading and no signs is watch, unknown ids are ignored', () => {
  assert.equal(assess({ value: null, unit: 'C', symptoms: ['made_up'] }).level, 'watch');
  assert.equal(assess({ value: 36.8, unit: 'C', symptoms: [] }).level, 'watch');
});

test('symptom list is the 14 CDC signs besides fever', () => {
  assert.equal(SYMPTOMS.length, 14);
  assert.equal(new Set(SYMPTOMS.map((s) => s.id)).size, 14);
});

test('parseTemp rejects nonsense and the wrong unit', () => {
  assert.equal(parseTemp('abc', 'F').ok, false);
  assert.equal(parseTemp('38.5', 'F').ok, false); // °C typed while in °F
  assert.equal(parseTemp('100.9', 'C').ok, false); // °F typed while in °C
  const ok = parseTemp('38,2', 'C');
  assert.equal(ok.ok, true);
  assert.equal(ok.c, 38.2);
  assert.equal(parseTemp('', 'F').value, null);
});

test('date helpers', () => {
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(diffDays('2027-01-02', '2026-12-30'), 3);
  assert.equal(parseDay('2026-02-30'), null);
});

test('days since dose repeats every cycle', () => {
  const cycle = { ...DEFAULT_CYCLE, lastDose: '2026-12-10', length: 21 };
  assert.equal(daysSinceDose('2026-12-10', cycle), 0);
  assert.equal(daysSinceDose('2026-12-19', cycle), 9);
  assert.equal(daysSinceDose('2026-12-31', cycle), 0); // next dose, 21 days later
  assert.equal(daysSinceDose('2026-12-09', cycle), 20); // end of the previous cycle
  assert.equal(daysSinceDose('2026-12-09', { ...cycle, length: 0 }), null);
});

test('low white-cell window is days 7 to 12 after a dose by default', () => {
  const cycle = { ...DEFAULT_CYCLE, lastDose: '2026-12-01', length: 21 };
  const low = [];
  for (let i = 0; i < 21; i++) if (cycleFlags(addDays('2026-12-01', i), cycle).low) low.push(i);
  assert.deepEqual(low, [7, 8, 9, 10, 11, 12]);
});

test('cold-sensitive days cover the dose day and the 5 days after, only when switched on', () => {
  const base = { ...DEFAULT_CYCLE, lastDose: '2026-12-01', length: 14 };
  const days = (c) => [...Array(14).keys()].filter((i) => cycleFlags(addDays('2026-12-01', i), c).cold);
  assert.deepEqual(days(base), []);
  assert.deepEqual(days({ ...base, coldSensitive: true }), [0, 1, 2, 3, 4, 5]);
});

test('weather flags: freezing + wet = icy, freezing rain code = icy', () => {
  assert.equal(weatherFlags({ tMin: -2, precip: 1.2, snow: 0, code: 61 }).icy, true);
  assert.equal(weatherFlags({ tMin: -2, precip: 0, snow: 0, code: 3 }).icy, false);
  assert.equal(weatherFlags({ tMin: 1, precip: 0.4, snow: 0, code: 66 }).icy, true);
  assert.equal(weatherFlags({ tMin: 2, precip: 0, snow: 0.6, code: 71 }).snow, true);
  assert.equal(weatherFlags({ tMin: 2, feelsMin: -11 }).bitter, true);
});

test('planWeek picks the day with the fewest flags, ties to the milder day', () => {
  const cycle = { ...DEFAULT_CYCLE, lastDose: '2026-12-10', length: 21, coldSensitive: true };
  const days = [...Array(7).keys()].map((i) => addDays('2026-12-14', i)); // d = 4..10
  const wx = {};
  days.forEach((d, i) => { wx[d] = { tMin: -1, feelsMin: -6 + i, precip: 0, snow: 0, code: 3 }; });
  wx['2026-12-16'] = { tMin: -3, feelsMin: -9, precip: 2, snow: 1, code: 73 }; // d=6, icy
  const { plan, best } = planWeek(days, cycle, wx);
  assert.equal(plan[0].cold, true); // d=4
  assert.equal(plan[1].cold, true); // d=5
  assert.equal(plan[2].cold, false); // d=6
  assert.equal(plan[3].low, true); // d=7
  // d=6 (2026-12-16) is icy, d>=7 are low-count days -> no zero-flag day except none; best is d=6 (icy 2) vs others (3+)
  assert.equal(best.day, '2026-12-16');
});

test('planDay never flags a plain mild day', () => {
  const p = planDay('2026-12-20', { ...DEFAULT_CYCLE, lastDose: '2026-12-01', length: 21 }, { tMin: 4, feelsMin: 2, precip: 0, snow: 0, code: 1 });
  assert.equal(p.score, 0);
  assert.deepEqual(p.notes, []);
});

test('parseDaily maps Open-Meteo arrays by day', () => {
  const w = parseDaily({ time: ['2026-12-19'], temperature_2m_min: [-1.5], temperature_2m_max: [3], apparent_temperature_min: [-6], precipitation_sum: [0.2], snowfall_sum: [0], weather_code: [61] });
  assert.deepEqual(w['2026-12-19'], { tMin: -1.5, tMax: 3, feelsMin: -6, precip: 0.2, snow: 0, code: 61 });
});

test('forecast URL asks for the daily fields the planner reads', () => {
  const u = new URL(forecastUrl(40.7128, -74.006));
  assert.equal(u.searchParams.get('timezone'), 'auto');
  for (const k of ['temperature_2m_min', 'apparent_temperature_min', 'snowfall_sum', 'weather_code']) assert.match(u.searchParams.get('daily'), new RegExp(k));
});

test('forecast covers the browser week when the town is a day behind or ahead', () => {
  // Open-Meteo dates are the town's local days; at 14:00 in Seoul it is still yesterday in Minneapolis.
  const u = new URL(forecastUrl(44.98, -93.26));
  assert.equal(u.searchParams.get('past_days'), '1');
  assert.equal(u.searchParams.get('forecast_days'), '8');
});

test('CSV export escapes quotes and records the guidance level', () => {
  const csv = toCsv([{ at: '2026-12-19T08:00', value: 100.6, unit: 'F', symptoms: ['chills'], note: 'felt "off"' }]);
  assert.match(csv, /"felt ""off"""/);
  assert.match(csv, /emergency/);
});
