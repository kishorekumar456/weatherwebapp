import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  getConfiguredApiKey,
  resolveWeatherRequest,
} from './src/utils/weatherService.ts';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    hasApiKey: Boolean(getConfiguredApiKey()),
  });
});

app.get('/api/weather', async (req, res) => {
  const rawCity = typeof req.query.city === 'string' ? req.query.city : '';
  const rawUnits =
    typeof req.query.units === 'string' ? req.query.units : 'metric';

  const result = await resolveWeatherRequest(rawCity, rawUnits);
  res.status(result.status).json(result.body);
});

async function startServer() {
  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build artifacts not found.');
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Weather dashboard server listening on port ${port}`);
  });
}

if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error(
      'Failed to start server:',
      err instanceof Error ? err.message : err,
    );
    process.exit(1);
  });
}

export default app;
