# Publier Kora sur l'App Store & Google Play

Cette application est construite avec **React + Vite + PWA + Capacitor 9** : un seul code source alimente la version Web, la PWA installable et les binaires natifs iOS et Android.

## 1. Personnaliser la marque (1 seul endroit)

- Modifiez `src/config/brand.ts` (`appName`, `appId`, `tagline`, `defaultAiProxyUrl`).
- Modifiez `capacitor.config.ts` (`appId`, `appName`).
- Remplacez `public/favicon.svg`, `public/apple-touch-icon.png`, `public/pwa-192x192.png` et `public/pwa-512x512.png`.

## 2. Brancher l'IA côté serveur (obligatoire pour un lancement grand public)

Déployez `server/cloudflare-worker.ts` (voir `server/README.md`) puis compilez avec :

```bash
VITE_AI_API_URL="https://votre-proxy.workers.dev" npm run build
```

Les utilisateurs pourront aussi continuer à utiliser le **mode Découverte live gratuit (sans clé API)** qui interroge Open-Meteo, Wikipédia et Wikimedia Commons.

## 3. Générer les apps iOS & Android avec Capacitor

```bash
npm install @capacitor/ios @capacitor/android
npx cap add ios
npx cap add android
npm run cap:sync
```

### Android (Google Play)
```bash
npm run cap:android   # Ouvre Android Studio → Build → Generate Signed App Bundle (.aab)
```
- Compte **Google Play Console** (~25 \$ en une fois).
- Préparez la fiche Store : icône 512×512, captures mobile, politique de confidentialité publique.

### iOS (Apple App Store)
```bash
npm run cap:ios       # Requiert un Mac avec Xcode → Product → Archive → Distribute App
```
- Compte **Apple Developer Program** (99 \$/an).
- Complétez le questionnaire *App Privacy* (par défaut Kora stocke les voyages localement sans compte ni tracking).

## 4. Avant la soumission aux Stores (checklist rapide)

- [ ] Publier une page **Politique de confidentialité** & **Conditions d'utilisation** (obligatoire Apple & Google).
- [ ] Vérifier le quota / rate-limiting du proxy IA si vous payez la clé Gemini/OpenAI.
- [ ] Prévoir des captures d'écran propres sur iPhone (6,7") et Android à partir des modèles Madère / Islande / Japon.
- [ ] Tester hors ligne (mode avion) après première ouverture : la PWA et le cache workbox gardent les données.
