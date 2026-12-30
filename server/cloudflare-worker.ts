/**
 * Kora Production AI Proxy (Cloudflare Worker)
 *
 * Keeps your Gemini / OpenAI API key strictly server-side so Store users
 * (App Store / Google Play / Web) never have to enter an API key.
 *
 * Deploy:
 *   wrangler secret put GEMINI_API_KEY
 *   wrangler deploy
 */

export interface Env {
  GEMINI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  ALLOWED_ORIGIN?: string;
}

function corsHeaders(origin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const allowedOrigin = env.ALLOWED_ORIGIN || '*';
    const headers = corsHeaders(allowedOrigin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }

    try {
      const body = (await request.json()) as { systemPrompt?: string; prompt?: string };
      if (!body.prompt || body.prompt.length > 16000) {
        return new Response(JSON.stringify({ error: 'Invalid prompt' }), {
          status: 400,
          headers: { ...headers, 'Content-Type': 'application/json' },
        });
      }

      if (env.GEMINI_API_KEY) {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${env.GEMINI_API_KEY}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              system_instruction: { parts: [{ text: body.systemPrompt || '' }] },
              contents: [{ role: 'user', parts: [{ text: body.prompt }] }],
              generationConfig: {
                responseMimeType: 'application/json',
                temperature: 0.7,
                maxOutputTokens: 16384,
              },
            }),
          },
        );
        const data = (await res.json()) as {
          error?: { message?: string };
          candidates?: Array<{
            content?: {
              parts?: Array<{ text?: string; thought?: boolean }>;
            };
          }>;
        };
        if (!res.ok) {
          return new Response(
            JSON.stringify({ error: data.error?.message || `Gemini HTTP ${res.status}` }),
            { status: 502, headers: { ...headers, 'Content-Type': 'application/json' } },
          );
        }
        const parts = data.candidates?.[0]?.content?.parts ?? [];
        const text =
          parts.find((p) => !p.thought && typeof p.text === 'string' && p.text.trim())?.text ??
          parts.map((p) => p.text ?? '').join('');
        return new Response(JSON.stringify({ text }), {
          status: 200,
          headers: { ...headers, 'Content-Type': 'application/json' },
        });
      }

      if (env.OPENAI_API_KEY) {
        const res = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${env.OPENAI_API_KEY}`,
          },
          body: JSON.stringify({
            model: 'gpt-4o-mini',
            temperature: 0.7,
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: body.systemPrompt || '' },
              { role: 'user', content: body.prompt },
            ],
          }),
        });
        const data = (await res.json()) as {
          error?: { message?: string };
          choices?: Array<{ message?: { content?: string } }>;
        };
        if (!res.ok) {
          return new Response(
            JSON.stringify({ error: data.error?.message || `OpenAI HTTP ${res.status}` }),
            { status: 502, headers: { ...headers, 'Content-Type': 'application/json' } },
          );
        }
        const text = data.choices?.[0]?.message?.content || '';
        return new Response(JSON.stringify({ text }), {
          status: 200,
          headers: { ...headers, 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify({ error: 'No AI key configured on worker' }), {
        status: 500,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: err instanceof Error ? err.message : 'Server error' }), {
        status: 500,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }
  },
};
