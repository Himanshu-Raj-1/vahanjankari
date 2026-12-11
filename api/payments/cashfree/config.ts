import type { IncomingMessage, ServerResponse } from 'http';
import { getCashfreePublicConfigPayload } from '../../_config.ts';

interface VercelResponse extends ServerResponse {
  status?: (code: number) => VercelResponse;
  json?: (body: unknown) => void;
}

function sendJson(res: VercelResponse, statusCode: number, payload: unknown): void {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (typeof res.status === 'function') {
    const chained = res.status(statusCode);
    if (typeof chained.json === 'function') {
      chained.json(payload);
      return;
    }
  }
  res.statusCode = statusCode;
  res.end(JSON.stringify(payload));
}

export default function handler(_req: IncomingMessage, res: VercelResponse): void {
  sendJson(res, 200, {
    ok: true,
    ...getCashfreePublicConfigPayload(),
  });
}
