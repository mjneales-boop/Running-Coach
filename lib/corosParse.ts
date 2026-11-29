/**
 * Parsers for COROS MCP tool output.
 *
 * The health tools return text written for a human reading a chat reply, not
 * JSON — `querySleepOverview` answers with "Sleep Score: 91 / Main Sleep
 * (asleep): 7h 57min" under a date heading. So the sync route reads numbers out
 * of prose, which means two rules:
 *
 *   1. Every pattern is loose about wording and strict about shape. COROS can
 *      reword a label without warning; it is far less likely to start reporting
 *      HRV in anything but milliseconds.
 *   2. Every value is range-checked before it is believed. A parser that
 *      silently returns 2700 for an HRV of 27.0 would put a fabricated number on
 *      the Daily card and into the coach's prompt, which the honesty rules in
 *      CLAUDE.md forbid. Out-of-range values are dropped, not clamped — a
 *      missing number shows as "—", an invented one shows as fact.
 *
 * `api/coros/sync.ts?debug=1` returns the raw text alongside the parse so the
 * real formats can be checked against these patterns on a live account.
 */

export interface ReadinessFields {
  score?: number;
  hrv?: number;
  rhr?: number;
  sleep?: number;
}

/** Plausible human ranges. Anything outside is a parse error, not a reading. */
const RANGES = {
  score: [0, 100],
  hrv: [5, 250],      // ms
  rhr: [25, 120],     // bpm
  sleep: [0, 16],     // hours
} as const;

function accept(field: keyof typeof RANGES, value: number): number | undefined {
  if (!Number.isFinite(value)) return undefined;
  const [lo, hi] = RANGES[field];
  return value >= lo && value <= hi ? value : undefined;
}

const DATE_RE = /(\d{4}-\d{2}-\d{2})/g;

/**
 * Split prose into one block per date. The block runs from just after the date
 * to just before the next one, so this handles both "date on its own line, then
 * labelled fields" and "2026-10-15: 48 ms" on a single line.
 */
export function splitByDate(text: string): { date: string; body: string }[] {
  const hits: { date: string; start: number; end: number }[] = [];
  for (const m of text.matchAll(DATE_RE)) {
    hits.push({ date: m[1], start: m.index!, end: m.index! + m[0].length });
  }
  return hits.map((h, i) => ({
    date: h.date,
    body: text.slice(h.end, i + 1 < hits.length ? hits[i + 1].start : undefined),
  }));
}

/** "7h 57min" → 7.95 · "7 h" → 7 · "470 min" → 7.8 · "7.5 hours" → 7.5 */
export function parseDuration(s: string): number | undefined {
  // Compound first: a bare `(\d+)` would take the "5" out of "7.5 hours".
  const hm = /(\d+)\s*h(?:ours?|rs?)?\s*(\d+)\s*m/i.exec(s);
  if (hm) return accept('sleep', +(Number(hm[1]) + Number(hm[2]) / 60).toFixed(2));
  // Captures the whole number, decimal point included, before the unit.
  const hours = /(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?\b/i.exec(s);
  if (hours) return accept('sleep', +Number(hours[1]).toFixed(2));
  const mins = /(\d+)\s*min/i.exec(s);
  if (mins) return accept('sleep', +(Number(mins[1]) / 60).toFixed(2));
  return undefined;
}

/** Main sleep duration and sleep score per date, from `querySleepOverview`. */
export function parseSleepOverview(text: string): Record<string, ReadinessFields> {
  const out: Record<string, ReadinessFields> = {};
  for (const { date, body } of splitByDate(text)) {
    const fields: ReadinessFields = {};
    // "Main sleep" is the figure that excludes naps; "Daily Sleep" includes
    // them and is the fallback only because a nap-inclusive number still beats
    // no number at all.
    const main = /main sleep[^\n]*?:([^\n]*)/i.exec(body) ?? /daily sleep[^\n]*?:([^\n]*)/i.exec(body);
    const sleep = main ? parseDuration(main[1]) : undefined;
    if (sleep != null) fields.sleep = sleep;

    const score = /sleep score[^0-9\n]{0,12}(\d{1,3})/i.exec(body);
    if (score) {
      const v = accept('score', Number(score[1]));
      if (v != null) fields.score = v;
    }
    if (Object.keys(fields).length) out[date] = { ...out[date], ...fields };
  }
  return out;
}

/** Daily average sleep HRV in ms, from `querySleepHrv`. */
export function parseSleepHrv(text: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const { date, body } of splitByDate(text)) {
    // Prefer an explicitly labelled average; a bare "48 ms" is the single-value
    // shape. Either way the unit has to be there — a number with no unit in an
    // HRV report is as likely to be a range bound or a count as a reading.
    const labelled =
      /(?:average|avg|daily)[^0-9\n]{0,20}(\d+(?:\.\d+)?)\s*ms/i.exec(body) ??
      /hrv[^0-9\n]{0,20}(\d+(?:\.\d+)?)\s*ms/i.exec(body) ??
      /(\d+(?:\.\d+)?)\s*ms/i.exec(body);
    if (!labelled) continue;
    const v = accept('hrv', Number(labelled[1]));
    if (v != null) out[date] = v;
  }
  return out;
}

/** Resting heart rate in bpm per date, from `queryRestingHeartRate`. */
export function parseRestingHr(text: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const { date, body } of splitByDate(text)) {
    const m =
      /resting[^0-9\n]{0,24}(\d{2,3})/i.exec(body) ??
      /(\d{2,3})\s*bpm/i.exec(body);
    if (!m) continue;
    const v = accept('rhr', Number(m[1]));
    if (v != null) out[date] = v;
  }
  return out;
}

/**
 * Current recovery percentage from `queryRecoveryStatus`, which reports only
 * "now" — no history. Anchored on the word "recovery" so a sleep-stage
 * percentage elsewhere in the text can never be mistaken for it.
 */
export function parseRecoveryPercent(text: string): number | undefined {
  const m = /recovery[^0-9%\n]{0,30}(\d{1,3})\s*%/i.exec(text) ?? /(\d{1,3})\s*%[^\n]{0,20}recover/i.exec(text);
  return m ? accept('score', Number(m[1])) : undefined;
}

/**
 * Merge the tool outputs into one readiness map.
 *
 * `score` is COROS's recovery percentage, which exists for today only, so it is
 * written against `todayKey` and nothing else — the sleep score is deliberately
 * NOT used as a stand-in, because "readiness 91" meaning "you slept well" is a
 * different claim from "you have recovered".
 */
export function buildReadiness(
  raw: { sleep?: string; hrv?: string; rhr?: string; recovery?: string },
  todayKey: string,
): Record<string, ReadinessFields> {
  const out: Record<string, ReadinessFields> = {};
  const put = (date: string, patch: ReadinessFields) => {
    out[date] = { ...out[date], ...patch };
  };

  if (raw.sleep) {
    for (const [date, fields] of Object.entries(parseSleepOverview(raw.sleep))) {
      // Sleep score is not readiness — keep the duration, drop the score.
      if (fields.sleep != null) put(date, { sleep: fields.sleep });
    }
  }
  if (raw.hrv) for (const [date, hrv] of Object.entries(parseSleepHrv(raw.hrv))) put(date, { hrv });
  if (raw.rhr) for (const [date, rhr] of Object.entries(parseRestingHr(raw.rhr))) put(date, { rhr });
  if (raw.recovery) {
    const score = parseRecoveryPercent(raw.recovery);
    if (score != null) put(todayKey, { score });
  }

  // Drop dates that ended up with nothing usable.
  for (const [date, fields] of Object.entries(out)) {
    if (!Object.keys(fields).length) delete out[date];
  }
  return out;
}

// ---------- JSON-RPC transport shapes ----------

export interface RpcEnvelope {
  id?: number | string;
  result?: unknown;
  error?: { code: number; message: string };
}

/**
 * Read one JSON-RPC envelope out of a streamable-HTTP response body.
 *
 * MCP lets the server answer a POST with either a JSON body or an SSE stream
 * carrying the same envelopes, and COROS does not document which it picks — so
 * both are read here. SSE frames that are keep-alives, comments or partial JSON
 * are skipped rather than treated as failures.
 */
export function readRpcEnvelope(text: string, contentType: string, id: number): RpcEnvelope | null {
  if (!text.trim()) return null;
  if (!contentType.includes('text/event-stream')) {
    try {
      return JSON.parse(text) as RpcEnvelope;
    } catch {
      return null;
    }
  }
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) continue;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === '[DONE]') continue;
    try {
      const env = JSON.parse(payload) as RpcEnvelope;
      if (env.id === id || env.result !== undefined || env.error) return env;
    } catch {
      /* keep-alive or partial frame */
    }
  }
  return null;
}

/** Flattens an MCP tool result's content blocks to plain text. */
export function flattenToolText(result: unknown): string {
  const content = (result as { content?: { type: string; text?: string }[] } | undefined)?.content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((c) => c?.type === 'text' && typeof c.text === 'string')
    .map((c) => c.text as string)
    .join('\n');
}
