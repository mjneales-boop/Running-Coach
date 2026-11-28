import { describe, it, expect } from 'vitest';
import { blockSummaryLine } from '../logic';
import { MAINTENANCE_WEEKS } from '../../constants/maintenancePlan';
import { WEEKS } from '../../constants/plan';
import type { Week } from '../../types';

const week = (id: string, dateStart: string, dateEnd: string): Week =>
  ({ id, label: id, num: id, phase: 1, dateStart, dateEnd, targetKm: 20, days: [] }) as Week;

describe('blockSummaryLine', () => {
  // Regression: this line was hardcoded to "Rolling 4-week blocks · target pace
  // {goalPace}". It claimed 4 weeks directly above a counter reading "of 8
  // weeks", and described rolling extension on a plan with auto_extend off.
  it('describes the real block, not a hardcoded one', () => {
    expect(blockSummaryLine(MAINTENANCE_WEEKS)).toBe('8-week block · 30 Nov – 24 Jan');
  });

  it('agrees with the week count rendered beside it', () => {
    for (const weeks of [MAINTENANCE_WEEKS, WEEKS, MAINTENANCE_WEEKS.slice(0, 3)]) {
      expect(blockSummaryLine(weeks)).toContain(`${weeks.length}-week block`);
    }
  });

  it('adds the target pace only when there is one', () => {
    expect(blockSummaryLine(MAINTENANCE_WEEKS, '5:30')).toBe('8-week block · 30 Nov – 24 Jan · target pace 5:30');
    // goal_pace is cleared when a race plan becomes a general one, so the
    // clause is dropped rather than printing "target pace —".
    expect(blockSummaryLine(MAINTENANCE_WEEKS, '')).not.toContain('target pace');
    expect(blockSummaryLine(MAINTENANCE_WEEKS, null)).not.toContain('target pace');
    expect(blockSummaryLine(MAINTENANCE_WEEKS, undefined)).not.toContain('target pace');
  });

  it('handles a one-week block and a block spanning a year boundary', () => {
    expect(blockSummaryLine([week('a', '2027-01-04', '2027-01-10')])).toBe('1-week block · 4 Jan – 10 Jan');
    expect(blockSummaryLine([week('a', '2026-12-28', '2026-12-28'), week('b', '2027-01-01', '2027-01-03')]))
      .toBe('2-week block · 28 Dec – 3 Jan');
  });

  it('never throws on an empty or malformed plan', () => {
    expect(blockSummaryLine([])).toBe('');
    expect(blockSummaryLine([], '5:30')).toBe('target pace 5:30');
    expect(blockSummaryLine([week('a', 'not-a-date', 'nope')])).toBe('1-week block');
  });
});
