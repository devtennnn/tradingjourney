-- AROM INTELLIGENCE · AI Desk v2 Phase 3 · SIGNAL_ONLY outcome tracking
-- An approved signal is recorded in intel_trades with mode 'SIGNAL_ONLY' (1 unit, no money) and managed on M1 candles,
-- so every signal ends with a result in R (TARGET / STOP / TIME). The existing index allows one OPEN row per mode:
-- one active signal at a time, the same limit as the risk engine (max positions 1).
-- Run BEFORE deploying the matching intel-orchestrator.
alter table public.intel_trades drop constraint if exists intel_trades_mode_check;
alter table public.intel_trades add constraint intel_trades_mode_check check (mode in ('PAPER_TRADING', 'LIVE_TRADING', 'SIGNAL_ONLY'));
