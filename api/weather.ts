import type { IncomingMessage, ServerResponse } from 'node:http';
import { resolveWeatherRequest } from '../src/utils/weatherService';

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
) {
  if (req.method !== 'GET') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }

  const url = new URL(req.url ?? '/', 'http://localhost');
  const rawCity = url.searchParams.get('city') ?? '';
  const rawUnits = url.searchParams.get('units') ?? 'metric';

  const result = await resolveWeatherRequest(rawCity, rawUnits);
  res.statusCode = result.status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(result.body));
}
