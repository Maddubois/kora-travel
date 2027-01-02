/**
 * Local travel survival info (currency, offline-cached exchange rate, emergency numbers,
 * tipping rules, and offline essential survival phrases with pronunciation).
 */

export interface SurvivalPhrase {
  fr: string;
  en: string;
  local: string;
  phonetic?: string;
}

export interface LocalSurvivalInfo {
  currencyCode: string;
  currencySymbol: string;
  fallbackRateFromEur: number; // 1 EUR = X local currency
  emergencyPolice: string;
  emergencyMedical: string;
  tippingFr: string;
  tippingEn: string;
  localLangNameFr: string;
  localLangNameEn: string;
  speechLang: string;
  phrases: SurvivalPhrase[];
}

const PHRASES_PT: SurvivalPhrase[] = [
  { fr: 'Bonjour / Merci', en: 'Hello / Thank you', local: 'Olá / Obrigado(a)', phonetic: 'o-la / o-bri-ga-dou' },
  { fr: 'L’addition, s’il vous plaît', en: 'The bill, please', local: 'A conta, por favor', phonetic: 'a kon-ta, pour fa-vor' },
  { fr: 'Où sont les toilettes ?', en: 'Where are the restrooms?', local: 'Onde fica a casa de banho?', phonetic: 'on-dé fi-ka a ka-za dé ba-nyou' },
  { fr: 'Je suis allergique à…', en: 'I am allergic to…', local: 'Sou alérgico(a) a…', phonetic: 'so a-lèr-ji-kou a' },
  { fr: 'Pouvez-vous m’aider ?', en: 'Can you help me?', local: 'Pode ajudar-me, por favor?', phonetic: 'po-dé a-jou-dar-mé' },
  { fr: 'C’était délicieux !', en: 'It was delicious!', local: 'Estava delicioso!', phonetic: 'esh-ta-va dé-li-sio-zou' },
];

const PHRASES_JA: SurvivalPhrase[] = [
  { fr: 'Bonjour / Excusez-moi', en: 'Hello / Excuse me', local: 'こんにちは / すみません', phonetic: 'Konnichiwa / Sumimasen' },
  { fr: 'Merci beaucoup', en: 'Thank you very much', local: 'ありがとうございます', phonetic: 'Arigatō gozaimasu' },
  { fr: 'L’addition, s’il vous plaît', en: 'The bill, please', local: 'お会計お願いします', phonetic: 'O-kaikei onegaishimasu' },
  { fr: 'Où sont les toilettes ?', en: 'Where are the restrooms?', local: 'トイレはどこですか？', phonetic: 'Toire wa doko desu ka?' },
  { fr: 'J’ai une allergie alimentaire', en: 'I have a food allergy', local: '食物アレルギーがあります', phonetic: 'Shokumotsu arerugī ga arimasu' },
  { fr: 'Pouvez-vous m’aider ?', en: 'Can you help me?', local: '助けていただけますか？', phonetic: 'Tasukete itadakemasu ka?' },
];

const PHRASES_AR: SurvivalPhrase[] = [
  { fr: 'Bonjour / Merci', en: 'Hello / Thank you', local: 'السلام عليكم / شكراً', phonetic: 'Salam alaykum / Shukran' },
  { fr: 'L’addition, s’il vous plaît', en: 'The bill, please', local: 'الحساب من فضلك', phonetic: 'Al-hisab min fadlak' },
  { fr: 'Combien ça coûte ?', en: 'How much is it?', local: 'بشحال هادا؟', phonetic: 'Bshhal hada?' },
  { fr: 'Où sont les toilettes ?', en: 'Where are the restrooms?', local: 'فين الطواليط؟', phonetic: 'Fin t-twalit?' },
  { fr: 'Pouvez-vous m’aider ?', en: 'Can you help me?', local: 'واش تقدر تعاونّي؟', phonetic: 'Wash teqder ta’awenni?' },
  { fr: 'Non merci', en: 'No thank you', local: 'لا شكراً', phonetic: 'La shukran' },
];

const PHRASES_EL: SurvivalPhrase[] = [
  { fr: 'Bonjour / Merci', en: 'Hello / Thank you', local: 'Καλημέρα / Ευχαριστώ', phonetic: 'Kaliméra / Efcharistó' },
  { fr: 'L’addition, s’il vous plaît', en: 'The bill, please', local: 'Τον λογαριασμό, παρακαλώ', phonetic: 'Ton logariasmó, parakaló' },
  { fr: 'Où sont les toilettes ?', en: 'Where are the restrooms?', local: 'Πού είναι η τουαλέτα;', phonetic: 'Pou íne i toualéta?' },
  { fr: 'Je suis allergique à…', en: 'I am allergic to…', local: 'Έχω αλλεργία σε…', phonetic: 'Écho allergía se…' },
  { fr: 'Pouvez-vous m’aider ?', en: 'Can you help me?', local: 'Μπορείτε να με βοηθήσετε;', phonetic: 'Boríte na me voithísete?' },
  { fr: 'C’est délicieux !', en: 'It is delicious!', local: 'Είναι πεντανόστιμο!', phonetic: 'Íne pentanóstimo!' },
];

const PHRASES_IT: SurvivalPhrase[] = [
  { fr: 'Bonjour / Merci', en: 'Hello / Thank you', local: 'Buongiorno / Grazie', phonetic: 'bwon-jor-no / grat-sié' },
  { fr: 'L’addition, s’il vous plaît', en: 'The bill, please', local: 'Il conto, per favore', phonetic: 'il kon-to, pèr fa-vo-ré' },
  { fr: 'Où sont les toilettes ?', en: 'Where are the restrooms?', local: 'Dov’è il bagno?', phonetic: 'do-vè il ba-nyo' },
  { fr: 'Je suis allergique à…', en: 'I am allergic to…', local: 'Sono allergico(a) a…', phonetic: 'so-no al-lèr-ji-ko a' },
  { fr: 'Pouvez-vous m’aider ?', en: 'Can you help me?', local: 'Può aiutarmi, per favore?', phonetic: 'pwo a-you-tar-mi' },
  { fr: 'C’était délicieux !', en: 'It was delicious!', local: 'Era delizioso!', phonetic: 'é-ra dé-lit-sio-zo' },
];

const PHRASES_ES: SurvivalPhrase[] = [
  { fr: 'Bonjour / Merci', en: 'Hello / Thank you', local: '¡Hola! / Gracias', phonetic: 'o-la / gra-sias' },
  { fr: 'L’addition, s’il vous plaît', en: 'The bill, please', local: 'La cuenta, por favor', phonetic: 'la kwen-ta, por fa-vor' },
  { fr: 'Où sont les toilettes ?', en: 'Where are the restrooms?', local: '¿Dónde está el baño?', phonetic: 'don-dé ès-ta èl ba-nyo' },
  { fr: 'Je suis allergique à…', en: 'I am allergic to…', local: 'Soy alérgico(a) a…', phonetic: 'soï a-lèr-hi-ko a' },
  { fr: 'Pouvez-vous m’aider ?', en: 'Can you help me?', local: '¿Me puede ayudar, por favor?', phonetic: 'mé pwé-dé a-you-dar' },
  { fr: 'C’était délicieux !', en: 'It was delicious!', local: '¡Estaba delicioso!', phonetic: 'ès-ta-ba dé-li-sio-so' },
];

const PHRASES_EN: SurvivalPhrase[] = [
  { fr: 'L’addition, s’il vous plaît', en: 'Check, please', local: 'Could we have the bill, please?' },
  { fr: 'Où sont les toilettes ?', en: 'Restrooms', local: 'Excuse me, where are the restrooms?' },
  { fr: 'Je suis allergique à…', en: 'Food allergy', local: 'I have a food allergy to…' },
  { fr: 'Pouvez-vous m’aider ?', en: 'Need help', local: 'Excuse me, could you help me?' },
  { fr: 'Pouvez-vous appeler un taxi ?', en: 'Call a taxi', local: 'Could you please call us a taxi?' },
  { fr: 'À quelle heure part le dernier bus ?', en: 'Last bus', local: 'What time is the last bus back?' },
];

const PHRASES_TH: SurvivalPhrase[] = [
  { fr: 'Bonjour / Merci', en: 'Hello / Thank you', local: 'สวัสดี / ขอบคุณ', phonetic: 'Sawasdee / Khop khun (khrap/kha)' },
  { fr: 'L’addition, s’il vous plaît', en: 'The bill, please', local: 'เช็คบิลด้วย', phonetic: 'Check bin duay' },
  { fr: 'Pas trop épicé, s’il vous plaît', en: 'Not too spicy, please', local: 'ไม่เผ็ดมาก', phonetic: 'Mai phet mak' },
  { fr: 'Où sont les toilettes ?', en: 'Where are the restrooms?', local: 'ห้องน้ำอยู่ที่ไหน?', phonetic: 'Hong nam yu tee nai?' },
  { fr: 'Combien ça coûte ?', en: 'How much is it?', local: 'เท่าไหร่?', phonetic: 'Tao rai?' },
  { fr: 'Pouvez-vous m’aider ?', en: 'Can you help me?', local: 'ช่วยด้วยได้ไหม?', phonetic: 'Chuay duay dai mai?' },
];

const COUNTRY_PROFILES: Array<{ match: RegExp; info: LocalSurvivalInfo }> = [
  {
    match: /mad[eè]re|madeira|portugal|lisbon|porto|algarve|a[çc]ores/i,
    info: {
      currencyCode: 'EUR',
      currencySymbol: '€',
      fallbackRateFromEur: 1,
      emergencyPolice: '112',
      emergencyMedical: '112',
      tippingFr: 'Service inclus — laisser 5–10 % ou arrondir si très satisfait.',
      tippingEn: 'Service included — leave 5–10% or round up if very happy.',
      localLangNameFr: 'Portugais',
      localLangNameEn: 'Portuguese',
      speechLang: 'pt-PT',
      phrases: PHRASES_PT,
    },
  },
  {
    match: /japon|japan|tokyo|kyoto|osaka/i,
    info: {
      currencyCode: 'JPY',
      currencySymbol: '¥',
      fallbackRateFromEur: 165,
      emergencyPolice: '110',
      emergencyMedical: '119',
      tippingFr: 'Pas de pourboire (peut être mal perçu).',
      tippingEn: 'No tipping (can be considered impolite).',
      localLangNameFr: 'Japonais',
      localLangNameEn: 'Japanese',
      speechLang: 'ja-JP',
      phrases: PHRASES_JA,
    },
  },
  {
    match: /maroc|morocco|marrakech|f[eè]s|casablanca|agadir/i,
    info: {
      currencyCode: 'MAD',
      currencySymbol: 'MAD',
      fallbackRateFromEur: 10.8,
      emergencyPolice: '19',
      emergencyMedical: '15',
      tippingFr: '5–10 % au resto, quelques dirhams pour guides/bagages.',
      tippingEn: '5–10% at restaurants, small coins for guides/porters.',
      localLangNameFr: 'Arabe / Darija',
      localLangNameEn: 'Arabic / Darija',
      speechLang: 'ar-MA',
      phrases: PHRASES_AR,
    },
  },
  {
    match: /gr[eè]ce|greece|cr[eè]te|crete|ath[eè]nes|athens|santorin|cyclades/i,
    info: {
      currencyCode: 'EUR',
      currencySymbol: '€',
      fallbackRateFromEur: 1,
      emergencyPolice: '112',
      emergencyMedical: '112',
      tippingFr: '5–10 % en espèces dans les tavernes apprécié.',
      tippingEn: '5–10% cash tip appreciated in tavernas.',
      localLangNameFr: 'Grec',
      localLangNameEn: 'Greek',
      speechLang: 'el-GR',
      phrases: PHRASES_EL,
    },
  },
  {
    match: /italie|italy|rome|florence|venise|sicile|sardaigne|dolomites|amalfi/i,
    info: {
      currencyCode: 'EUR',
      currencySymbol: '€',
      fallbackRateFromEur: 1,
      emergencyPolice: '112',
      emergencyMedical: '112',
      tippingFr: 'Couvert (« coperto ») inclus — arrondir de quelques euros si excellent.',
      tippingEn: 'Cover charge ("coperto") included — round up a few euros if great.',
      localLangNameFr: 'Italien',
      localLangNameEn: 'Italian',
      speechLang: 'it-IT',
      phrases: PHRASES_IT,
    },
  },
  {
    match: /espagne|spain|andalousie|barcelone|madrid|canaries|tenerife|majorque|minorque/i,
    info: {
      currencyCode: 'EUR',
      currencySymbol: '€',
      fallbackRateFromEur: 1,
      emergencyPolice: '112',
      emergencyMedical: '112',
      tippingFr: 'Facultatif (5–10 % dans les bons restaurants).',
      tippingEn: 'Optional (5–10% at sit-down restaurants).',
      localLangNameFr: 'Espagnol',
      localLangNameEn: 'Spanish',
      speechLang: 'es-ES',
      phrases: PHRASES_ES,
    },
  },
  {
    match: /royaume-uni|uk|united kingdom|[eé]cosse|scotland|londres|london|england|wales/i,
    info: {
      currencyCode: 'GBP',
      currencySymbol: '£',
      fallbackRateFromEur: 0.85,
      emergencyPolice: '999',
      emergencyMedical: '999',
      tippingFr: '10–12,5 % si le service n’est pas déjà inclus sur l’addition.',
      tippingEn: '10–12.5% if service charge is not already included.',
      localLangNameFr: 'Anglais',
      localLangNameEn: 'English',
      speechLang: 'en-GB',
      phrases: PHRASES_EN,
    },
  },
  {
    match: /suisse|switzerland|gen[eè]ve|zurich/i,
    info: {
      currencyCode: 'CHF',
      currencySymbol: 'CHF',
      fallbackRateFromEur: 0.94,
      emergencyPolice: '117',
      emergencyMedical: '144',
      tippingFr: 'Service inclus — arrondir de 5 % si très satisfait.',
      tippingEn: 'Service included — round up ~5% for great service.',
      localLangNameFr: 'Anglais / Allemand',
      localLangNameEn: 'English / German',
      speechLang: 'en-GB',
      phrases: PHRASES_EN,
    },
  },
  {
    match: /[eé]tats-unis|usa|united states|new york|california|florida/i,
    info: {
      currencyCode: 'USD',
      currencySymbol: '$',
      fallbackRateFromEur: 1.08,
      emergencyPolice: '911',
      emergencyMedical: '911',
      tippingFr: '15–20 % quasi obligatoire au restaurant (hors taxes).',
      tippingEn: '15–20% standard at restaurants (pre-tax).',
      localLangNameFr: 'Anglais',
      localLangNameEn: 'English',
      speechLang: 'en-US',
      phrases: PHRASES_EN,
    },
  },
  {
    match: /canada|qu[eé]bec|montr[eé]al|vancouver/i,
    info: {
      currencyCode: 'CAD',
      currencySymbol: 'CA$',
      fallbackRateFromEur: 1.48,
      emergencyPolice: '911',
      emergencyMedical: '911',
      tippingFr: '15–18 % au restaurant (hors taxes).',
      tippingEn: '15–18% at restaurants (pre-tax).',
      localLangNameFr: 'Anglais',
      localLangNameEn: 'English',
      speechLang: 'en-CA',
      phrases: PHRASES_EN,
    },
  },
  {
    match: /islande|iceland|reykjavik/i,
    info: {
      currencyCode: 'ISK',
      currencySymbol: 'kr',
      fallbackRateFromEur: 149,
      emergencyPolice: '112',
      emergencyMedical: '112',
      tippingFr: 'Pas de pourboire nécessaire (service inclus).',
      tippingEn: 'No tipping expected (service included).',
      localLangNameFr: 'Anglais / Islandais',
      localLangNameEn: 'English / Icelandic',
      speechLang: 'en-GB',
      phrases: PHRASES_EN,
    },
  },
  {
    match: /tha[ïi]lande|thailand|bangkok|chiang mai/i,
    info: {
      currencyCode: 'THB',
      currencySymbol: '฿',
      fallbackRateFromEur: 37,
      emergencyPolice: '191',
      emergencyMedical: '1669',
      tippingFr: 'Facultatif (20–50 THB ou arrondir dans les petits restos).',
      tippingEn: 'Optional (20–50 THB or round up at local spots).',
      localLangNameFr: 'Thaï',
      localLangNameEn: 'Thai',
      speechLang: 'th-TH',
      phrases: PHRASES_TH,
    },
  },
  {
    match: /norv[eè]ge|norway|oslo|lofoten/i,
    info: {
      currencyCode: 'NOK',
      currencySymbol: 'kr',
      fallbackRateFromEur: 11.6,
      emergencyPolice: '112',
      emergencyMedical: '113',
      tippingFr: 'Service inclus (arrondir 5–10 % si excellent).',
      tippingEn: 'Service included (round up 5–10% if great).',
      localLangNameFr: 'Anglais / Norvégien',
      localLangNameEn: 'English / Norwegian',
      speechLang: 'en-GB',
      phrases: PHRASES_EN,
    },
  },
];

const DEFAULT_EU_PROFILE: LocalSurvivalInfo = {
  currencyCode: 'EUR',
  currencySymbol: '€',
  fallbackRateFromEur: 1,
  emergencyPolice: '112',
  emergencyMedical: '112',
  tippingFr: 'Service inclus — laisser 5–10 % ou arrondir si très satisfait.',
  tippingEn: 'Service included — leave 5–10% or round up if very happy.',
  localLangNameFr: 'Anglais',
  localLangNameEn: 'English',
  speechLang: 'en-GB',
  phrases: PHRASES_EN,
};

export function getLocalSurvivalInfo(destination: string, country?: string): LocalSurvivalInfo {
  const hay = `${destination} ${country || ''}`;
  const found = COUNTRY_PROFILES.find((p) => p.match.test(hay));
  return found ? found.info : DEFAULT_EU_PROFILE;
}

const RATE_CACHE_KEY = 'kora_fx_cache_v1';

export async function fetchEurRate(currencyCode: string, fallback: number): Promise<number> {
  if (currencyCode === 'EUR') return 1;
  try {
    const cachedRaw = localStorage.getItem(RATE_CACHE_KEY);
    if (cachedRaw) {
      const cached = JSON.parse(cachedRaw) as Record<string, { rate: number; ts: number }>;
      const hit = cached[currencyCode];
      if (hit && Date.now() - hit.ts < 24 * 60 * 60 * 1000 && Number.isFinite(hit.rate)) {
        return hit.rate;
      }
    }
  } catch {
    // ignore cache error
  }

  try {
    const res = await fetch(
      `https://api.frankfurter.app/latest?from=EUR&to=${encodeURIComponent(currencyCode)}`,
      { signal: AbortSignal.timeout(4500) },
    );
    if (!res.ok) return fallback;
    const data = (await res.json()) as { rates?: Record<string, number> };
    const rate = data.rates?.[currencyCode];
    if (typeof rate === 'number' && Number.isFinite(rate) && rate > 0) {
      try {
        const prev = JSON.parse(localStorage.getItem(RATE_CACHE_KEY) || '{}') as Record<string, { rate: number; ts: number }>;
        prev[currencyCode] = { rate, ts: Date.now() };
        localStorage.setItem(RATE_CACHE_KEY, JSON.stringify(prev));
      } catch {
        // ignore storage quota
      }
      return rate;
    }
  } catch {
    // offline or currency unsupported by ECB (e.g. MAD) -> use fallback
  }
  return fallback;
}
