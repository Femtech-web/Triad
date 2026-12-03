import type { WeatherRecord } from '@triad/core';

// The weather actually recorded where and when a loss is claimed: Open-Meteo's historical archive (ERA5 reanalysis),
// free and public. The claimed day and the day either side are read, since a claim letter's date can be off by one.

const GEOCODE = 'https://geocoding-api.open-meteo.com/v1/search';
const ARCHIVE = 'https://archive-api.open-meteo.com/v1/archive';
const SOURCE = 'Open-Meteo historical weather (ERA5 reanalysis)';

const shift = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export async function weatherRecord(place: string, date: string, transport: typeof fetch = fetch): Promise<WeatherRecord | null> {
  const [town, country] = place.split(',').map((s) => s.trim());
  const geo = await (await transport(`${GEOCODE}?${new URLSearchParams({ name: town!, count: '10' })}`, { signal: AbortSignal.timeout(15_000) })).json() as
    { results?: { name: string; country?: string; country_code?: string; latitude: number; longitude: number }[] };
  const plain = (name?: string) => name?.toLowerCase().replace(/^the /, '');
  const hit = (geo.results ?? []).find((r) => !country || plain(r.country) === plain(country) || plain(r.country_code) === plain(country));
  if (!hit) return null;
  const query = new URLSearchParams({
    latitude: String(hit.latitude), longitude: String(hit.longitude), start_date: shift(date, -1), end_date: shift(date, 1),
    daily: 'wind_gusts_10m_max,wind_speed_10m_max,precipitation_sum', timezone: 'UTC',
  });
  const url = `${ARCHIVE}?${query}`;
  const response = await transport(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) return null;
  const data = await response.json() as { daily?: { time?: string[]; wind_gusts_10m_max?: unknown[]; wind_speed_10m_max?: unknown[]; precipitation_sum?: unknown[] } };
  const daily = data.daily;
  if (!daily?.time?.length) return null;
  return {
    source: SOURCE, url,
    place: { name: hit.name, country: hit.country ?? hit.country_code ?? '', latitude: hit.latitude, longitude: hit.longitude },
    days: daily.time.map((d, i) => ({ date: d, gustMaxKmh: num(daily.wind_gusts_10m_max?.[i]), windMaxKmh: num(daily.wind_speed_10m_max?.[i]), precipitationMm: num(daily.precipitation_sum?.[i]) })),
    retrievedAt: new Date().toISOString(),
  };
}
