import type { Trip } from '../types/trip';

function escapeIcs(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function foldLine(line: string): string {
  if (line.length <= 75) return line;
  const parts: string[] = [];
  let i = 0;
  while (i < line.length) {
    const chunk = i === 0 ? line.slice(i, i + 75) : ` ${line.slice(i, i + 74)}`;
    parts.push(chunk);
    i += i === 0 ? 75 : 74;
  }
  return parts.join('\r\n');
}

function toIcsDate(iso: string): string {
  return iso.replace(/-/g, '');
}

function addOneDayIso(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function periodToTimes(period: string): { start: string; end: string } {
  const p = period.toLowerCase();
  if (p.includes('matin') || p.includes('morning')) return { start: '093000', end: '120000' };
  if (p.includes('midi') || p.includes('lunch') || p.includes('noon')) return { start: '123000', end: '140000' };
  if (p.includes('fin') || p.includes('late') || p.includes('coucher') || p.includes('sunset')) {
    return { start: '173000', end: '193000' };
  }
  if (p.includes('soir') || p.includes('evening') || p.includes('night')) return { start: '200000', end: '220000' };
  return { start: '143000', end: '170000' };
}

function utcStamp(): string {
  return new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
}

export function buildTripIcs(trip: Trip, lang: 'fr' | 'en' = 'fr'): string {
  const stamp = utcStamp();
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Kora Travel//Itinerary//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcs(trip.title)}`,
  ];

  // 1. Accommodation stays (all-day events)
  for (const base of trip.bases) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(base.checkIn)) continue;
    const endIso =
      /^\d{4}-\d{2}-\d{2}$/.test(base.checkOut) && base.checkOut > base.checkIn
        ? base.checkOut
        : addOneDayIso(base.checkIn);
    const descParts: string[] = [];
    if (base.bookingRef) descParts.push(`Ref: ${base.bookingRef}`);
    if (base.privateAddress) descParts.push(base.privateAddress);
    if (base.areaLabel) descParts.push(base.areaLabel);

    lines.push(
      'BEGIN:VEVENT',
      `UID:${escapeIcs(trip.id)}-${escapeIcs(base.id)}@kora.travel`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${toIcsDate(base.checkIn)}`,
      `DTEND;VALUE=DATE:${toIcsDate(endIso)}`,
      `SUMMARY:${escapeIcs(`🏡 ${lang === 'fr' ? 'Logement' : 'Stay'}: ${base.name}`)}`,
      ...(base.privateAddress || base.areaLabel
        ? [`LOCATION:${escapeIcs(base.privateAddress || `${base.name}, ${base.areaLabel}`)}`]
        : []),
      ...(descParts.length > 0 ? [`DESCRIPTION:${escapeIcs(descParts.join('\n'))}`] : []),
      'END:VEVENT',
    );
  }

  // 2. Daily activities (floating local time so they stay in destination local time)
  for (const day of trip.days) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day.date)) continue;
    const dateCompact = toIcsDate(day.date);
    for (const slot of day.slots) {
      const { start, end } = periodToTimes(slot.period);
      const descParts = [slot.description];
      if (slot.bookingBadge) descParts.push(`⚠️ ${slot.bookingBadge}`);
      if (slot.website) descParts.push(slot.website);

      lines.push(
        'BEGIN:VEVENT',
        `UID:${escapeIcs(trip.id)}-${escapeIcs(slot.id)}@kora.travel`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${dateCompact}T${start}`,
        `DTEND:${dateCompact}T${end}`,
        `SUMMARY:${escapeIcs(slot.title)}`,
        `LOCATION:${escapeIcs(slot.mapsQuery || `${slot.title}, ${trip.destination}`)}`,
        ...(descParts.filter(Boolean).length > 0
          ? [`DESCRIPTION:${escapeIcs(descParts.filter(Boolean).join('\n'))}`]
          : []),
        'END:VEVENT',
      );
    }
  }

  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

export function exportTripIcs(trip: Trip, lang: 'fr' | 'en' = 'fr'): void {
  const ics = buildTripIcs(trip, lang);
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const slug = trip.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'voyage';
  const a = document.createElement('a');
  a.href = url;
  a.download = `kora-${slug}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
