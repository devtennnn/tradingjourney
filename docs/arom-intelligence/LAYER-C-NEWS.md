# Layer C · News Intelligence (Phase 5)

Code: `supabase/functions/_shared/intel/news.mjs` (pure, no network) · wired into `intel-data` (`?run=collect`, every minute) · tests: `tools/intel/news.test.js`.

## Sources (what is real, what is not)

| Data | Source | Notes |
|---|---|---|
| Economic calendar | Forex Factory weekly JSON through the site's `/api/market-news` (CDN-cached 15 min) | Has **forecast** and **previous** only. **No actual values.** |
| Calendar fallback | `glem_calendar` (weekly copy the signal cron stores) | Used when Forex Factory rate-limits (HTTP 429). Titles / times / impact only. Stored with its own fetch time, so staleness stays visible. |
| Headlines | `newswire` function (investinglive.com RSS) | Keyword flags only, with source + link. No sentiment model. |
| Treasury yields, dollar index | — | **UNAVAILABLE**: no data source is connected. Reported as such, never estimated. |

Forex Factory is a free, unofficial feed with rate limits and no published licence for commercial use. A paid calendar with actual values is needed before any decision relies on the post-release surprise.

## Storage

`public.economic_events` (unique `source, event_key`), refreshed when the newest row is older than 15 minutes. The fallback upsert leaves `forecast` / `previous` out of the payload, so values stored earlier are kept. `actual` stays empty until a source provides it.

## Classification

`CPI, CORE_CPI, PCE, CORE_PCE, PPI, NFP, FOMC, FED_SPEECH, SPEECH, RATE, GDP, UNEMPLOYMENT, OTHER`. ADP payrolls are `OTHER` (not the official NFP). A speech is never classed as the FOMC decision.

Relevance: `DIRECT` = USD high/medium impact. `INDIRECT` = another currency's high-impact rate decision or CPI. Others are ignored by the news gate.

## Windows (minutes before / after the release; configurable)

| Event | Before | After |
|---|---|---|
| USD tier 1 (CPI, Core CPI, Core PCE, NFP, FOMC) | 60 | 30 |
| USD high impact | 30 | 15 |
| Indirect high impact | 15 | 8 (half of the high-impact window, rounded) |
| USD medium impact | 10 | 5 |
| Low impact | — | — |

States: `PRE_NEWS` → `NEWS_LIVE` (first 5 min) → `POST_NEWS` → `CLEAR`. When several events overlap, the most severe state wins.

`trade_allowed` is true only in `CLEAR`. If the calendar is missing or older than 72 h, the status is `NEWS_DATA_UNAVAILABLE`, the state is `UNKNOWN`, and `trade_allowed` is false. Trading is blocked when the news is unknown.

## After a release

- **Surprise**: actual vs forecast, parsed from %, K, M and B values. With no actual the result is `ACTUAL_UNAVAILABLE`, which is today's normal result. For USD, an above-forecast print is usually USD-positive and gold-negative; this is inverted for unemployment and claims. The wording is always "usually … not guaranteed".
- **Volatility**: the mean M1 range of the 15 bars after the release divided by the 15 bars before. Classes are `EXPANDED` (≥ 2×), `ELEVATED` (≥ 1.3×) and `NORMAL`. The value is null until enough bars exist on both sides.

## Output (`snapshot.news`)

`status, state, trade_allowed, reason, active_event, next_high, upcoming[≤8, 24 h], recent[≤6, 6 h, with surprise + volatility], headlines[≤12, 60 min], macro{UNAVAILABLE}, source, calendar_age_s, issues`.

Display times are in Cambodia time (`ICT`, UTC+7).
