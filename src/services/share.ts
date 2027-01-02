import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import LZString from 'lz-string';
import type { Trip } from '../types/trip';
import { safeHttpUrl, safeImageUrl } from '../utils/urlSafety';

const MAX_SHARE_PAYLOAD_CHARS = 65_536;
const MAX_DECOMPRESSED_CHARS = 262_144;

export function sanitizeUntrustedTripUrls(trip: Trip): Trip {
  return {
    ...trip,
    heroImageUrl: safeImageUrl(trip.heroImageUrl) || '',
    days: Array.isArray(trip.days)
      ? trip.days.map((d) => ({
          ...d,
          imageUrl: safeImageUrl(d.imageUrl) || '',
          slots: Array.isArray(d.slots)
            ? d.slots.map((s) => ({ ...s, website: safeHttpUrl(s.website) }))
            : [],
        }))
      : [],
    culturalEvents: Array.isArray(trip.culturalEvents)
      ? trip.culturalEvents.map((c) => ({ ...c, imageUrl: safeImageUrl(c.imageUrl) }))
      : [],
    highlights: Array.isArray(trip.highlights)
      ? trip.highlights.map((h) => ({ ...h, imageUrl: safeImageUrl(h.imageUrl) || '' }))
      : [],
    missedClassics: Array.isArray(trip.missedClassics)
      ? trip.missedClassics.map((m) => ({ ...m, imageUrl: safeImageUrl(m.imageUrl) }))
      : [],
    checklist: Array.isArray(trip.checklist)
      ? trip.checklist.map((ck) => ({ ...ck, url: safeHttpUrl(ck.url) }))
      : [],
    quickLinks: Array.isArray(trip.quickLinks)
      ? trip.quickLinks
          .map((ql) => ({ ...ql, url: safeHttpUrl(ql.url) || '' }))
          .filter((ql) => Boolean(ql.url))
      : [],
  };
}

export function sanitizeTripForShare(trip: Trip, includePrivateInfo: boolean): Trip {
  const clone: Trip = JSON.parse(JSON.stringify(trip)) as Trip;
  clone.isTemplate = false;
  delete clone.templateBadge;

  // Never bloat URL with base64 data URIs
  if (clone.heroImageUrl?.startsWith('data:')) {
    clone.heroImageUrl = '';
  }
  clone.days = clone.days.map((d) => ({
    ...d,
    imageUrl: d.imageUrl?.startsWith('data:') ? '' : d.imageUrl,
  }));

  if (!includePrivateInfo) {
    delete clone.expenses;
    const baseSafeQuery = new Map<string, string>();
    clone.bases = clone.bases.map((b) => {
      const safeQuery = `${b.name} ${clone.destination}`.trim();
      baseSafeQuery.set(b.id, safeQuery);
      return {
        ...b,
        privateAddress: undefined,
        bookingRef: undefined,
        notes: undefined,
        mapsQuery: safeQuery,
      };
    });
    if (Array.isArray(clone.mapPoints)) {
      clone.mapPoints = clone.mapPoints.map((pt) =>
        pt.type === 'base'
          ? { ...pt, mapsQuery: baseSafeQuery.get(pt.id) || `${pt.name} ${clone.destination}`.trim() }
          : pt,
      );
    }
  }

  return clone;
}

export function encodeTripToUrl(trip: Trip, includePrivateInfo = false): string {
  const sanitized = sanitizeTripForShare(trip, includePrivateInfo);
  const compressed = LZString.compressToEncodedURIComponent(JSON.stringify(sanitized));
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}#share=${compressed}`;
}

export function decodeTripFromHash(hash: string): Trip | null {
  if (!hash || !hash.includes('share=')) return null;
  try {
    const idx = hash.indexOf('share=');
    const payload = hash.slice(idx + 6).split('&')[0];
    if (!payload || payload.length > MAX_SHARE_PAYLOAD_CHARS) return null;
    const json = LZString.decompressFromEncodedURIComponent(payload);
    if (!json || json.length > MAX_DECOMPRESSED_CHARS) return null;
    const parsed = JSON.parse(json) as Partial<Trip>;
    if (!parsed || typeof parsed.title !== 'string' || !Array.isArray(parsed.days)) {
      return null;
    }
    return sanitizeUntrustedTripUrls(parsed as Trip);
  } catch {
    return null;
  }
}

export async function shareTripNative(trip: Trip, url: string, lang: 'fr' | 'en'): Promise<'native' | 'clipboard'> {
  const text =
    lang === 'fr'
      ? `Voici le programme du voyage « ${trip.title} » sur Kora :`
      : `Here is our trip plan “${trip.title}” on Kora:`;

  if (Capacitor.isNativePlatform()) {
    try {
      await Share.share({
        title: trip.title,
        text,
        url,
        dialogTitle: trip.title,
      });
      return 'native';
    } catch {
      // fall through
    }
  }

  if (typeof navigator !== 'undefined' && navigator.share) {
    try {
      await navigator.share({ title: trip.title, text, url });
      return 'native';
    } catch {
      // user may cancel or share unavailable — fallback to clipboard
    }
  }

  await navigator.clipboard.writeText(url);
  return 'clipboard';
}

export function exportTripJson(trip: Trip): void {
  const safeName = trip.title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'trip';
  const blob = new Blob([JSON.stringify(trip, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `kora-${safeName}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function importTripJson(file: File): Promise<Trip> {
  if (file.size > 2 * 1024 * 1024) {
    throw new Error('Trip file too large');
  }
  const text = await file.text();
  const parsed = JSON.parse(text) as Partial<Trip>;
  if (!parsed || typeof parsed.title !== 'string' || !Array.isArray(parsed.days) || !Array.isArray(parsed.bases)) {
    throw new Error('Invalid trip JSON format');
  }
  const now = new Date().toISOString();
  return sanitizeUntrustedTripUrls({
    ...(parsed as Trip),
    id: `trip-${Date.now().toString(36)}`,
    isTemplate: false,
    updatedAt: now,
    createdAt: parsed.createdAt || now,
  });
}
