"use client";
import { create } from "zustand";
import type { Section } from "./nav";

export type Lang = "en" | "km";

const EN = {
  tagline: "Think Beyond the Chart.",
  topNote: "XAUUSD · analysis and decision support · no automatic execution",
  signIn: "Sign in", signOut: "Sign out", menu: "Menu", back: "← Back to AROM TRADE", lang: "ខ្មែរ",
  footer: "AURUM ENGINE is an analysis and education tool. It does not place trades. Signals can be wrong. Not financial advice.",
  dashIntro: "Gold (XAUUSD) analysis and decision support: BUY, SELL, WAIT or DATA_UNAVAILABLE, with the evidence behind it.",
  planned: "Planned", notLive: "Not live yet", phase: "Phase",
  yourPlan: "Your plan", noAuthCfg: "Sign-in is not configured on this server (missing Supabase settings).",
  checking: "Checking your session…", signInToSee: "Sign in with your AROM TRADE account to see your plan.",
  loadingPlan: "Loading your plan…", analysesToday: "AI analyses today", backtestsToday: "Backtests today",
  history: "Signal history", days: "days", strategyLab: "Strategy Lab", included: "Included", eliteUltra: "Elite and Ultra",
  compare: "Compare plans →",
  system: "System", online: "Online", degraded: "Degraded", offline: "Offline", checkingS: "Checking",
  database: "database", notBuilt: "Not built yet (shown so nothing here is mistaken for live analysis):",
  market: "XAUUSD market", price: "Price", lastClose: "last closed {tf} candle", marketOpen: "Market open", marketClosed: "Market closed",
  sessions: "Sessions", noSession: "none", source: "Source", derived: "Derived from XAUT and shifted to spot. Not a broker quote.",
  spread: "Spread", spreadNA: "Unavailable: no broker bid / ask feed is connected yet.",
  dataQuality: "Data quality", readyYes: "Ready for analysis", readyNo: "Not ready for analysis",
  tf: "Timeframe", status: "Status", freshness: "Freshness", lastCandle: "Last candle (closed)", lag: "Age",
  signInMarket: "Sign in to see live market data.", noPrice: "No verified price right now. AURUM shows none rather than a guess.",
  updated: "Updated", builtFrom: "built from {tf}",
  settings: "Settings", settingsIntro: "Your plan comes from your AROM TRADE account and is checked on the server.",
  loginTitle: "Sign in", loginIntro: "Use your AROM TRADE account. There is no separate AURUM account.",
  email: "Email", password: "Password", signingIn: "Signing in…",
  // Phase 3
  analysisOnly: "Market structure analysis only. No BUY / SELL signal, entry, stop or target is produced.",
  mtfTitle: "Multi-timeframe structure", trend: "Trend", external: "External", internal: "Internal", regime: "Regime",
  volatility: "Volatility", lastBreak: "Last break", noBreak: "No break yet", alignment: "Alignment", htfBias: "Higher TF bias",
  ltfBias: "Lower TF bias", missingTf: "Not enough data", pdZone: "Premium / discount", eq: "Equilibrium", range: "Dealing range",
  notAvailable: "Not available", layers: "Layers", ema: "EMA 20/50/200", fvg: "FVG", ob: "Order blocks", breakers: "Breakers",
  liqLevels: "Liquidity", structure: "BOS / CHoCH", chartNote: "Closed candles only. Zones start at the candle that formed them; a zone stops where a candle closed through it.",
  indicators: "Indicators", activeFvg: "Active FVGs", activeOb: "Active order blocks", recentSweeps: "Recent sweeps",
  loading: "Loading…", dataStatus: "Data status", refLevels: "Reference levels", swingLevels: "Untouched swing liquidity",
  equalHL: "Equal highs / lows", sweeps: "Sweeps", level: "Level", side: "Side", when: "When", none: "None",
  sweepNote: "A sweep is a reversal candidate, never a signal. Confirmed = a candle closed back inside within 3 candles.",
  buySide: "Buy-side (above)", sellSide: "Sell-side (below)", distance: "Distance", forming: "forming",
  signInAnalysis: "Sign in to see the analysis.",
  mtfNote: "Trend per timeframe from external (5/5) structure. Timeframes are never forced to agree.",
};
type Dict = typeof EN;

const KM: Dict = {
  tagline: "គិតឲ្យហួសពីក្រាហ្វ។",
  topNote: "XAUUSD · ការវិភាគ និងជំនួយការសម្រេចចិត្ត · មិនបើក trade ដោយស្វ័យប្រវត្តិ",
  signIn: "ចូលគណនី", signOut: "ចាកចេញ", menu: "ម៉ឺនុយ", back: "← ត្រឡប់ទៅ AROM TRADE", lang: "English",
  footer: "AURUM ENGINE ជាឧបករណ៍វិភាគ និងអប់រំ។ វាមិនបើក trade ជំនួសអ្នកទេ។ សញ្ញាអាចខុស។ មិនមែនជាដំបូន្មានហិរញ្ញវត្ថុទេ។",
  dashIntro: "ការវិភាគមាស (XAUUSD) និងជំនួយការសម្រេចចិត្ត៖ BUY, SELL, WAIT ឬ DATA_UNAVAILABLE ព្រមទាំងភស្តុតាងនៅពីក្រោយ។",
  planned: "គម្រោង", notLive: "មិនទាន់ដំណើរការ", phase: "ដំណាក់កាល",
  yourPlan: "គម្រោងរបស់អ្នក", noAuthCfg: "Server នេះមិនទាន់កំណត់ការចូលគណនីទេ (ខ្វះការកំណត់ Supabase)។",
  checking: "កំពុងពិនិត្យគណនី…", signInToSee: "ចូលដោយគណនី AROM TRADE របស់អ្នក ដើម្បីមើលគម្រោង។",
  loadingPlan: "កំពុងទាញគម្រោង…", analysesToday: "ការវិភាគ AI ថ្ងៃនេះ", backtestsToday: "Backtest ថ្ងៃនេះ",
  history: "ប្រវត្តិសញ្ញា", days: "ថ្ងៃ", strategyLab: "Strategy Lab", included: "មាន", eliteUltra: "Elite និង Ultra",
  compare: "ប្រៀបធៀបគម្រោង →",
  system: "ប្រព័ន្ធ", online: "ដំណើរការ", degraded: "មានបញ្ហាខ្លះ", offline: "មិនដំណើរការ", checkingS: "កំពុងពិនិត្យ",
  database: "database", notBuilt: "មិនទាន់សាងសង់ (បង្ហាញដើម្បីកុំឲ្យច្រឡំថាជាការវិភាគផ្ទាល់)៖",
  market: "ទីផ្សារ XAUUSD", price: "តម្លៃ", lastClose: "ទៀន {tf} ចុងក្រោយដែលបានបិទ", marketOpen: "ទីផ្សារបើក", marketClosed: "ទីផ្សារបិទ",
  sessions: "Session", noSession: "គ្មាន", source: "ប្រភព", derived: "គណនាពី XAUT ហើយកែតម្រូវទៅតម្លៃ spot។ មិនមែនតម្លៃពី broker ទេ។",
  spread: "Spread", spreadNA: "មិនមាន៖ មិនទាន់ភ្ជាប់ទិន្នន័យ bid / ask ពី broker ទេ។",
  dataQuality: "គុណភាពទិន្នន័យ", readyYes: "រួចរាល់សម្រាប់ការវិភាគ", readyNo: "មិនទាន់រួចរាល់សម្រាប់ការវិភាគ",
  tf: "Timeframe", status: "ស្ថានភាព", freshness: "ភាពថ្មី", lastCandle: "ទៀនចុងក្រោយ (បានបិទ)", lag: "អាយុ",
  signInMarket: "ចូលគណនី ដើម្បីមើលទិន្នន័យទីផ្សារផ្ទាល់។", noPrice: "ឥឡូវគ្មានតម្លៃដែលបានផ្ទៀងផ្ទាត់ទេ។ AURUM មិនបង្ហាញតម្លៃទាយទេ។",
  updated: "ធ្វើបច្ចុប្បន្នភាព", builtFrom: "បង្កើតពី {tf}",
  settings: "ការកំណត់", settingsIntro: "គម្រោងរបស់អ្នកមកពីគណនី AROM TRADE ហើយត្រូវបានពិនិត្យនៅលើ server។",
  loginTitle: "ចូលគណនី", loginIntro: "ប្រើគណនី AROM TRADE របស់អ្នក។ មិនមានគណនី AURUM ដាច់ដោយឡែកទេ។",
  email: "អ៊ីមែល", password: "ពាក្យសម្ងាត់", signingIn: "កំពុងចូល…",
  analysisOnly: "នេះគ្រាន់តែជាការវិភាគរចនាសម្ព័ន្ធទីផ្សារ។ មិនមានសញ្ញា BUY / SELL, entry, stop ឬ target ទេ។",
  mtfTitle: "រចនាសម្ព័ន្ធតាម timeframe", trend: "និន្នាការ", external: "ធំ (External)", internal: "តូច (Internal)", regime: "ស្ថានភាពទីផ្សារ",
  volatility: "ភាពប្រែប្រួល", lastBreak: "Break ចុងក្រោយ", noBreak: "មិនទាន់មាន break", alignment: "ភាពស្របគ្នា", htfBias: "ទិស TF ធំ",
  ltfBias: "ទិស TF តូច", missingTf: "ទិន្នន័យមិនគ្រប់", pdZone: "Premium / discount", eq: "Equilibrium", range: "Dealing range",
  notAvailable: "មិនមាន", layers: "ស្រទាប់", ema: "EMA 20/50/200", fvg: "FVG", ob: "Order block", breakers: "Breaker",
  liqLevels: "Liquidity", structure: "BOS / CHoCH", chartNote: "បង្ហាញតែទៀនដែលបានបិទ។ តំបន់ចាប់ផ្តើមពីទៀនដែលបង្កើតវា ហើយបញ្ចប់ពេលមានទៀនបិទឆ្លងកាត់វា។",
  indicators: "Indicator", activeFvg: "FVG សកម្ម", activeOb: "Order block សកម្ម", recentSweeps: "Sweep ថ្មីៗ",
  loading: "កំពុងទាញ…", dataStatus: "ស្ថានភាពទិន្នន័យ", refLevels: "កម្រិតយោង", swingLevels: "Swing liquidity មិនទាន់ប៉ះ",
  equalHL: "Equal high / low", sweeps: "Sweep", level: "កម្រិត", side: "ខាង", when: "ពេល", none: "គ្មាន",
  sweepNote: "Sweep គ្រាន់តែជាឱកាសបង្វិលទិស មិនមែនជាសញ្ញាទេ។ Confirmed = មានទៀនបិទត្រឡប់ចូលវិញក្នុង 3 ទៀន។",
  buySide: "Buy-side (ខាងលើ)", sellSide: "Sell-side (ខាងក្រោម)", distance: "ចម្ងាយ", forming: "កំពុងបង្កើត",
  signInAnalysis: "ចូលគណនី ដើម្បីមើលការវិភាគ។",
  mtfNote: "និន្នាការ timeframe នីមួយៗ គិតពីរចនាសម្ព័ន្ធធំ (5/5)។ យើងមិនបង្ខំឲ្យ timeframe ទាំងអស់ស្របគ្នាទេ។",
};

export const DICTS: Record<Lang, Dict> = { en: EN, km: KM };
export type Key = keyof Dict;

// Section texts (label stays the product name in both languages where traders use the English term)
export const SECTION_KM: Record<string, { label: string; summary: string; planned: string[] }> = {
  "": { label: "ផ្ទាំងគ្រប់គ្រង", summary: "ទិន្នន័យទីផ្សារ XAUUSD រចនាសម្ព័ន្ធតាម timeframe គណនី គម្រោង និងស្ថានភាពប្រព័ន្ធរបស់អ្នក។",
        planned: ["ស្ថានភាពម៉ាស៊ីន សកម្មភាព agent និងការសម្រេចចុងក្រោយ (ដំណាក់កាល 4)", "សញ្ញាសកម្ម ព័ត៌មាន និងលទ្ធផលសញ្ញា (ដំណាក់កាល 5)"] },
  engine: { label: "AI Engine", summary: "Agent ទាំង 9 វិភាគមាស ហើយ agent មេសម្រេច BUY, SELL, WAIT ឬ DATA_UNAVAILABLE។",
            planned: ["ស្ថានភាព agent នីមួយៗ", "ដំណើរការវិភាគ", "ការរកឃើញ ភស្តុតាងគាំទ្រ និងភស្តុតាងផ្ទុយ", "ការសម្រេចចុងក្រោយ និងប្រវត្តិ"] },
  signals: { label: "មជ្ឈមណ្ឌលសញ្ញា", summary: "សញ្ញាទាំងអស់ជាមួយវដ្តជីវិតពេញលេញ ចាប់ពី PENDING ដល់ TP / SL / EXPIRED។",
             planned: ["សញ្ញាសកម្ម និងប្រវត្តិ", "តម្រង BUY / SELL / WAIT", "ព័ត៌មានលម្អិត និងភស្តុតាង", "លទ្ធផលដែលមើលឃើញច្បាស់"] },
  analysis: { label: "ការវិភាគទីផ្សារ", summary: "ក្រាហ្វ XAUUSD អន្តរកម្ម ដែលគូររចនាសម្ព័ន្ធ និង liquidity។",
              planned: ["ភស្តុតាងរបស់ AI Engine គូរលើក្រាហ្វ (ដំណាក់កាល 4)", "Entry, stop និង target របស់សញ្ញាលើក្រាហ្វ (ដំណាក់កាល 5)"] },
  liquidity: { label: "ស្កេន Liquidity", summary: "Liquidity ខាង buy និង sell និង sweep លើ timeframe នីមួយៗ។",
               planned: ["ការរកឃើញ inducement (ដំណាក់កាល 4)", "ជូនដំណឹងពេលកម្រិតមួយត្រូវ sweep (ដំណាក់កាល 5)"] },
  news: { label: "ព័ត៌មានទីផ្សារ", summary: "CPI, NFP, FOMC, PCE និងការសម្រេចរបស់ Fed ព្រមទាំងការហាមបើក trade ដែលពួកវាបង្កឡើង។",
          planned: ["ប្រតិទិនសេដ្ឋកិច្ចតាមកម្រិតផលប៉ះពាល់", "ពេលហាម trade ជុំវិញព័ត៌មាន", "បរិបទកម្លាំង USD"] },
  "strategy-lab": { label: "Strategy Lab", summary: "ជ្រើស strategy កំណត់ parameter ហើយប្រៀបធៀបជាមួយ strategy ផ្សេង។",
                    planned: ["Strategy ICT, SMC, trend និង reversal ដែលមានច្បាប់ច្បាស់", "កំណត់ parameter", "ប្រៀបធៀបចំហៀងគ្នា"] },
  backtesting: { label: "Backtesting", summary: "សាកល្បងលើទិន្នន័យអតីតកាល ដោយគិត spread, slippage និង commission ហើយមិនមើលទៅអនាគត។",
                 planned: ["Win rate, profit factor, expectancy, max drawdown, R មធ្យម", "ពិនិត្យ trade ម្តងមួយ", "Out-of-sample និង walk-forward"] },
  journal: { label: "កំណត់ហេតុជួញដូរ", summary: "Journal AROM TRADE របស់អ្នក ភ្ជាប់ជាមួយសញ្ញា AURUM។",
             planned: ["Journal ដដែលនឹង aromx.trade/journey", "ភ្ជាប់ trade ទៅសញ្ញាដែលវាមកពី"] },
  performance: { label: "លទ្ធផល", summary: "លទ្ធផលពិតនៃសញ្ញារបស់ម៉ាស៊ីន និង trade របស់អ្នក។",
                 planned: ["លទ្ធផលសញ្ញាតាម strategy និង session", "ខ្សែ R និង drawdown របស់អ្នក"] },
  settings: { label: "ការកំណត់", summary: "គណនី គម្រោង និង risk profile។",
              planned: ["Contract size, tick value និងភាពជាក់លាក់របស់ broker (ដំណាក់កាល 5)", "ការជូនដំណឹងតាម Telegram (ដំណាក់កាល 5)"] },
};

const KEY = "aurumLang";
function initial(): Lang {
  if (typeof window === "undefined") return "en";
  try {
    const v = localStorage.getItem(KEY);
    if (v === "en" || v === "km") return v;
  } catch { /* storage blocked */ }
  return /\/km(\/|$)/.test(document.referrer) || navigator.language.toLowerCase().startsWith("km") ? "km" : "en";
}

export const useLang = create<{ lang: Lang; set: (l: Lang) => void; init: () => void }>((set) => ({
  lang: "en",
  set: (lang) => { try { localStorage.setItem(KEY, lang); } catch { /* ignore */ } document.documentElement.lang = lang; set({ lang }); },
  init: () => { const lang = initial(); document.documentElement.lang = lang; set({ lang }); },
}));

export function translate(lang: Lang, key: Key, vars?: Record<string, string>) {
  let s = DICTS[lang][key] ?? EN[key];
  for (const [k, v] of Object.entries(vars || {})) s = s.replace("{" + k + "}", v);
  return s;
}

export function useT() {
  const lang = useLang((s) => s.lang);
  return (key: Key, vars?: Record<string, string>) => translate(lang, key, vars);
}

export function sectionText(s: Section, lang: Lang) {
  const km = lang === "km" ? SECTION_KM[s.slug] : undefined;
  return km ?? { label: s.label, summary: s.summary, planned: s.planned };
}
