export type TransportMode = 'car' | 'transit' | 'mixed' | 'walking';
export type TripPace = 'relaxed' | 'balanced' | 'active' | 'mixed';
export type DayPace = 'relaxed' | 'balanced' | 'intense';
export type FoodBudget = 'budget' | 'moderate' | 'gourmet';
export type AIProvider = 'discovery' | 'proxy' | 'gemini' | 'openai';
export type ChecklistCategory = 'booking' | 'transport' | 'packing' | 'other';
export type MapPointType = 'base' | 'stop' | 'backup';

export interface BudgetAssessment {
  status: 'realistic' | 'tight' | 'unrealistic';
  userBudget?: number;
  currency: string;
  travelersCount: number;
  estimatedMinTotal: number;
  excludesFlights?: boolean;
  departureCity?: string;
  outboundTransportMode?: string;
  outboundTransportPerPerson?: number;
  lodgingPerNight?: number;
  foodPerPersonDay?: number;
  localTransportTotal?: number;
  activitiesTotal?: number;
  miscTotal?: number;
  breakdown: string;
  advice: string;
  alternatives?: string[];
}

export interface BaseAccommodation {
  id: string;
  name: string;
  areaLabel: string;
  checkIn: string;
  checkOut: string;
  lat: number;
  lng: number;
  color?: string;
  privateAddress?: string;
  bookingRef?: string;
  notes?: string;
  mapsQuery?: string;
}

export interface ActivitySlot {
  id: string;
  period: string;
  title: string;
  duration?: string;
  bookingBadge?: string;
  description: string;
  mapsQuery?: string;
  phone?: string;
  website?: string;
}

export interface DayMeal {
  id: string;
  type: string;
  name: string;
  description: string;
  price?: string;
  rating?: string;
  mapsQuery?: string;
}

export interface BackupIdea {
  id: string;
  title: string;
  description: string;
  mapsQuery?: string;
}

export interface DayWeather {
  icon: string;
  tempMax: number;
  tempMin: number;
  precipProb: number;
  summary: string;
  isSeasonalAverage?: boolean;
  byBase?: Record<
    string,
    {
      icon: string;
      tempMax: number;
      tempMin: number;
      precipProb: number;
      summary: string;
    }
  >;
}

export interface TripDay {
  id: string;
  date: string;
  shortLabel: string;
  fullLabel: string;
  baseId: string;
  baseName: string;
  title: string;
  dayPace?: DayPace;
  imageUrl?: string;
  imageCaption?: string;
  weather?: DayWeather;
  slots: ActivitySlot[];
  meals: DayMeal[];
  backups: BackupIdea[];
}

export interface Restaurant {
  id: string;
  name: string;
  area: string;
  meal: 'midi' | 'soir' | 'both';
  rating?: string;
  price?: string;
  specialty: string;
  note: string;
  closedDays?: string;
  phone?: string;
  mapsQuery?: string;
}

export interface CulturalEvent {
  id: string;
  when: string;
  where: string;
  title: string;
  description: string;
  imageUrl?: string;
  tag?: string;
}

export interface MapPoint {
  id: string;
  name: string;
  type: MapPointType;
  dayId?: string;
  lat: number;
  lng: number;
  description: string;
  mapsQuery?: string;
  travelTimes?: Record<string, string>;
}

export interface HighlightItem {
  id: string;
  title: string;
  dayLabel: string;
  tag: string;
  duration?: string;
  imageUrl: string;
  description: string;
}

export interface MissedClassic {
  id: string;
  title: string;
  verdict: string;
  imageUrl?: string;
  why: string;
  swap: string;
}

export interface ChecklistItem {
  id: string;
  label: string;
  category: ChecklistCategory;
  done: boolean;
  url?: string;
  phone?: string;
  dueLabel?: string;
}

export interface QuickLink {
  id: string;
  label: string;
  url: string;
  style?: 'primary' | 'default';
}

export interface PracticalTip {
  id: string;
  title: string;
  content: string;
}

export type ExpenseCategory = 'food' | 'lodging' | 'transport' | 'activity' | 'other';

export interface TripExpense {
  id: string;
  amount: number;
  label: string;
  category: ExpenseCategory;
  date: string; // YYYY-MM-DD
  paidBy?: string;
}

export interface Trip {
  id: string;
  title: string;
  destination: string;
  country: string;
  departureCity?: string;
  subtitle: string;
  dateRangeLabel: string;
  startDate: string;
  endDate: string;
  transportMode: TransportMode;
  pace: TripPace;
  optimizeTravelTime?: boolean;
  travelersCount?: number;
  totalBudget?: number;
  foodBudget?: FoodBudget;
  budgetAssessment?: BudgetAssessment;
  expenses?: TripExpense[];
  heroImageUrl: string;
  heroImageCaption?: string;
  bases: BaseAccommodation[];
  days: TripDay[];
  dayRoutes: Record<string, string[]>;
  mapPoints: MapPoint[];
  restaurants: Restaurant[];
  culturalEvents: CulturalEvent[];
  highlights: HighlightItem[];
  missedClassics: MissedClassic[];
  checklist: ChecklistItem[];
  quickLinks: QuickLink[];
  practicalTips: PracticalTip[];
  isTemplate?: boolean;
  templateBadge?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WizardBaseInput {
  id: string;
  name: string;
  areaLabel: string;
  checkIn: string;
  checkOut: string;
  lat?: number;
  lng?: number;
  privateAddress?: string;
  bookingRef?: string;
}

export interface WizardInput {
  destination: string;
  country: string;
  departureCity?: string;
  title: string;
  startDate: string;
  endDate: string;
  transportMode: TransportMode;
  pace: TripPace;
  optimizeTravelTime?: boolean;
  letAiChooseBases?: boolean;
  travelersCount?: number;
  totalBudget?: number;
  foodBudget?: FoodBudget;
  interests: string[];
  notes: string;
  bases: WizardBaseInput[];
  lang: 'fr' | 'en';
}

export interface AISettings {
  provider: AIProvider;
  proxyUrl: string;
  apiKey: string;
  model: string;
  baseUrl: string;
}

export interface GeocodedPlace {
  name: string;
  admin1?: string;
  country?: string;
  countryCode?: string;
  lat: number;
  lng: number;
  displayName: string;
}

export function uid(prefix = 'id'): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}-${Date.now().toString(36).slice(-4)}`;
}
