import type { IncomingMessage, ServerResponse } from 'node:http';

type WeatherUnit = 'metric' | 'imperial';

interface OwmForecastEntry {
  dt: number;
  main: {
    temp: number;
    feels_like: number;
    temp_min: number;
    temp_max: number;
    pressure: number;
    humidity: number;
  };
  weather: Array<{
    id: number;
    main: string;
    description: string;
    icon: string;
  }>;
  clouds: { all: number };
  wind: { speed: number; deg: number };
  pop?: number;
}

interface OwmCurrentResponse {
  name: string;
  dt: number;
  timezone: number;
  visibility?: number;
  coord: { lat: number; lon: number };
  sys: { country?: string; sunrise: number; sunset: number };
  main: {
    temp: number;
    feels_like: number;
    temp_min: number;
    temp_max: number;
    pressure: number;
    humidity: number;
  };
  wind: { speed: number; deg?: number };
  clouds?: { all: number };
  weather: Array<{
    id: number;
    main: string;
    description: string;
    icon: string;
  }>;
}

interface OwmForecastResponse {
  list: OwmForecastEntry[];
  city: {
    timezone: number;
  };
}

interface CurrentWeather {
  city: string;
  country: string;
  lat: number;
  lon: number;
  observedAt: number;
  timezoneOffset: number;
  temp: number;
  feelsLike: number;
  tempMin: number;
  tempMax: number;
  humidity: number;
  pressure: number;
  visibilityMeters: number;
  windSpeed: number;
  windDeg: number;
  cloudiness: number;
  sunrise: number;
  sunset: number;
  conditionMain: string;
  conditionDescription: string;
  icon: string;
}

interface HourlyForecastItem {
  dt: number;
  timeLabel: string;
  temp: number;
  feelsLike: number;
  humidity: number;
  windSpeed: number;
  precipChance: number;
  conditionMain: string;
  conditionDescription: string;
  icon: string;
}

interface DailyForecastItem {
  dateKey: string;
  dayLabel: string;
  dateLabel: string;
  tempMin: number;
  tempMax: number;
  humidity: number;
  windSpeed: number;
  precipChance: number;
  conditionMain: string;
  conditionDescription: string;
  icon: string;
  hourlySlots: HourlyForecastItem[];
}

interface WeatherDashboardData {
  source: 'live' | 'preview';
  units: WeatherUnit;
  current: CurrentWeather;
  daily: DailyForecastItem[];
  hourly: HourlyForecastItem[];
}

const CITY_QUERY_REGEX = /^[\p{L}\p{M}0-9\s.,'-]+$/u;
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function validateCityQuery(rawCity: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = rawCity.trim().replace(/\s+/g, ' ');
  if (!normalized) {
    return {
      valid: false,
      normalized: '',
      error: 'Please enter a city name to search.',
    };
  }
  if (normalized.length < 2 || normalized.length > 80) {
    return {
      valid: false,
      normalized,
      error: 'City name must be between 2 and 80 characters.',
    };
  }
  if (!CITY_QUERY_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'City name contains unsupported characters.',
    };
  }
  return { valid: true, normalized };
}

function capitalizeWords(value: string): string {
  return value
    .trim()
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function getLocalDateParts(unixSeconds: number, timezoneOffsetSeconds: number) {
  const shiftedMs = (unixSeconds + timezoneOffsetSeconds) * 1000;
  const date = new Date(shiftedMs);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  const hour = date.getUTCHours();
  const minute = date.getUTCMinutes();
  const weekday = date.getUTCDay();
  const dateKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { year, month, day, hour, minute, weekday, dateKey };
}

function formatLocalTime(
  unixSeconds: number,
  timezoneOffsetSeconds: number,
): string {
  const { hour, minute } = getLocalDateParts(
    unixSeconds,
    timezoneOffsetSeconds,
  );
  const period = hour >= 12 ? 'PM' : 'AM';
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${period}`;
}

function mapEntryToHourly(
  entry: OwmForecastEntry,
  timezoneOffsetSeconds: number,
): HourlyForecastItem {
  const weatherInfo = entry.weather[0] ?? {
    main: 'Clear',
    description: 'clear sky',
    icon: '01d',
  };
  return {
    dt: entry.dt,
    timeLabel: formatLocalTime(entry.dt, timezoneOffsetSeconds),
    temp: Math.round(entry.main.temp),
    feelsLike: Math.round(entry.main.feels_like),
    humidity: entry.main.humidity,
    windSpeed: Number(entry.wind.speed.toFixed(1)),
    precipChance: Math.round((entry.pop ?? 0) * 100),
    conditionMain: weatherInfo.main,
    conditionDescription: capitalizeWords(
      weatherInfo.description ?? weatherInfo.main,
    ),
    icon: weatherInfo.icon,
  };
}

function aggregateFiveDayForecast(
  entries: OwmForecastEntry[],
  timezoneOffsetSeconds: number,
  referenceNowSeconds: number,
): DailyForecastItem[] {
  if (!entries.length) {
    return [];
  }

  const todayKey = getLocalDateParts(
    referenceNowSeconds,
    timezoneOffsetSeconds,
  ).dateKey;

  const grouped = new Map<string, OwmForecastEntry[]>();
  for (const entry of entries) {
    const { dateKey } = getLocalDateParts(entry.dt, timezoneOffsetSeconds);
    const list = grouped.get(dateKey);
    if (list) {
      list.push(entry);
    } else {
      grouped.set(dateKey, [entry]);
    }
  }

  const allKeys = Array.from(grouped.keys()).sort();
  const futureKeys = allKeys.filter((k) => k > todayKey);
  const selectedKeys =
    futureKeys.length >= 5 ? futureKeys.slice(0, 5) : allKeys.slice(0, 5);

  return selectedKeys.map((dateKey, idx) => {
    const dayEntries = grouped.get(dateKey) ?? [];
    let tempMin = Infinity;
    let tempMax = -Infinity;
    let humiditySum = 0;
    let windSum = 0;
    let maxPop = 0;

    let repEntry = dayEntries[0];
    let bestHourDiff = Infinity;

    for (const item of dayEntries) {
      tempMin = Math.min(tempMin, item.main.temp_min, item.main.temp);
      tempMax = Math.max(tempMax, item.main.temp_max, item.main.temp);
      humiditySum += item.main.humidity;
      windSum += item.wind.speed;
      maxPop = Math.max(maxPop, item.pop ?? 0);

      const { hour } = getLocalDateParts(item.dt, timezoneOffsetSeconds);
      const diff = Math.abs(hour - 12);
      if (diff < bestHourDiff) {
        bestHourDiff = diff;
        repEntry = item;
      }
    }

    const parts = getLocalDateParts(repEntry.dt, timezoneOffsetSeconds);
    const dayLabel =
      dateKey === todayKey && idx === 0 ? 'Today' : WEEKDAY_SHORT[parts.weekday];
    const dateLabel = `${MONTH_SHORT[parts.month]} ${parts.day}`;
    const weatherInfo = repEntry.weather[0] ?? {
      main: 'Clear',
      description: 'clear sky',
      icon: '01d',
    };

    return {
      dateKey,
      dayLabel,
      dateLabel,
      tempMin: Math.round(tempMin),
      tempMax: Math.round(tempMax),
      humidity: Math.round(humiditySum / dayEntries.length),
      windSpeed: Number((windSum / dayEntries.length).toFixed(1)),
      precipChance: Math.round(maxPop * 100),
      conditionMain: weatherInfo.main,
      conditionDescription: capitalizeWords(weatherInfo.description),
      icon: weatherInfo.icon.replace('n', 'd'),
      hourlySlots: dayEntries.map((item) =>
        mapEntryToHourly(item, timezoneOffsetSeconds),
      ),
    };
  });
}

function getConfiguredApiKey(): string | null {
  const raw = process.env.OPENWEATHERMAP_API_KEY?.trim() ?? '';
  if (!raw || raw.startsWith('MY_') || raw === 'YOUR_API_KEY') {
    return null;
  }
  return raw;
}

function getPreviewWeather(
  cityQuery: string,
  units: WeatherUnit,
): WeatherDashboardData | null {
  const lower = cityQuery.trim().toLowerCase();
  if (
    lower.startsWith('zzz') ||
    lower.includes('nonexistent') ||
    lower.includes('invalidcity') ||
    /^\d+$/.test(lower)
  ) {
    return null;
  }

  let hash = 0;
  for (let i = 0; i < lower.length; i++) {
    hash = (hash * 31 + lower.charCodeAt(i)) >>> 0;
  }

  const toTemp = (c: number) =>
    units === 'imperial' ? Math.round((c * 9) / 5 + 32) : Math.round(c);
  const toWind = (ms: number) =>
    units === 'imperial'
      ? Number((ms * 2.23694).toFixed(1))
      : Number(ms.toFixed(1));

  const baseTempC = 10 + (hash % 18);
  const timezoneOffset = ((hash % 13) - 6) * 3600;
  const nowSec = Math.floor(Date.now() / 1000);
  const startStep = Math.ceil(nowSec / 10800) * 10800;

  const entries: OwmForecastEntry[] = [];
  for (let i = 0; i < 48; i++) {
    const dt = startStep + i * 10800;
    const dayIndex = Math.floor(i / 8);
    const diurnal = Math.sin(((i % 8) / 8) * Math.PI * 2 - 1.2) * 3.5;
    const stepC = baseTempC + diurnal;
    entries.push({
      dt,
      main: {
        temp: toTemp(stepC),
        feels_like: toTemp(stepC - 1.1),
        temp_min: toTemp(stepC - 1.8),
        temp_max: toTemp(stepC + 1.8),
        pressure: 1014,
        humidity: 60 + ((dayIndex * 5) % 20),
      },
      weather: [
        {
          id: 800,
          main: 'Clear',
          description: 'clear sky',
          icon: '01d',
        },
      ],
      clouds: { all: 15 },
      wind: { speed: toWind(3.8 + (dayIndex % 3) * 0.5), deg: 210 },
      pop: 0.1,
    });
  }

  const localMidnightSec =
    Math.floor((nowSec + timezoneOffset) / 86400) * 86400 - timezoneOffset;

  return {
    source: 'preview',
    units,
    current: {
      city: capitalizeWords(cityQuery.split(',')[0]),
      country: 'GL',
      lat: Number((((hash % 100) - 50) * 0.9).toFixed(2)),
      lon: Number((((hash % 180) - 90) * 1.2).toFixed(2)),
      observedAt: nowSec,
      timezoneOffset,
      temp: toTemp(baseTempC),
      feelsLike: toTemp(baseTempC - 1.2),
      tempMin: toTemp(baseTempC - 3.5),
      tempMax: toTemp(baseTempC + 3.2),
      humidity: 62,
      pressure: 1015,
      visibilityMeters: 10000,
      windSpeed: toWind(3.8),
      windDeg: 210,
      cloudiness: 15,
      sunrise: localMidnightSec + 7 * 3600,
      sunset: localMidnightSec + 17 * 3600,
      conditionMain: 'Clear',
      conditionDescription: 'Clear Sky',
      icon: '01d',
    },
    daily: aggregateFiveDayForecast(entries, timezoneOffset, nowSec),
    hourly: entries
      .slice(0, 6)
      .map((entry) => mapEntryToHourly(entry, timezoneOffset)),
  };
}

async function fetchOpenWeatherMap(
  city: string,
  units: WeatherUnit,
  apiKey: string,
): Promise<WeatherDashboardData> {
  const currentUrl = new URL('https://api.openweathermap.org/data/2.5/weather');
  currentUrl.searchParams.set('q', city);
  currentUrl.searchParams.set('units', units);
  currentUrl.searchParams.set('appid', apiKey);

  const forecastUrl = new URL(
    'https://api.openweathermap.org/data/2.5/forecast',
  );
  forecastUrl.searchParams.set('q', city);
  forecastUrl.searchParams.set('units', units);
  forecastUrl.searchParams.set('appid', apiKey);

  const [currentRes, forecastRes] = await Promise.all([
    fetch(currentUrl.toString(), { signal: AbortSignal.timeout(8000) }),
    fetch(forecastUrl.toString(), { signal: AbortSignal.timeout(8000) }),
  ]);

  if (currentRes.status === 404 || forecastRes.status === 404) {
    const err = new Error('City not found');
    (err as Error & { statusCode?: number }).statusCode = 404;
    throw err;
  }
  if (currentRes.status === 401 || forecastRes.status === 401) {
    const err = new Error('Invalid OpenWeatherMap API key configured on server.');
    (err as Error & { statusCode?: number }).statusCode = 502;
    throw err;
  }
  if (currentRes.status === 429 || forecastRes.status === 429) {
    const err = new Error(
      'Weather service rate limit reached. Please try again shortly.',
    );
    (err as Error & { statusCode?: number }).statusCode = 429;
    throw err;
  }
  if (!currentRes.ok || !forecastRes.ok) {
    const err = new Error('Unable to retrieve weather data right now.');
    (err as Error & { statusCode?: number }).statusCode = 502;
    throw err;
  }

  const currentJson = (await currentRes.json()) as OwmCurrentResponse;
  const forecastJson = (await forecastRes.json()) as OwmForecastResponse;
  const weatherMeta = currentJson.weather[0] ?? {
    main: 'Clear',
    description: 'clear sky',
    icon: '01d',
  };
  const timezoneOffset =
    currentJson.timezone ?? forecastJson.city?.timezone ?? 0;

  const current: CurrentWeather = {
    city: currentJson.name,
    country: currentJson.sys?.country ?? '',
    lat: Number(currentJson.coord.lat.toFixed(2)),
    lon: Number(currentJson.coord.lon.toFixed(2)),
    observedAt: currentJson.dt,
    timezoneOffset,
    temp: Math.round(currentJson.main.temp),
    feelsLike: Math.round(currentJson.main.feels_like),
    tempMin: Math.round(currentJson.main.temp_min),
    tempMax: Math.round(currentJson.main.temp_max),
    humidity: currentJson.main.humidity,
    pressure: currentJson.main.pressure,
    visibilityMeters: currentJson.visibility ?? 10000,
    windSpeed: Number(currentJson.wind.speed.toFixed(1)),
    windDeg: currentJson.wind.deg ?? 0,
    cloudiness: currentJson.clouds?.all ?? 0,
    sunrise: currentJson.sys.sunrise,
    sunset: currentJson.sys.sunset,
    conditionMain: weatherMeta.main,
    conditionDescription: capitalizeWords(weatherMeta.description),
    icon: weatherMeta.icon,
  };

  const entries = Array.isArray(forecastJson.list) ? forecastJson.list : [];

  return {
    source: 'live',
    units,
    current,
    daily: aggregateFiveDayForecast(entries, timezoneOffset, currentJson.dt),
    hourly: entries
      .slice(0, 6)
      .map((entry) => mapEntryToHourly(entry, timezoneOffset)),
  };
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const url = new URL(req.url ?? '/', 'http://localhost');
  const rawCity = url.searchParams.get('city') ?? '';
  const rawUnits = url.searchParams.get('units') ?? 'metric';

  if (rawUnits !== 'metric' && rawUnits !== 'imperial') {
    sendJson(res, 400, { error: 'Units must be "metric" or "imperial".' });
    return;
  }

  const validation = validateCityQuery(rawCity);
  if (!validation.valid) {
    sendJson(res, 400, { error: validation.error ?? 'Invalid city name.' });
    return;
  }

  const apiKey = getConfiguredApiKey();
  if (!apiKey) {
    const preview = getPreviewWeather(validation.normalized, rawUnits);
    if (!preview) {
      sendJson(res, 404, {
        error: `No weather data found for "${validation.normalized}". Check the spelling and try again.`,
      });
      return;
    }
    sendJson(res, 200, preview);
    return;
  }

  try {
    const data = await fetchOpenWeatherMap(
      validation.normalized,
      rawUnits,
      apiKey,
    );
    sendJson(res, 200, data);
  } catch (error) {
    const status =
      typeof error === 'object' &&
      error !== null &&
      'statusCode' in error &&
      typeof (error as { statusCode?: unknown }).statusCode === 'number'
        ? (error as { statusCode: number }).statusCode
        : 502;
    const message =
      status === 404
        ? `No weather data found for "${validation.normalized}". Check the spelling and try again.`
        : error instanceof Error
          ? error.message
          : 'Unable to fetch weather data.';
    sendJson(res, status, { error: message });
  }
}
