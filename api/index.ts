import type { IncomingMessage, ServerResponse } from 'http';
import app from '../server.ts';

// Allow up to 60s for upstream Way2API (20s) / KwikAPI (25s) / Neon cold-start queries on Vercel
export const maxDuration = 60;

// Disable automatic Vercel body parsing so Express handles JSON and raw Cashfree webhook HMAC bodies identically to local/Cloud Run
export const config = {
  api: {
    bodyParser: false,
  },
};

export default function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };

    res.once('finish', finish);
    res.once('close', finish);

    try {
      app(req as unknown as Parameters<typeof app>[0], res as unknown as Parameters<typeof app>[1]);
    } catch (err) {
      console.error('[Vercel /api/index] Unhandled invocation error:', err);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(
          JSON.stringify({
            ok: false,
            error: 'API_INVOCATION_ERROR',
            message: err instanceof Error ? err.message : 'Unexpected server error.',
          }),
        );
      }
      finish();
    }
  });
}

