# Kora — Compagnon de voyage générique

Application **Web, PWA et Mobile (iOS & Android via Capacitor 9)** permettant de créer, personnaliser et partager des carnets de voyage jour par jour pour **n'importe quelle destination**.

## Fonctionnalités v1

- **Multi-voyages hors ligne** (stockage local + import/export JSON).
- **3 modèles complets prêts à explorer** : *Madère — Nature & Océan*, *Islande — Côte Sud & Snæfellsnes*, *Kyoto & Alpes Japonaises*.
- **Double moteur de création** :
  - **Découverte live (0 clé API)** : géocodage Open-Meteo, météo live ou moyenne saisonnière, lieux réels Wikipédia GeoSearch & photos Wikimedia Commons.
  - **Générateur IA intégré** : compatible proxy serveur (`server/cloudflare-worker.ts`), clé Google Gemini ou API compatible OpenAI.
- **Éditeur complet** : ajout/édition/suppression/réordonnancement de journées, activités, repas, plans B, restaurants, culture, incontournables, classiques non inclus, points GPS et checklist.
- **Carte interactive Leaflet** : 3 fonds de carte gratuits sans clé (*Relief & routes Esri*, *OpenStreetMap*, *Satellite*), tracés journaliers, matrice des temps de route multi-bases.
- **Partage respectueux de la vie privée** : lien autonome compressé (`lz-string` dans le hash URL) qui retire automatiquement les adresses exactes et numéros de réservation par défaut + partage natif Capacitor.
- **Bilingue FR / EN**, thème clair / sombre, impression / PDF propre.

## Démarrage local

```bash
npm install
npm run dev
```

## Build & déploiement

```bash
npm run build         # Production Web/PWA dans dist/
npm run deploy:gh-pages
```

Voir [`STORE_PUBLISHING.md`](./STORE_PUBLISHING.md) pour la publication App Store et Google Play.
