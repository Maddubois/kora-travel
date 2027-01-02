import type { Trip } from '../types/trip';
import { estimateSegmentMinutes, formatDurationMinutes } from './geocoding';

export interface CoherenceIssue {
  id: string;
  severity: 'warning' | 'info';
  title: string;
  detail: string;
  aiFixPrompt: string;
}

const WEEKDAY_FR = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const WEEKDAY_EN = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

export function analyzeTripCoherence(trip: Trip, lang: 'fr' | 'en' = 'fr'): CoherenceIssue[] {
  const issues: CoherenceIssue[] = [];
  const ptMap = new Map(trip.mapPoints.map((p) => [p.id, p]));

  // 1. Check base date continuity (gaps or overlaps between consecutive stays)
  if (trip.bases.length > 1) {
    const sortedBases = [...trip.bases].sort((a, b) => a.checkIn.localeCompare(b.checkIn));
    for (let i = 0; i < sortedBases.length - 1; i++) {
      const cur = sortedBases[i];
      const next = sortedBases[i + 1];
      if (cur.checkOut && next.checkIn && cur.checkOut !== next.checkIn) {
        const isGap = cur.checkOut < next.checkIn;
        issues.push({
          id: `base-gap-${i}`,
          severity: 'warning',
          title:
            lang === 'fr'
              ? isGap
                ? `Nuit sans logement entre ${cur.name} et ${next.name}`
                : `Chevauchement de logements entre ${cur.name} et ${next.name}`
              : isGap
                ? `Unbooked night gap between ${cur.name} and ${next.name}`
                : `Overlapping stays between ${cur.name} and ${next.name}`,
          detail:
            lang === 'fr'
              ? `${cur.name} finit le ${cur.checkOut} et ${next.name} commence le ${next.checkIn}.`
              : `${cur.name} ends ${cur.checkOut} while ${next.name} starts ${next.checkIn}.`,
          aiFixPrompt:
            lang === 'fr'
              ? `Vérifie les transitions entre ${cur.name} et ${next.name} et ajuste le programme pour que les changements de logement soient fluides.`
              : `Check the transition between ${cur.name} and ${next.name} and make the stay handover seamless.`,
        });
      }
    }
  }

  // 2. Check daily travel times, pace overload, empty days, duplicate activities & closed restaurants
  const seenSlots = new Map<string, string>();
  const restByNormName = new Map(
    trip.restaurants.map((r) => [r.name.trim().toLowerCase(), r]),
  );

  for (const day of trip.days) {
    // 2a. Travel time check
    const routeIds = trip.dayRoutes[day.id] ?? [];
    if (routeIds.length >= 2) {
      let mins = 0;
      for (let i = 0; i < routeIds.length - 1; i++) {
        const a = ptMap.get(routeIds[i]);
        const b = ptMap.get(routeIds[i + 1]);
        if (a && b) {
          mins += estimateSegmentMinutes(a.lat, a.lng, b.lat, b.lng, trip.transportMode);
        }
      }
      if (mins >= 120) {
        const dur = formatDurationMinutes(mins, lang);
        issues.push({
          id: `route-${day.id}`,
          severity: 'warning',
          title:
            lang === 'fr'
              ? `${day.shortLabel} : temps de trajet élevé (~${dur})`
              : `${day.shortLabel}: high estimated travel time (~${dur})`,
          detail:
            lang === 'fr'
              ? `Cette journée cumule ~${dur} de déplacement autour de ${day.baseName}.`
              : `This day accumulates ~${dur} of travel around ${day.baseName}.`,
          aiFixPrompt:
            lang === 'fr'
              ? `Réduis les temps de trajet sur ${day.shortLabel} (${day.title}) en regroupant les visites plus près de ${day.baseName}.`
              : `Reduce travel time on ${day.shortLabel} (${day.title}) by clustering stops closer to ${day.baseName}.`,
        });
      }
    }

    // 2b. Empty day or overloaded relaxed day
    if (day.slots.length === 0) {
      issues.push({
        id: `empty-${day.id}`,
        severity: 'info',
        title:
          lang === 'fr'
            ? `${day.shortLabel} n’a aucune activité planifiée`
            : `${day.shortLabel} has no planned activities`,
        detail:
          lang === 'fr'
            ? `Ajoute une balade ou laisse-la libre si c’est volontaire.`
            : `Add an activity or keep it free if intentional.`,
        aiFixPrompt:
          lang === 'fr'
            ? `Propose 2 belles activités locales autour de ${day.baseName} pour ${day.shortLabel}.`
            : `Suggest 2 great local activities around ${day.baseName} for ${day.shortLabel}.`,
      });
    } else if (day.dayPace === 'relaxed' && day.slots.length >= 4) {
      issues.push({
        id: `overload-${day.id}`,
        severity: 'warning',
        title:
          lang === 'fr'
            ? `${day.shortLabel} est marquée « Tranquille » mais contient ${day.slots.length} activités`
            : `${day.shortLabel} is marked "Relaxed" but has ${day.slots.length} activities`,
        detail:
          lang === 'fr'
            ? `Risque de rythme trop chargé pour une journée de récupération.`
            : `May feel too packed for a recovery day.`,
        aiFixPrompt:
          lang === 'fr'
            ? `Allège ${day.shortLabel} (${day.title}) à 2 activités tranquilles maximum.`
            : `Lighten ${day.shortLabel} (${day.title}) to at most 2 relaxed activities.`,
      });
    }

    // 2c. Duplicate activity titles across days
    for (const slot of day.slots) {
      const key = slot.title.trim().toLowerCase();
      if (key.length < 5) continue;
      const prevDay = seenSlots.get(key);
      if (prevDay && prevDay !== day.shortLabel) {
        issues.push({
          id: `dup-${day.id}-${slot.id}`,
          severity: 'warning',
          title:
            lang === 'fr'
              ? `Activité en double : « ${slot.title} »`
              : `Duplicate activity: "${slot.title}"`,
          detail:
            lang === 'fr'
              ? `Présente à la fois sur ${prevDay} et sur ${day.shortLabel}.`
              : `Scheduled on both ${prevDay} and ${day.shortLabel}.`,
          aiFixPrompt:
            lang === 'fr'
              ? `Remplace le doublon « ${slot.title} » sur ${day.shortLabel} par une autre découverte locale proche de ${day.baseName}.`
              : `Replace the duplicate "${slot.title}" on ${day.shortLabel} with another local stop near ${day.baseName}.`,
        });
      } else {
        seenSlots.set(key, day.shortLabel);
      }
    }

    // 2d. Closed restaurant day conflict
    if (day.date && /^\d{4}-\d{2}-\d{2}$/.test(day.date)) {
      const dObj = new Date(`${day.date}T12:00:00Z`);
      const wd = dObj.getUTCDay();
      if (Number.isInteger(wd) && wd >= 0 && wd <= 6 && dObj.toISOString().slice(0, 10) === day.date) {
        const frDay = WEEKDAY_FR[wd];
        const enDay = WEEKDAY_EN[wd];
        const frStem = frDay.slice(0, 3);
        const enStem = enDay.slice(0, 3);
        const dayRegex = new RegExp(`\\b(${frDay}|${enDay}|${frStem}\\.?|${enStem}\\.?)\\b`, 'i');
        for (const meal of day.meals) {
          const rest = restByNormName.get(meal.name.trim().toLowerCase());
          const closed = rest?.closedDays ?? '';
          if (closed && dayRegex.test(closed)) {
            issues.push({
              id: `closed-${day.id}-${meal.id}`,
              severity: 'warning',
              title:
                lang === 'fr'
                  ? `${meal.name} est potentiellement fermé le ${frDay} (${day.shortLabel})`
                  : `${meal.name} may be closed on ${enDay} (${day.shortLabel})`,
              detail:
                lang === 'fr'
                  ? `Jours de fermeture indiqués : ${rest?.closedDays}.`
                  : `Listed closed days: ${rest?.closedDays}.`,
              aiFixPrompt:
                lang === 'fr'
                  ? `Remplace le restaurant « ${meal.name} » sur ${day.shortLabel} par une autre bonne table ouverte le ${frDay}.`
                  : `Replace restaurant "${meal.name}" on ${day.shortLabel} with another authentic spot open on ${enDay}.`,
            });
          }
        }
      }
    }
  }

  // 3. Budget completeness & shortfall checks
  const ba = trip.budgetAssessment;
  if (ba) {
    if (ba.excludesFlights === true && !(ba.outboundTransportPerPerson && ba.outboundTransportPerPerson > 0)) {
      const dep = ba.departureCity || trip.departureCity || (lang === 'fr' ? 'Paris, France' : 'London, UK');
      issues.push({
        id: 'budget-missing-outbound',
        severity: 'warning',
        title:
          lang === 'fr'
            ? `Budget estimé sans transport depuis chez vous`
            : `Budget estimated without round-trip transport from home`,
        detail:
          lang === 'fr'
            ? `Les vols / trains A/R depuis ${dep} ne sont pas inclus dans les ${ba.estimatedMinTotal} € estimés.`
            : `Round-trip flights/train from ${dep} are missing from the €${ba.estimatedMinTotal} estimate.`,
        aiFixPrompt:
          lang === 'fr'
            ? `Recalcule le budget complet de A à Z en incluant le transport aller-retour depuis ${dep} (vols/train + bagages), les logements, repas, transports sur place, activités et transferts/eSIM.`
            : `Recalculate the complete A-to-Z budget including round-trip transport from ${dep}, lodging, meals, local transport, activities, and extras.`,
      });
    } else if (trip.totalBudget && trip.totalBudget > 0 && ba.estimatedMinTotal > trip.totalBudget) {
      const deficit = ba.estimatedMinTotal - trip.totalBudget;
      issues.push({
        id: 'budget-shortfall',
        severity: 'warning',
        title:
          lang === 'fr'
            ? `Budget total dépassé d’environ ${deficit} €`
            : `All-in budget exceeded by about €${deficit}`,
        detail:
          lang === 'fr'
            ? `Estimé tout compris : ${ba.estimatedMinTotal} € contre ${trip.totalBudget} € visés. Réduis la durée ou ajuste les prestations.`
            : `Estimated all-in: €${ba.estimatedMinTotal} vs €${trip.totalBudget} target. Shorten duration or adjust stays/meals.`,
        aiFixPrompt:
          lang === 'fr'
            ? `Adapte le voyage et propose des arbitrages réalistes (hébergements, repas, transports ou durée) pour se rapprocher d’un budget complet de ${trip.totalBudget} € tout compris.`
            : `Adjust the itinerary and suggest realistic trade-offs (stays, meals, transit, or duration) to get closer to an all-in budget of €${trip.totalBudget}.`,
      });
    }

    if (ba.estimatedMinTotal > 0 && ba.localTransportTotal && ba.localTransportTotal > ba.estimatedMinTotal * 0.45) {
      issues.push({
        id: 'budget-transport-high',
        severity: 'info',
        title:
          lang === 'fr'
            ? `Budget transports sur place élevé (${ba.localTransportTotal} €)`
            : `High local transport estimate (€${ba.localTransportTotal})`,
        detail:
          lang === 'fr'
            ? `Il représente plus de 45 % du budget total — vérifie la location/trains/essence dans le simulateur.`
            : `Exceeds 45% of total budget — double check rental/trains/fuel in the budget simulator.`,
        aiFixPrompt:
          lang === 'fr'
            ? `Recalcule le budget complet A à Z de façon réaliste, notamment les transports sur place selon les trajets réels.`
            : `Recalculate the complete A-to-Z budget realistically, especially local transport based on actual distances.`,
      });
    }
  }

  return issues.slice(0, 6);
}
