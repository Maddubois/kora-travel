# Kora — Proxy IA Serverless

Pour publier **Kora** sur l'App Store / Google Play sans jamais exposer votre clé API côté client (ni demander aux utilisateurs de saisir leur propre clé), déployez `cloudflare-worker.ts` sur **Cloudflare Workers** (offre gratuite suffisante pour démarrer).

## Déploiement rapide

```bash
npm install -g wrangler
wrangler login
wrangler secret put GEMINI_API_KEY   # ou OPENAI_API_KEY
wrangler deploy server/cloudflare-worker.ts --name kora-ai-proxy
```

Ensuite, renseignez l'URL retournée (`https://kora-ai-proxy.<compte>.workers.dev`) :
- soit à la compilation via `VITE_AI_API_URL=https://... npm run build`,
- soit dans l'écran **Paramètres & IA → Proxy serveur** de l'application.

> Pensez à définir `ALLOWED_ORIGIN` et à ajouter un rate-limiting (Cloudflare Turnstile / WAF) avant un lancement public à grande échelle.
