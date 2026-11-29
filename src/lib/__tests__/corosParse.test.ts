import { describe, it, expect } from 'vitest';
import {
  splitByDate,
  parseDuration,
  parseSleepOverview,
  parseSleepHrv,
  parseRestingHr,
  parseRecoveryPercent,
  buildReadiness,
  readRpcEnvelope,
  flattenToolText,
} from '../../../lib/corosParse';

// Verbatim from the COROS MCP tool guide's documented response example.
const SLEEP_DOC = `Sleep Overview

2026-10-15
Sleep Score: 91
Daily Sleep: 7h 57min (incl. naps)
Main Sleep (asleep): 7h 57min
Deep Sleep Ratio: 27%
Light Sleep Ratio: 41%
REM Ratio: 31%
Awake Time: 5 min
Main Sleep Window: 2026-10-15 00:28 - 2026-10-15 08:30
Naps Total: 0 min`;

describe('splitByDate', () => {
  it('gives each date the text that follows it', () => {
    const blocks = splitByDate('2026-10-15\nScore: 91\n2026-10-16\nScore: 70');
    expect(blocks.map((b) => b.date)).toEqual(['2026-10-15', '2026-10-16']);
    expect(blocks[0].body).toContain('91');
    expect(blocks[0].body).not.toContain('70');
  });

  it('handles a single-line "date: value" shape', () => {
    expect(splitByDate('2026-10-15: 48 ms')[0].body.trim()).toBe(': 48 ms');
  });

  it('returns nothing for text with no dates', () => {
    expect(splitByDate('Recovery: 84%')).toEqual([]);
  });
});

describe('parseDuration', () => {
  it('reads the shapes COROS writes durations in', () => {
    expect(parseDuration('7h 57min')).toBeCloseTo(7.95, 2);
    expect(parseDuration(' 7 h')).toBe(7);
    expect(parseDuration('7.5 hours')).toBe(7.5);
    expect(parseDuration('470 min')).toBeCloseTo(7.83, 2);
  });

  it('refuses a duration no human slept', () => {
    expect(parseDuration('40h 10min')).toBeUndefined();
    expect(parseDuration('nothing here')).toBeUndefined();
  });
});

describe('parseSleepOverview', () => {
  it('reads the documented example', () => {
    expect(parseSleepOverview(SLEEP_DOC)['2026-10-15']).toEqual({ sleep: 7.95, score: 91 });
  });

  // The window line repeats the date twice, which must not create phantom days.
  it('is not fooled by dates inside the sleep-window line', () => {
    const parsed = parseSleepOverview(SLEEP_DOC);
    expect(Object.keys(parsed)).toEqual(['2026-10-15']);
  });

  it('prefers main sleep over the nap-inclusive daily total', () => {
    const t = '2026-10-15\nDaily Sleep: 8h 30min (incl. naps)\nMain Sleep (asleep): 7h 10min';
    expect(parseSleepOverview(t)['2026-10-15'].sleep).toBeCloseTo(7.17, 2);
  });

  it('falls back to the daily total when main sleep is absent', () => {
    expect(parseSleepOverview('2026-10-15\nDaily Sleep: 6h 30min')['2026-10-15'].sleep).toBe(6.5);
  });
});

describe('parseSleepHrv', () => {
  it('reads a labelled daily average', () => {
    expect(parseSleepHrv('HRV\n\n2026-10-15\nDaily Average HRV: 48 ms\nNormal Range: 40-60 ms'))
      .toEqual({ '2026-10-15': 48 });
  });

  it('reads a bare single value', () => {
    expect(parseSleepHrv('2026-10-15: 51.5 ms')).toEqual({ '2026-10-15': 51.5 });
  });

  // A number with no unit in an HRV report is as likely to be a range bound.
  it('ignores an unlabelled, unitless number', () => {
    expect(parseSleepHrv('2026-10-15\nEvaluation: Balanced\nSamples: 312')).toEqual({});
  });

  it('drops a value outside any plausible HRV', () => {
    expect(parseSleepHrv('2026-10-15\nAverage: 4800 ms')).toEqual({});
  });
});

describe('parseRestingHr', () => {
  it('reads the labelled and bare-bpm shapes', () => {
    expect(parseRestingHr('2026-10-15\nResting Heart Rate: 44 bpm')).toEqual({ '2026-10-15': 44 });
    expect(parseRestingHr('2026-10-16: 47 bpm')).toEqual({ '2026-10-16': 47 });
  });

  it('drops an implausible reading rather than reporting it', () => {
    expect(parseRestingHr('2026-10-15\nResting Heart Rate: 420 bpm')).toEqual({});
  });
});

describe('parseRecoveryPercent', () => {
  it('reads the current recovery figure', () => {
    expect(parseRecoveryPercent('Recovery Status\nRecovery: 84%\nLevel: Good')).toBe(84);
    expect(parseRecoveryPercent('You are 62% recovered; full recovery in 9h')).toBe(62);
  });

  // Anchored on "recovery" so sleep-stage percentages can never stand in.
  it('ignores percentages that are not recovery', () => {
    expect(parseRecoveryPercent('Deep Sleep Ratio: 27%\nREM Ratio: 31%')).toBeUndefined();
  });
});

describe('buildReadiness', () => {
  const today = '2026-10-16';

  it('merges the four tools into one map', () => {
    const out = buildReadiness(
      {
        sleep: SLEEP_DOC,
        hrv: '2026-10-15\nDaily Average HRV: 48 ms',
        rhr: '2026-10-15\nResting Heart Rate: 44 bpm',
        recovery: 'Recovery: 84%',
      },
      today,
    );
    expect(out['2026-10-15']).toEqual({ sleep: 7.95, hrv: 48, rhr: 44 });
    expect(out[today]).toEqual({ score: 84 });
  });

  // The sleep score answers "did you sleep well", not "have you recovered".
  // Letting it through as `score` would put a different claim on the card.
  it('never promotes a sleep score to a readiness score', () => {
    const out = buildReadiness({ sleep: SLEEP_DOC }, today);
    expect(out['2026-10-15']).toEqual({ sleep: 7.95 });
    expect(out['2026-10-15'].score).toBeUndefined();
  });

  it('returns an empty map when nothing parsed, rather than empty dates', () => {
    expect(buildReadiness({ sleep: 'Sleep Overview\n\nNo data available.' }, today)).toEqual({});
    expect(buildReadiness({}, today)).toEqual({});
  });

  it('survives tool output it cannot read at all', () => {
    const out = buildReadiness({ hrv: '<html>503 Service Unavailable</html>', rhr: '' }, today);
    expect(out).toEqual({});
  });
});

describe('readRpcEnvelope', () => {
  const body = { jsonrpc: '2.0', id: 3, result: { content: [{ type: 'text', text: 'hi' }] } };

  it('reads a plain JSON response', () => {
    expect(readRpcEnvelope(JSON.stringify(body), 'application/json', 3)).toMatchObject({ id: 3 });
  });

  // MCP lets the server answer the same POST with an SSE stream instead, and
  // COROS does not document which it picks.
  it('reads the same envelope out of an SSE stream', () => {
    const sse = `: keep-alive\n\nevent: message\ndata: ${JSON.stringify(body)}\n\n`;
    expect(readRpcEnvelope(sse, 'text/event-stream; charset=utf-8', 3)).toMatchObject({ id: 3 });
  });

  it('skips keep-alives and partial frames rather than failing', () => {
    const sse = `data: \ndata: {"jsonrpc":"2.0","id":\ndata: ${JSON.stringify(body)}\ndata: [DONE]\n`;
    expect(readRpcEnvelope(sse, 'text/event-stream', 3)).toMatchObject({ id: 3 });
  });

  it('surfaces a JSON-RPC error envelope', () => {
    const err = JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32601, message: 'no such tool' } });
    expect(readRpcEnvelope(err, 'application/json', 1)?.error?.message).toBe('no such tool');
  });

  it('returns null for an empty or unparseable body', () => {
    expect(readRpcEnvelope('', 'application/json', 1)).toBeNull();
    expect(readRpcEnvelope('<html>502</html>', 'text/html', 1)).toBeNull();
    expect(readRpcEnvelope('data: nope\n', 'text/event-stream', 1)).toBeNull();
  });
});

describe('flattenToolText', () => {
  it('joins the text blocks and ignores the rest', () => {
    expect(
      flattenToolText({
        content: [
          { type: 'text', text: 'line one' },
          { type: 'image', data: 'ignored' },
          { type: 'text', text: 'line two' },
        ],
      }),
    ).toBe('line one\nline two');
  });

  it('returns an empty string for anything unexpected', () => {
    expect(flattenToolText(undefined)).toBe('');
    expect(flattenToolText({})).toBe('');
    expect(flattenToolText({ content: 'nope' })).toBe('');
  });
});
