export interface PhotoResult {
  title: string;
  thumbUrl: string;
  fullUrl: string;
  caption: string;
  credit: string;
}

const SKIP_PATTERN = /(logo|icon|flag|map|coat[_\s]?of[_\s]?arms|diagram|chart|stamp|coin|locator|plan\b|svg|pdf|signature|plaque|poster)/i;

export async function searchWikimediaPhotos(query: string, limit = 8): Promise<PhotoResult[]> {
  const clean = query.trim();
  if (!clean) return [];

  try {
    const params = new URLSearchParams({
      action: 'query',
      generator: 'search',
      gsrnamespace: '6',
      gsrsearch: `${clean} filetype:bitmap`,
      gsrlimit: String(Math.min(20, limit * 2)),
      prop: 'imageinfo',
      iiprop: 'url|size|extmetadata|mime',
      iiurlwidth: '1000',
      format: 'json',
      origin: '*',
    });
    const res = await fetch(`https://commons.wikimedia.org/w/api.php?${params.toString()}`);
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
              };
            }>;
          }
        >;
      };
    };

    const pages = Object.values(data.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    const results: PhotoResult[] = [];

    for (const page of pages) {
      if (SKIP_PATTERN.test(page.title)) continue;
      const info = page.imageinfo?.[0];
      if (!info || !info.mime?.startsWith('image/')) continue;
      if (info.mime === 'image/svg+xml' || info.mime === 'image/tiff') continue;

      const w = info.width ?? 0;
      const h = info.height ?? 0;
      if (w < 600 || h < 380) continue;
      // Prefer landscape or balanced photos over very tall narrow strips
      if (h > w * 1.15) continue;

      const rawThumb = info.thumburl || info.url;
      if (!rawThumb) continue;
      const thumbUrl = rawThumb.split('?')[0];

      const rawTitle = page.title.replace(/^File:/i, '').replace(/\.[^.]+$/, '').replace(/_/g, ' ');
      const rawDesc = info.extmetadata?.ImageDescription?.value ?? '';
      const plainDesc = rawDesc.replace(/<[^>]*>/g, '').trim();
      const license = info.extmetadata?.LicenseShortName?.value ?? 'CC / Wikimedia';

      results.push({
        title: rawTitle,
        thumbUrl,
        fullUrl: (info.url || thumbUrl).split('?')[0],
        caption: (plainDesc || rawTitle).slice(0, 140),
        credit: `Wikimedia Commons (${license})`,
      });

      if (results.length >= limit) break;
    }

    return results;
  } catch {
    return [];
  }
}

export async function findBestPhoto(query: string, fallbackQuery?: string): Promise<PhotoResult | null> {
  const primary = await searchWikimediaPhotos(query, 4);
  if (primary.length > 0) return primary[0];
  const words = query.trim().split(/\s+/);
  if (words.length > 2) {
    const shorter = await searchWikimediaPhotos(words.slice(0, 2).join(' '), 4);
    if (shorter.length > 0) return shorter[0];
  }
  if (fallbackQuery) {
    const secondary = await searchWikimediaPhotos(fallbackQuery, 4);
    if (secondary.length > 0) return secondary[0];
  }
  return null;
}
