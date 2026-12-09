"""AURUM deterministic analysis (Phase 3). A Python port of the AROM GLEM core rules (api/_lib/glem), plus EMA / RSI,
regime, breaker blocks and D1. Every element carries the time it became known; the same closed candles always give the
same output. Nothing here produces BUY / SELL signals."""
