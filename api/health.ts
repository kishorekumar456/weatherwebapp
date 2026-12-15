import type { IncomingMessage, ServerResponse } from 'node:http';

function getConfiguredApiKey(): string | null {
  const raw = process.env.OPENWEATHERMAP_API_KEY?.trim() ?? '';
  if (!raw || raw.startsWith('MY_') || raw === 'YOUR_API_KEY') {
    return null;
  }
  return raw;
}

export default function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'GET') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(
    JSON.stringify({
      ok: true,
      hasApiKey: Boolean(getConfiguredApiKey()),
    }),
  );
}
