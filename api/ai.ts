import type { IncomingMessage, ServerResponse } from 'node:http';

const DEFAULT_DAILY_LIMIT = 15;
const WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_PROMPT_CHARS = 18000;

// Per-instance IP quota bucket (resets every 24h; bounded to prevent memory exhaustion)
const MAX_BUCKETS = 2000;
const ipBuckets = new Map<string, { count: number; resetAt: number }>();

function getAllowedOrigin(origin: string | undefined, host: string | undefined): string | null {
  // Never emit Access-Control-Allow-Origin: * when Origin header is absent
  if (!origin) return null;
  const clean = origin.toLowerCase();
  const vercelUrl = process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL.toLowerCase()}` : null;

  // Strictly allow only same host, this project's Vercel deployments, GitHub Pages, Capacitor WebViews, and local dev
  if (
    (host && (clean === `https://${host.toLowerCase()}` || clean === `http://${host.toLowerCase()}`)) ||
    (vercelUrl && clean === vercelUrl) ||
    clean === 'https://kora-travel.vercel.app' ||
    /^https:\/\/kora-travel(-[a-z0-9-]+)?\.vercel\.app$/.test(clean) ||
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
  // Prefer Vercel edge-set non-spoofable headers before falling back to socket address
  const vercelIp = req.headers['x-vercel-forwarded-for'];
  if (typeof vercelIp === 'string' && vercelIp.trim()) {
    return vercelIp.split(',')[0].trim();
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

  // Prune expired buckets if map grows large
  if (ipBuckets.size >= MAX_BUCKETS) {
    for (const [k, v] of ipBuckets.entries()) {
      if (now > v.resetAt) ipBuckets.delete(k);
    }
    if (ipBuckets.size >= MAX_BUCKETS) {
      const oldestKey = ipBuckets.keys().next().value;
      if (oldestKey) ipBuckets.delete(oldestKey);
    }
  }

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

const MAX_BODY_BYTES = 64 * 1024;

function refundRateLimit(ip: string): void {
  const existing = ipBuckets.get(ip);
  if (existing && existing.count > 0) {
    existing.count -= 1;
  }
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const existing = (req as IncomingMessage & { body?: unknown }).body;
  if (existing && typeof existing === 'object') {
    if (Buffer.byteLength(JSON.stringify(existing), 'utf8') > MAX_BODY_BYTES) {
      throw new Error('Request body too large');
    }
    return existing as Record<string, unknown>;
  }
  if (typeof existing === 'string' && existing.trim()) {
    if (Buffer.byteLength(existing, 'utf8') > MAX_BODY_BYTES) {
      throw new Error('Request body too large');
    }
    return JSON.parse(existing) as Record<string, unknown>;
  }
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new Error('Request body too large');
    }
    chunks.push(buf);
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
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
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
      { error: 'AI service is temporarily unavailable.' },
      corsOrigin,
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    const isTooLarge = err instanceof Error && err.message.includes('too large');
    return sendJson(
      res,
      isTooLarge ? 413 : 400,
      { error: isTooLarge ? 'Request body too large' : 'Invalid JSON body' },
      corsOrigin,
    );
  }

  const systemPrompt = typeof body.systemPrompt === 'string' ? body.systemPrompt : '';
  const prompt = typeof body.prompt === 'string' ? body.prompt : '';
  const tier = body.tier === 'expert' ? 'expert' : 'eco';

  if (!prompt.trim() || prompt.length > MAX_PROMPT_CHARS || systemPrompt.length > MAX_PROMPT_CHARS) {
    return sendJson(res, 400, { error: 'Invalid or oversized prompt' }, corsOrigin);
  }

  // Enforce per-IP daily safety cap only after validating payload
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

  const ecoModel = (process.env.GEMINI_MODEL_ECO || process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
  const expertModel = (process.env.GEMINI_MODEL_EXPERT || 'gemini-3.8-flash').trim();
  const modelsToTry = tier === 'expert' && expertModel !== ecoModel ? [expertModel, ecoModel] : [ecoModel];

  const callGemini = async (model: string, timeoutMs: number) => {
    const upstream = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        signal: AbortSignal.timeout(timeoutMs),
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
    const rawText = await upstream.text();
    let data: {
      error?: { message?: string };
      candidates?: Array<{
        content?: {
          parts?: Array<{ text?: string; thought?: boolean }>;
        };
      }>;
    } = {};
    try {
      data = rawText ? (JSON.parse(rawText) as typeof data) : {};
    } catch {
      return { ok: false as const, status: upstream.status };
    }
    if (!upstream.ok) {
      return { ok: false as const, status: upstream.status };
    }
    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const text =
      parts.find((p) => !p.thought && typeof p.text === 'string' && p.text.trim())?.text ??
      parts.map((p) => p.text ?? '').join('');
    if (!text.trim()) {
      return { ok: false as const, status: 502 };
    }
    return { ok: true as const, text, model };
  };

  try {
    let lastStatus = 502;
    for (let i = 0; i < modelsToTry.length; i++) {
      const m = modelsToTry[i];
      const timeoutMs = i === 0 && modelsToTry.length > 1 ? 35_000 : 48_000;
      try {
        const result = await callGemini(m, timeoutMs);
        if (result.ok) {
          return sendJson(res, 200, { text: result.text, model: result.model }, corsOrigin);
        }
        lastStatus = result.status;
      } catch {
        lastStatus = 504;
      }
    }
    if (lastStatus >= 500 || lastStatus === 404 || lastStatus === 429) {
      refundRateLimit(ip);
    }
    return sendJson(
      res,
      lastStatus === 504 ? 504 : 502,
      { error: lastStatus === 504 ? 'AI request timed out. Please retry.' : 'AI provider temporarily unavailable.' },
      corsOrigin,
    );
  } catch {
    refundRateLimit(ip);
    return sendJson(res, 502, { error: 'AI service error. Please retry.' }, corsOrigin);
  }
}
