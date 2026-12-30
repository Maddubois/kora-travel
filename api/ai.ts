import type { IncomingMessage, ServerResponse } from 'node:http';

const DEFAULT_DAILY_LIMIT = 15;
const WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_PROMPT_CHARS = 18000;

// Per-instance IP quota bucket (resets every 24h; add Upstash Redis later for multi-region scale)
const ipBuckets = new Map<string, { count: number; resetAt: number }>();

function getAllowedOrigin(origin: string | undefined, host: string | undefined): string | null {
  if (!origin) return '*';
  const clean = origin.toLowerCase();

  // Always allow same host, Vercel previews, GitHub Pages, Capacitor native WebViews, and local dev
  if (
    (host && (clean === `https://${host.toLowerCase()}` || clean === `http://${host.toLowerCase()}`)) ||
    /^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(clean) ||
    clean === 'https://maddubois.github.io' ||
    clean === 'capacitor://localhost' ||
    clean === 'https://localhost' ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(clean)
  ) {
    return origin;
  }

  const extra = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (extra.includes(clean)) return origin;

  return null;
}

function getClientIp(req: IncomingMessage): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function checkRateLimit(ip: string): { allowed: boolean; remaining: number; limit: number } {
  const limit = Math.max(1, Number(process.env.AI_DAILY_LIMIT || DEFAULT_DAILY_LIMIT));
  const now = Date.now();
  const existing = ipBuckets.get(ip);

  if (!existing || now > existing.resetAt) {
    ipBuckets.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return { allowed: true, remaining: limit - 1, limit };
  }

  if (existing.count >= limit) {
    return { allowed: false, remaining: 0, limit };
  }

  existing.count += 1;
  return { allowed: true, remaining: Math.max(0, limit - existing.count), limit };
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const existing = (req as IncomingMessage & { body?: unknown }).body;
  if (existing && typeof existing === 'object') {
    return existing as Record<string, unknown>;
  }
  if (typeof existing === 'string' && existing.trim()) {
    return JSON.parse(existing) as Record<string, unknown>;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

function sendJson(res: ServerResponse, status: number, payload: unknown, corsOrigin: string | null) {
  if (corsOrigin) {
    res.setHeader('Access-Control-Allow-Origin', corsOrigin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.statusCode = status;
  res.end(JSON.stringify(payload));
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
  const host = typeof req.headers.host === 'string' ? req.headers.host : undefined;
  const corsOrigin = getAllowedOrigin(origin, host);

  if (origin && !corsOrigin) {
    return sendJson(res, 403, { error: 'Origin not allowed' }, null);
  }

  if (req.method === 'OPTIONS') {
    if (corsOrigin) {
      res.setHeader('Access-Control-Allow-Origin', corsOrigin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.statusCode = 204;
    res.end();
    return;
  }

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const dailyLimit = Math.max(1, Number(process.env.AI_DAILY_LIMIT || DEFAULT_DAILY_LIMIT));

  // Health & auto-discovery endpoint
  if (req.method === 'GET') {
    return sendJson(
      res,
      200,
      { ok: true, configured: Boolean(apiKey), dailyLimit },
      corsOrigin,
    );
  }

  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' }, corsOrigin);
  }

  if (!apiKey) {
    return sendJson(
      res,
      503,
      { error: 'GEMINI_API_KEY is not configured on the server yet.' },
      corsOrigin,
    );
  }

  // Enforce per-IP daily safety cap
  const ip = getClientIp(req);
  const quota = checkRateLimit(ip);
  res.setHeader('X-RateLimit-Limit', String(quota.limit));
  res.setHeader('X-RateLimit-Remaining', String(quota.remaining));

  if (!quota.allowed) {
    return sendJson(
      res,
      429,
      {
        error: `Limite quotidienne atteinte (${quota.limit} générations/jour par appareil). Réessayez demain.`,
      },
      corsOrigin,
    );
  }

  try {
    const body = await readJsonBody(req);
    const systemPrompt = typeof body.systemPrompt === 'string' ? body.systemPrompt : '';
    const prompt = typeof body.prompt === 'string' ? body.prompt : '';

    if (!prompt.trim() || prompt.length > MAX_PROMPT_CHARS || systemPrompt.length > MAX_PROMPT_CHARS) {
      return sendJson(res, 400, { error: 'Invalid or oversized prompt' }, corsOrigin);
    }

    const model = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
    const upstream = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.7,
            maxOutputTokens: 16384,
          },
        }),
      },
    );

    const data = (await upstream.json()) as {
      error?: { message?: string };
      candidates?: Array<{
        content?: {
          parts?: Array<{ text?: string; thought?: boolean }>;
        };
      }>;
    };

    if (!upstream.ok) {
      return sendJson(
        res,
        502,
        { error: data.error?.message || `Gemini HTTP ${upstream.status}` },
        corsOrigin,
      );
    }

    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const text =
      parts.find((p) => !p.thought && typeof p.text === 'string' && p.text.trim())?.text ??
      parts.map((p) => p.text ?? '').join('');

    if (!text.trim()) {
      return sendJson(res, 502, { error: 'Empty response from Gemini' }, corsOrigin);
    }

    return sendJson(res, 200, { text }, corsOrigin);
  } catch (err) {
    return sendJson(
      res,
      500,
      { error: err instanceof Error ? err.message : 'Server error' },
      corsOrigin,
    );
  }
}
