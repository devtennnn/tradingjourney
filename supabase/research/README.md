# Research data

`brain-replay-v1.asc`: the AROM Market Brain historical replay set (499 engine signals on XAUUSD M15 / H1, Dec 2025 – Dec 2026,
with the brain's read, the anonymised panel prompt and the realised R). Built by `tools/brain-replay-build.mjs` from Dukascopy M1 candles.
It is encrypted (OpenPGP symmetric, AES-256) because the repository is public and the signals belong to the strategies.
The key is not in the repository; the database decrypts it with pgcrypto when the replay is loaded.
