import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { getAggregatedMatches, recheckSingleMatch } from './server/parsers/aggregator.ts';
import { fetchFlashscoreMatchStats } from './server/parsers/flashscore.ts';
import type { FootballMatch } from './src/types/analytics.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.get('/api/matches/live', async (req, res) => {
    try {
      const forceRefresh = req.query.refresh === '1';
      const data = await getAggregatedMatches(forceRefresh);
      res.json({
        matches: data.matches,
        sources: data.sources,
        fetchedAtIso: data.fetchedAtIso,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка агрегатора парсеров',
      });
    }
  });

  app.post('/api/parsers/refresh', async (_req, res) => {
    try {
      const data = await getAggregatedMatches(true);
      res.json({
        matches: data.matches,
        sources: data.sources,
        fetchedAtIso: data.fetchedAtIso,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Не удалось обновить парсеры',
      });
    }
  });

  app.get('/api/matches/stats/:flashscoreId', async (req, res) => {
    const rawId = String(req.params.flashscoreId || '');
    if (!/^[a-zA-Z0-9]{4,16}$/.test(rawId)) {
      res.status(400).json({ error: 'Некорректный идентификатор матча Flashscore' });
      return;
    }
    const stats = await fetchFlashscoreMatchStats(rawId);
    if (!stats) {
      res.status(404).json({ error: 'Статистика по матчу пока недоступна' });
      return;
    }
    res.json({ flashscoreId: rawId, stats });
  });

  app.post('/api/matches/recheck', async (req, res) => {
    try {
      const candidate = (req.body as { match?: FootballMatch } | undefined)?.match;
      if (
        !candidate ||
        typeof candidate.id !== 'string' ||
        !candidate.homeTeam?.name ||
        !candidate.awayTeam?.name ||
        !candidate.live
      ) {
        res.status(400).json({ error: 'Некорректные данные матча для перепроверки' });
        return;
      }
      const updated = await recheckSingleMatch(candidate);
      res.json({ match: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Не удалось выполнить перепроверку счёта',
      });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });

    // Stub @vite/client WebSocket transport so proxied HTTPS previews never fail on port 24678 or SendBeforeConnectError
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) return next();
        const patched = result.code.replace(
          /createConnection:\s*\(\)\s*=>\s*new WebSocket\([^)]+\)/g,
          'createConnection: () => ({ readyState: 1, OPEN: 1, url: window.location.origin, addEventListener() {}, send() {}, close() {} })'
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    app.all('/api/*', (_req, res) => {
      res.status(404).json({ error: 'API route not found' });
    });
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PitchQuant server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
