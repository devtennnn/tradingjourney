// AROM INTELLIGENCE · one OpenAI-compatible chat call through the configured AI gateway (JURY_BASE_URL / JURY_API_KEY).
// Returns what really happened: ok / error, latency, token counts and the cost ONLY when the gateway reports one (else null).
// Provider and model names stay on the server (agent_runs); they are never sent to members.
export async function chat({ base, key, model, messages, max = 600, timeoutMs = 30000, fetchFn = fetch }) {
  const t0 = Date.now();
  if (!key) return { ok: false, status: "ERROR", error: "no API key configured", ms: 0 };
  try {
    const r = await fetchFn(base.replace(/\/$/, "") + "/chat/completions", {
      method: "POST", signal: AbortSignal.timeout(timeoutMs),
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, temperature: 0.1, max_tokens: max, messages }),
    });
    const j = await r.json().catch(() => null), ms = Date.now() - t0;
    if (!r.ok) return { ok: false, status: "ERROR", error: `http ${r.status}: ${String(j?.error?.message || "").slice(0, 160)}`, ms };
    const u = j?.usage || {}, c = [u.cost, u.total_cost, j?.providerMetadata?.gateway?.cost, j?.cost].map(Number).find((x) => Number.isFinite(x));
    const text = j?.choices?.[0]?.message?.content, finish = j?.choices?.[0]?.finish_reason || null;
    // an answer cut at the token limit is reported as such (never parsed as if it were complete)
    if (finish === "length") return { ok: false, status: "ERROR", error: `answer cut off at max_tokens (${max})`, ms, tin: u.prompt_tokens ?? null, tout: u.completion_tokens ?? null, cost: c ?? null, text: String(text || "").slice(0, 600) };
    if (!text || !String(text).trim()) return { ok: false, status: "ERROR", error: "empty answer", ms, tin: u.prompt_tokens ?? null, tout: u.completion_tokens ?? null };
    return { ok: true, status: "OK", text: String(text), ms, tin: u.prompt_tokens ?? null, tout: u.completion_tokens ?? null, cost: c ?? null, usage_keys: Object.keys(u) };
  } catch (e) {
    const ms = Date.now() - t0, msg = String(e?.name || "") + " " + String(e?.message || e);
    return { ok: false, status: /timeout|abort/i.test(msg) ? "TIMEOUT" : "ERROR", error: msg.trim().slice(0, 160), ms };
  }
}
