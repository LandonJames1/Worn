import type { Place } from '../shared/weather';
import { fakeWeather } from './fake-weather';

// Open-Meteo is free for personal use and needs no key. It is only ever sent a city, and by the server, so it never sees the phone.
const get: typeof fetch = process.env.CLAUDE_FAKE === 'yes' ? fakeWeather : fetch;
async function ask<T>(url: string, query: Record<string, string | number>): Promise<T> {
  const res = await get(`${url}?${new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)]))}`, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`Weather service answered ${res.status}`);
  return await res.json() as T;
}

type Found = { name: string; latitude: number; longitude: number; admin1?: string; country?: string };
export async function findPlaces(typed: string): Promise<Place[]> {
  // The service knows cities by name only, so "Springfield, IL" is looked up as Springfield, and the owner picks the right one.
  const city = typed.split(',')[0].trim();
  const words = city.split(/\s+/);
  for (const name of new Set([city, words.length > 1 ? words.slice(0, -1).join(' ') : city])) {
    const { results = [] } = await ask<{ results?: Found[] }>('https://geocoding-api.open-meteo.com/v1/search', { name, count: 8, language: 'en' });
    const places = results.map((r) => ({ name: [...new Set([r.name, r.admin1, r.country === 'United States' ? '' : r.country])].filter(Boolean).join(', '), latitude: r.latitude, longitude: r.longitude }));
    if (places.length) return places.filter((p, i) => places.findIndex((x) => x.name === p.name) === i);
  }
  return [];
}

const SKY: [number, string][] = [[0, 'clear'], [2, 'partly cloudy'], [3, 'overcast'], [48, 'fog'], [57, 'drizzle'], [67, 'rain'], [77, 'snow'], [82, 'rain showers'], [86, 'snow showers'], [99, 'thunderstorms']];
const sky = (code: number | null) => SKY.find(([most]) => (code ?? 100) <= most)?.[1] ?? 'unknown sky';
const DAILY = ['weather_code', 'temperature_2m_max', 'temperature_2m_min', 'apparent_temperature_max', 'apparent_temperature_min', 'precipitation_probability_max', 'snowfall_sum', 'wind_speed_10m_max'] as const;
type Forecast = {
  current: { temperature_2m: number; apparent_temperature: number; weather_code: number; wind_speed_10m: number };
  daily: { time: string[] } & Record<(typeof DAILY)[number], (number | null)[]>;
};

// The next 16 days in words, one line a day. Kept for 20 minutes, so a chat does not ask again for every message.
type Days = { now: string; days: { day: string; text: string }[] };
const kept = new Map<string, { at: number; found: Days }>();
async function forecastDays(place: Place): Promise<Days> {
  const key = `${place.latitude} ${place.longitude}`;
  const have = kept.get(key);
  if (have && Date.now() - have.at < 20 * 60_000) return have.found;
  const { current: c, daily: d } = await ask<Forecast>('https://api.open-meteo.com/v1/forecast', {
    latitude: place.latitude, longitude: place.longitude, timezone: 'auto', forecast_days: 16, temperature_unit: 'fahrenheit', wind_speed_unit: 'mph', precipitation_unit: 'inch',
    current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m', daily: DAILY.join(','),
  });
  const n = (v: number | null) => (v === null ? '?' : Math.round(v));
  const days = d.time.map((day, i) => {
    if (d.temperature_2m_max[i] === null) return { day, text: '' };
    const name = new Date(day).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
    const snow = d.snowfall_sum[i] ?? 0;
    return { day, text: `${name} ${day}: ${sky(d.weather_code[i])}, high ${n(d.temperature_2m_max[i])}, low ${n(d.temperature_2m_min[i])}, feels like ${n(d.apparent_temperature_min[i])} to ${n(d.apparent_temperature_max[i])}, ${n(d.precipitation_probability_max[i])}% chance of rain or snow${snow > 0 ? `, ${snow.toFixed(1)} in of snow` : ''}, wind up to ${n(d.wind_speed_10m_max[i])} mph` };
  }).filter((x) => x.text);
  const now = `Right now: ${sky(c.weather_code)}, ${n(c.temperature_2m)}, feels like ${n(c.apparent_temperature)}, wind ${n(c.wind_speed_10m)} mph`;
  const found = { now, days };
  if (kept.size > 200) kept.clear();
  kept.set(key, { at: Date.now(), found });
  return found;
}
export async function forecast(place: Place) {
  const { now, days } = await forecastDays(place);
  return [now, ...days.map((d) => d.text)].join('\n');
}

const DAY = 86_400_000;
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
type Past = { daily: Record<'temperature_2m_max' | 'temperature_2m_min' | 'precipitation_sum' | 'snowfall_sum', (number | null)[]> };
// What these dates were really like in the last three years, for days that are too far off to forecast.
async function typical(place: Place, from: string, to: string) {
  const [a, b] = [from, to].map((d) => new Date(d));
  const years: [string, string][] = [];
  // The newest records arrive about a week late.
  for (let back = 1; years.length < 3; back++) {
    const [x, y] = [a, b].map((d) => { const e = new Date(d); e.setUTCFullYear(e.getUTCFullYear() - back); return e.getTime(); });
    if (y < Date.now() - 8 * DAY) years.push([iso(x), iso(y)]);
  }
  const past = await Promise.all(years.map(([start_date, end_date]) => ask<Past>('https://archive-api.open-meteo.com/v1/archive', {
    latitude: place.latitude, longitude: place.longitude, start_date, end_date, timezone: 'auto', temperature_unit: 'fahrenheit', precipitation_unit: 'inch',
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum',
  })));
  const all = (field: keyof Past['daily']) => past.flatMap((p) => p.daily[field]).filter((v): v is number => v !== null);
  const [highs, lows, wet, snow] = [all('temperature_2m_max'), all('temperature_2m_min'), all('precipitation_sum'), all('snowfall_sum')];
  if (!highs.length || !lows.length) throw new Error('No past weather for these dates');
  const mean = (list: number[]) => Math.round(list.reduce((sum, v) => sum + v, 0) / list.length);
  const share = (list: number[], least: number) => Math.round((100 * list.filter((v) => v >= least).length) / (list.length || 1));
  return `${from} to ${to}, too far off to forecast. Typical, from the last 3 years: highs around ${mean(highs)} (${Math.round(Math.min(...highs))} to ${Math.round(Math.max(...highs))}), lows around ${mean(lows)} (${Math.round(Math.min(...lows))} to ${Math.round(Math.max(...lows))}), rain or snow on ${share(wet, 0.04)}% of days${share(snow, 0.1) ? `, snow on ${share(snow, 0.1)}% of days` : ''}`;
}

export const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) && iso(Date.parse(v)) === v;
// Weather anywhere, for a few days. Claude asks for this while it answers.
export async function weatherFor(asked: { city?: unknown; region?: unknown; start?: unknown; end?: unknown }): Promise<string> {
  const { city, region, start, end } = asked;
  if (typeof city !== 'string' || !city.trim() || city.length > 80 || !isDate(start) || !isDate(end) || end < start) return 'Give a city, and a start and end date as YYYY-MM-DD with the end not before the start.';
  const places = await findPlaces(city);
  const near = typeof region === 'string' ? region.trim().toLowerCase() : '';
  const place = places.find((p) => near && p.name.toLowerCase().includes(near)) ?? places[0];
  if (!place) return `No place called ${city} was found. Try a larger city nearby.`;
  // A month is enough to dress for.
  const last = iso(Math.min(Date.parse(end), Date.parse(start) + 30 * DAY));
  const known = (await forecastDays(place)).days.filter((d) => d.day >= start && d.day <= last);
  const rest = known.length ? iso(Date.parse(known.at(-1)!.day) + DAY) : start;
  return [`${place.name}, in Fahrenheit:`, ...known.map((d) => d.text), ...(rest <= last ? [await typical(place, rest, last)] : [])].join('\n');
}
