export interface PhotoResult {
  title: string;
  thumbUrl: string;
  fullUrl: string;
  caption: string;
  credit: string;
  score: number;
}

const SKIP_PATTERN =
  /(logo|icon|flag|map|coat[_\s]?of[_\s]?arms|diagram|chart|stamp|coin|locator|plan\b|svg|pdf|signature|plaque|poster|screenshot|map_|karte|carte_|wappen|blason|selfie|portrait_of|menu_)/i;

const SNAPSHOT_PENALTY =
  /(^(img|dsc|pxl|vid|mvimg|whatsapp|photo|pic|cam)[_\s-]?\d+|iphone|samsung|android|snapshot|panoramio)/i;

const QUALITY_BOOST =
  /(featured|quality|valued|panorama|landscape|sunset|sunrise|aerial|view|coast|cliff|valley|waterfall|beach|mountain|cathedral|palace|temple|square|statue|bridge|harbour|harbor|bay)/i;

export function photoCanonicalKey(photo: Pick<PhotoResult, 'title' | 'thumbUrl'>): string {
  const normTitle = photo.title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  if (normTitle.length >= 6) return normTitle;
  return photo.thumbUrl.split('?')[0].toLowerCase();
}

export async function searchWikimediaPhotos(
  query: string,
  limit = 8,
  excludeKeys?: Set<string>,
): Promise<PhotoResult[]> {
  const clean = query.trim();
  if (!clean) return [];

  const runQuery = async (searchExpr: string, fetchLimit: number): Promise<PhotoResult[]> => {
    const params = new URLSearchParams({
      action: 'query',
      generator: 'search',
      gsrnamespace: '6',
      gsrsearch: searchExpr,
      gsrlimit: String(Math.min(50, Math.max(20, fetchLimit * 3))),
      prop: 'imageinfo',
      iiprop: 'url|size|extmetadata|mime',
      iiurlwidth: '800',
      format: 'json',
      origin: '*',
    });
    const res = await fetch(`https://commons.wikimedia.org/w/api.php?${params.toString()}`, {
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return [];

    const data = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            title: string;
            index?: number;
            imageinfo?: Array<{
              thumburl?: string;
              url?: string;
              width?: number;
              height?: number;
              mime?: string;
              extmetadata?: {
                ImageDescription?: { value?: string };
                Artist?: { value?: string };
                LicenseShortName?: { value?: string };
                Assessments?: { value?: string };
              };
            }>;
          }
        >;
      };
    };

    const pages = Object.values(data.query?.pages ?? {});
    const candidates: PhotoResult[] = [];
    const seenLocal = new Set<string>();

    for (const page of pages) {
      if (SKIP_PATTERN.test(page.title)) continue;
      const info = page.imageinfo?.[0];
      if (!info || !info.mime?.startsWith('image/')) continue;
      if (
        info.mime !== 'image/jpeg' &&
        info.mime !== 'image/png' &&
        info.mime !== 'image/webp'
      ) {
        continue;
      }

      const w = info.width ?? 0;
      const h = info.height ?? 0;
      if (w < 640 || h < 400) continue;
      const ratio = w / h;
      if (ratio < 1.0 || ratio > 2.8) continue;

      const rawThumb = info.thumburl || info.url;
      if (!rawThumb || !/^https?:\/\//i.test(rawThumb)) continue;
      const thumbUrl = rawThumb.split('?')[0];

      const rawTitle = page.title.replace(/^File:/i, '').replace(/\.[^.]+$/, '').replace(/_/g, ' ');
      const key = photoCanonicalKey({ title: rawTitle, thumbUrl });
      if (seenLocal.has(key) || excludeKeys?.has(key) || excludeKeys?.has(thumbUrl)) continue;
      seenLocal.add(key);

      const rawDesc = info.extmetadata?.ImageDescription?.value ?? '';
      const plainDesc = rawDesc.replace(/<[^>]*>/g, '').trim();
      const license = info.extmetadata?.LicenseShortName?.value ?? 'CC / Wikimedia';
      const assessments = (info.extmetadata?.Assessments?.value ?? '').toLowerCase();

      let score = 50 - Math.min(25, page.index ?? 10);
      if (assessments.includes('featured')) score += 45;
      else if (assessments.includes('quality')) score += 30;
      else if (assessments.includes('valued')) score += 20;

      if (w >= 2000 && h >= 1200) score += 16;
      else if (w >= 1400 && h >= 900) score += 8;

      if (ratio >= 1.3 && ratio <= 1.9) score += 10;
      if (QUALITY_BOOST.test(rawTitle)) score += 8;
      if (SNAPSHOT_PENALTY.test(rawTitle)) score -= 22;

      candidates.push({
        title: rawTitle,
        thumbUrl,
        fullUrl: (info.url || thumbUrl).split('?')[0],
        caption: (plainDesc || rawTitle).slice(0, 140),
        credit: `Wikimedia Commons (${license})`,
        score,
      });
    }

    return candidates.sort((a, b) => b.score - a.score).slice(0, fetchLimit);
  };

  try {
    const primary = await runQuery(`${clean} filetype:bitmap`, limit);
    if (primary.length > 0) return primary;
    // Retry without filetype:bitmap or with fewer words if overly specific
    const words = clean.split(/\s+/);
    const broader = words.length > 3 ? words.slice(0, 3).join(' ') : clean;
    return await runQuery(broader, limit);
  } catch {
    return [];
  }
}

export async function findBestPhoto(
  query: string,
  fallbackQuery?: string,
  excludeKeys?: Set<string>,
): Promise<PhotoResult | null> {
  const register = (p: PhotoResult) => {
    excludeKeys?.add(p.thumbUrl);
    excludeKeys?.add(photoCanonicalKey(p));
    return p;
  };
  const primary = await searchWikimediaPhotos(query, 6, excludeKeys);
  if (primary.length > 0) return register(primary[0]);
  const words = query.trim().split(/\s+/);
  if (words.length > 2) {
    const shorter = await searchWikimediaPhotos(words.slice(0, 2).join(' '), 6, excludeKeys);
    if (shorter.length > 0) return register(shorter[0]);
  }
  if (fallbackQuery) {
    const secondary = await searchWikimediaPhotos(fallbackQuery, 10, excludeKeys);
    if (secondary.length > 0) return register(secondary[0]);
  }
  return null;
}
