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

export async function searchWikimediaPhotos(
  query: string,
  limit = 8,
  excludeUrls?: Set<string>,
): Promise<PhotoResult[]> {
  const clean = query.trim();
  if (!clean) return [];

  try {
    const params = new URLSearchParams({
      action: 'query',
      generator: 'search',
      gsrnamespace: '6',
      gsrsearch: `${clean} filetype:bitmap`,
      gsrlimit: String(Math.min(30, Math.max(16, limit * 3))),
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
      // Favor crisp landscape framing (4:3 to 21:9), reject tall vertical portraits
      if (ratio < 1.0 || ratio > 2.8) continue;

      const rawThumb = info.thumburl || info.url;
      if (!rawThumb || !/^https?:\/\//i.test(rawThumb)) continue;
      const thumbUrl = rawThumb.split('?')[0];
      if (excludeUrls?.has(thumbUrl)) continue;

      const rawTitle = page.title.replace(/^File:/i, '').replace(/\.[^.]+$/, '').replace(/_/g, ' ');
      const rawDesc = info.extmetadata?.ImageDescription?.value ?? '';
      const plainDesc = rawDesc.replace(/<[^>]*>/g, '').trim();
      const license = info.extmetadata?.LicenseShortName?.value ?? 'CC / Wikimedia';
      const assessments = (info.extmetadata?.Assessments?.value ?? '').toLowerCase();

      // Quality scoring: reward Wikimedia Featured/Quality/Valued images & high-res DSLR framing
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

    return candidates
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  } catch {
    return [];
  }
}

export async function findBestPhoto(
  query: string,
  fallbackQuery?: string,
  excludeUrls?: Set<string>,
): Promise<PhotoResult | null> {
  const primary = await searchWikimediaPhotos(query, 6, excludeUrls);
  if (primary.length > 0) {
    excludeUrls?.add(primary[0].thumbUrl);
    return primary[0];
  }
  const words = query.trim().split(/\s+/);
  if (words.length > 2) {
    const shorter = await searchWikimediaPhotos(words.slice(0, 2).join(' '), 6, excludeUrls);
    if (shorter.length > 0) {
      excludeUrls?.add(shorter[0].thumbUrl);
      return shorter[0];
    }
  }
  if (fallbackQuery) {
    const secondary = await searchWikimediaPhotos(fallbackQuery, 8, excludeUrls);
    if (secondary.length > 0) {
      excludeUrls?.add(secondary[0].thumbUrl);
      return secondary[0];
    }
  }
  return null;
}
