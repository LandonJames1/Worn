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
const kept = new Map<string, { at: number; text: string }>();
export async function forecast(place: Place): Promise<string> {
  const key = `${place.latitude} ${place.longitude}`;
  const have = kept.get(key);
  if (have && Date.now() - have.at < 20 * 60_000) return have.text;
  const { current: c, daily: d } = await ask<Forecast>('https://api.open-meteo.com/v1/forecast', {
    latitude: place.latitude, longitude: place.longitude, timezone: 'auto', forecast_days: 16, temperature_unit: 'fahrenheit', wind_speed_unit: 'mph', precipitation_unit: 'inch',
    current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m', daily: DAILY.join(','),
  });
  const n = (v: number | null) => (v === null ? '?' : Math.round(v));
  const days = d.time.map((day, i) => {
    if (d.temperature_2m_max[i] === null) return '';
    const name = new Date(day).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
    const snow = d.snowfall_sum[i] ?? 0;
    return `${name} ${day}: ${sky(d.weather_code[i])}, high ${n(d.temperature_2m_max[i])}, low ${n(d.temperature_2m_min[i])}, feels like ${n(d.apparent_temperature_min[i])} to ${n(d.apparent_temperature_max[i])}, ${n(d.precipitation_probability_max[i])}% chance of rain or snow${snow > 0 ? `, ${snow.toFixed(1)} in of snow` : ''}, wind up to ${n(d.wind_speed_10m_max[i])} mph`;
  }).filter(Boolean);
  const text = `Right now: ${sky(c.weather_code)}, ${n(c.temperature_2m)}, feels like ${n(c.apparent_temperature)}, wind ${n(c.wind_speed_10m)} mph\n${days.join('\n')}`;
  kept.set(key, { at: Date.now(), text });
  return text;
}
