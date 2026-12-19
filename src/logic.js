// Hearth: pure logic (no DOM). Every threshold here comes from a public source listed in sources.js.

export const FEVER_F = 100.4; // CDC: "Call your doctor right away if you have a temperature of 100.4ºF (38ºC) or higher."
export const FEVER_C = 38.0;

// CDC, "Watch out for fever" symptom list (cdc.gov/cancer-preventing-infections/patients/symptoms.html).
// Fever itself is measured, so it is not a checkbox here.
export const SYMPTOMS = [
  { id: 'chills', label: 'Chills and sweats' },
  { id: 'cough', label: 'Change in cough or a new cough' },
  { id: 'throat', label: 'Sore throat or new mouth sore' },
  { id: 'breath', label: 'Shortness of breath' },
  { id: 'congestion', label: 'Nasal congestion' },
  { id: 'neck', label: 'Stiff neck' },
  { id: 'urination', label: 'Burning or pain with urination' },
  { id: 'vaginal', label: 'Unusual vaginal discharge or irritation' },
  { id: 'urinate_more', label: 'Increased urination' },
  { id: 'redness', label: 'Redness, soreness, or swelling in any area, including surgical wounds and ports' },
  { id: 'diarrhea', label: 'Diarrhea' },
  { id: 'vomiting', label: 'Vomiting' },
  { id: 'abdomen', label: 'Pain in the abdomen or rectum' },
  { id: 'new_pain', label: 'New onset of pain' },
];
const SYMPTOM_IDS = new Set(SYMPTOMS.map((s) => s.id));

export const DEFAULT_CYCLE = {
  lastDose: null, // 'YYYY-MM-DD'
  length: 21, // days between doses; 0 = single dose, no repeat
  lowStart: 7, // CDC: "Neutropenia often occurs between 7 and 12 days after you receive chemotherapy."
  lowEnd: 12,
  coldSensitive: false, // e.g. oxaliplatin, only if the care team said so
  coldDays: 5, // MedlinePlus (oxaliplatin): "for five days after you receive each dose"
};

export const round1 = (x) => Math.round(x * 10) / 10;
export const fToC = (f) => ((f - 32) * 5) / 9;
export const cToF = (c) => (c * 9) / 5 + 32;

// Thermometer reading as typed. Returns { ok, value, unit, c, f } or { ok:false, error }.
export function parseTemp(raw, unit) {
  if (raw === '' || raw == null) return { ok: true, value: null, unit, c: null, f: null };
  const v = Number(String(raw).replace(',', '.'));
  if (!Number.isFinite(v)) return { ok: false, error: 'Type the number your thermometer shows.' };
  const c = unit === 'F' ? fToC(v) : v;
  if (c < 32 || c > 44) {
    const other = unit === 'F' ? 'Celsius' : 'Fahrenheit';
    return { ok: false, error: `That reading looks off. Check it, or switch to ${other}.` };
  }
  return { ok: true, value: v, unit, c: round1(c), f: round1(unit === 'F' ? v : cToF(v)) };
}

// Compare in the unit the person typed, so 100.4 °F and 38.0 °C both count exactly.
export function isFever(value, unit) {
  if (value == null) return false;
  return unit === 'F' ? value >= FEVER_F : value >= FEVER_C;
}

// level: 'emergency' (fever) > 'call' (any CDC sign of infection) > 'watch' (nothing logged that needs a call).
export function assess({ value = null, unit = 'F', symptoms = [] } = {}) {
  const signs = symptoms.filter((id) => SYMPTOM_IDS.has(id));
  const fever = isFever(value, unit);
  const reasons = [];
  if (fever) reasons.push(`Temperature ${value} °${unit} is at or above ${unit === 'F' ? FEVER_F : FEVER_C.toFixed(1)} °${unit}.`);
  for (const id of signs) reasons.push(SYMPTOMS.find((s) => s.id === id).label + '.');
  const level = fever ? 'emergency' : signs.length ? 'call' : 'watch';
  return { level, fever, signs, reasons };
}

// ---- dates (local calendar days, no time zones involved) ----
export function parseDay(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const d = new Date(t);
  return d.getUTCMonth() === +m[2] - 1 ? t : null;
}
export const dayKey = (t) => new Date(t).toISOString().slice(0, 10);
export const addDays = (s, n) => dayKey(parseDay(s) + n * 86400000);
export const diffDays = (a, b) => Math.round((parseDay(a) - parseDay(b)) / 86400000);
export function localToday(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

// Days since the most recent dose on or before `day` (0 = dose day). null before the first dose.
export function daysSinceDose(day, cycle) {
  if (!cycle?.lastDose || !parseDay(day)) return null;
  const diff = diffDays(day, cycle.lastDose);
  const len = Math.max(0, Math.floor(cycle.length || 0));
  if (diff < 0) {
    // earlier cycles, if the schedule repeats
    if (!len) return null;
    return ((diff % len) + len) % len;
  }
  return len ? diff % len : diff;
}

export function cycleFlags(day, cycle) {
  const d = daysSinceDose(day, cycle);
  if (d == null) return { d: null, dose: false, low: false, cold: false };
  return {
    d,
    dose: d === 0,
    low: d >= cycle.lowStart && d <= cycle.lowEnd,
    // dose day plus the following `coldDays` days
    cold: !!cycle.coldSensitive && d <= cycle.coldDays,
  };
}

// ---- weather ----
// WMO weather codes (Open-Meteo): 56,57,66,67 freezing drizzle/rain; 71-77, 85, 86 snow.
const FREEZING_RAIN = new Set([56, 57, 66, 67]);
const SNOW = new Set([71, 73, 75, 77, 85, 86]);

export function weatherFlags(w) {
  if (!w) return null;
  const freezing = w.tMin != null && w.tMin <= 0;
  const wet = (w.precip ?? 0) > 0 || (w.snow ?? 0) > 0;
  const snow = (w.snow ?? 0) > 0 || SNOW.has(w.code);
  const icy = FREEZING_RAIN.has(w.code) || (freezing && wet);
  return { freezing, snow, icy, bitter: w.feelsMin != null && w.feelsMin <= -10 };
}

// One day of the week ahead: what to plan around, and a count used only to rank days.
export function planDay(day, cycle, w) {
  const c = cycleFlags(day, cycle);
  const wf = weatherFlags(w) || { freezing: false, snow: false, icy: false, bitter: false };
  // short labels; the app shows the advice and its source in the legend
  const notes = [];
  if (c.dose) notes.push({ k: 'dose', text: 'Treatment day' });
  if (c.low) notes.push({ k: 'low', text: 'Low white-cell day' });
  if (c.cold) notes.push({ k: 'cold', text: 'Cold-sensitive day' });
  if (wf.icy) notes.push({ k: 'icy', text: 'Ice likely' });
  else if (wf.snow) notes.push({ k: 'snow', text: 'Snow' });
  else if (wf.freezing) notes.push({ k: 'freezing', text: 'Below freezing' });
  if (wf.bitter) notes.push({ k: 'bitter', text: 'Bitter wind chill' });
  const weight = { low: 3, cold: 3, icy: 2, snow: 1, freezing: 1, bitter: 1, dose: 0 };
  const score = notes.reduce((s, n) => s + weight[n.k], 0);
  return { day, d: c.d, ...c, weather: w || null, wf, notes, score };
}

// Rank days from fewest flags; ties go to the milder day. Never calls a day "safe".
export function planWeek(days, cycle, weatherByDay = {}) {
  const plan = days.map((day) => planDay(day, cycle, weatherByDay[day]));
  const ranked = [...plan].sort((a, b) => a.score - b.score || (b.weather?.feelsMin ?? -99) - (a.weather?.feelsMin ?? -99) || (a.day < b.day ? -1 : 1));
  return { plan, best: ranked[0] || null };
}

// Open-Meteo daily block -> { 'YYYY-MM-DD': {tMin,tMax,feelsMin,precip,snow,code} }
export function parseDaily(daily) {
  const out = {};
  if (!daily?.time) return out;
  daily.time.forEach((day, i) => {
    out[day] = {
      tMin: daily.temperature_2m_min?.[i] ?? null,
      tMax: daily.temperature_2m_max?.[i] ?? null,
      feelsMin: daily.apparent_temperature_min?.[i] ?? null,
      precip: daily.precipitation_sum?.[i] ?? 0,
      snow: daily.snowfall_sum?.[i] ?? 0,
      code: daily.weather_code?.[i] ?? null,
    };
  });
  return out;
}

export function forecastUrl(lat, lon) {
  const q = new URLSearchParams({
    // dates come in the town's time zone: one extra day on each side keeps the browser's 7 days covered
    latitude: lat.toFixed(3), longitude: lon.toFixed(3), timezone: 'auto', past_days: '1', forecast_days: '8',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_min,precipitation_sum,snowfall_sum',
  });
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}
export const geocodeUrl = (name) => `https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name, count: '5', language: 'en', format: 'json' })}`;

// Check-ins -> CSV for the next appointment.
export function toCsv(checkins) {
  const esc = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const rows = [['time', 'temperature', 'unit', 'signs', 'note', 'guidance'].join(',')];
  for (const c of checkins) {
    const a = assess(c);
    const signs = c.symptoms.map((id) => SYMPTOMS.find((s) => s.id === id)?.label).filter(Boolean).join('; ');
    rows.push([esc(c.at), c.value ?? '', c.unit, esc(signs), esc(c.note), a.level].join(','));
  }
  return rows.join('\r\n') + '\r\n';
}
