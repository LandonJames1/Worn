// Stands in for the weather service in automated tests only, so they do not depend on it or on the day's weather.
export const fakeWeather: typeof fetch = async (input) => {
  const url = new URL(String(input));
  const q = url.searchParams;
  if (url.pathname.endsWith('/search')) {
    const all = [['Springfield', 'Illinois', 'United States', 39.8], ['Springfield', 'Missouri', 'United States', 37.2], ['Springfield', 'Illinois', 'United States', 40], ['Paris', 'Île-de-France', 'France', 48.9], ['Rome', 'Lazio', 'Italy', 41.9]] as const;
    if (q.get('name') === 'Broken') return new Response('{}', { status: 500 });
    const results = all.filter(([name]) => name === q.get('name')).map(([name, admin1, country, latitude]) => ({ name, admin1, country, latitude, longitude: 10 }));
    return Response.json(results.length ? { results } : {});
  }
  // Past years: dry and mild, with rain on the last day of each.
  if (url.hostname.startsWith('archive')) {
    const days = (Date.parse(q.get('end_date')!) - Date.parse(q.get('start_date')!)) / 86_400_000 + 1;
    const list = (value: number, last = value) => Array.from({ length: days }, (_, i) => (i === days - 1 ? last : value));
    return Response.json({ daily: { temperature_2m_max: list(70, 75), temperature_2m_min: list(50), precipitation_sum: list(0, 0.5), snowfall_sum: list(0) } });
  }
  // A place at latitude 1 has no working forecast.
  if (q.get('latitude') === '1') return new Response('{}', { status: 500 });
  return Response.json({
    current: { temperature_2m: 33.7, apparent_temperature: 27.5, weather_code: 3, wind_speed_10m: 4.5 },
    daily: {
      time: ['2026-12-28', '2026-12-29', '2026-12-30'], weather_code: [0, 85, null], temperature_2m_max: [47.9, 30, null], temperature_2m_min: [22.6, 20, null],
      apparent_temperature_max: [42.5, 25, null], apparent_temperature_min: [18.4, 12, null], precipitation_probability_max: [0, 80, null], snowfall_sum: [0, 2.25, null], wind_speed_10m_max: [6.6, 20, null],
    },
  });
};
