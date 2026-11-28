import { Tag } from '../ui/Tag';
import { Button } from '../ui/Button';
import { restDayNote, runDayNote, restDayWork, liftDayNote, SESSION_TYPE_LABEL, ACTION_LABEL } from '../../lib/coachNotes';
import { zoneForPace, estimateDuration } from '../../lib/logic';
import { usePlanConfig } from '../../hooks/usePlanConfig';
import type { Day } from '../../types';

interface SessionCardRestProps {
  variant: 'rest';
  weekMeta: string;
  /** Absent only when the week has no entry for today at all. */
  day?: Day;
  done: boolean;
  onComplete: () => void;
  onDetails: () => void;
}

interface SessionCardRunProps {
  variant: 'run';
  weekMeta: string;
  day: Day;
  done: boolean;
  onStart: () => void;
  onDetails: () => void;
}

type SessionCardProps = SessionCardRestProps | SessionCardRunProps;

export function StatBlock({ label, value, unit, isFirst }: { label: string; value: string; unit: string; isFirst?: boolean }) {
  return (
    <div className={`pt-4 ${isFirst ? '' : 'border-l border-hairline pl-1'}`}>
      <div className="mb-2.5 font-mono text-[10px] uppercase tracking-[0.18em] text-muted">{label}</div>
      <div className="text-2xl font-extrabold tracking-[-0.01em]">
        {value}
        <span className="ml-0.5 text-xs font-medium text-muted">{unit}</span>
      </div>
    </div>
  );
}

export function SessionCard(props: SessionCardProps) {
  const { zones } = usePlanConfig();
  if (props.variant === 'rest') {
    const { weekMeta, day, done, onComplete, onDetails } = props;
    // A REST day is "no running", not "nothing on" — the leg day lives here.
    const work = restDayWork(day);
    const actionLabel = work ? 'Mark lift done' : ACTION_LABEL.REST;
    return (
      <div className="stride-rise mb-[26px] rounded-[18px] border border-hairline bg-surface p-[22px]">
        <div className="mb-1.5 flex items-center justify-between">
          <Tag tone="accent">{work?.tag ?? 'Rest'}</Tag>
          <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-faint">{weekMeta}</span>
        </div>
        <div
          className="my-2 font-display text-[54px] font-extrabold leading-[0.9] tracking-[-0.01em]"
          style={{ fontVariationSettings: "'wdth' 110" }}
        >
          {work?.headline ?? 'Rest'}
        </div>
        {work && day && (
          <div className="mb-[18px] font-mono text-[11px] uppercase tracking-[0.12em] text-muted">{day.title}</div>
        )}
        <div className="mb-[22px] border-l-2 border-accent py-0.5 pl-4">
          <div className="mb-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.2em] text-accent">Coach</div>
          <p className="max-w-[40ch] text-[15.5px] leading-normal text-[#D3DAE1]">
            {work && day ? liftDayNote(day) : restDayNote()}
          </p>
        </div>
        <div className="flex gap-3">
          <Button variant={done ? 'success' : 'primary'} className="flex-1" onClick={onComplete}>
            {done ? '✓ Completed' : actionLabel}
          </Button>
          <Button variant="ghost" className="flex-1" onClick={onDetails}>
            Details
          </Button>
        </div>
      </div>
    );
  }

  const { weekMeta, day, done, onStart, onDetails } = props;
  const label = SESSION_TYPE_LABEL[day.type];
  const zone = zoneForPace(day.pace, zones);
  const duration = estimateDuration(day);
  const fixture = day.type === 'GAME' ? day.fixture : undefined;

  return (
    <div className="stride-rise mb-[26px] rounded-[18px] border border-hairline bg-surface p-[22px]">
      <div className="mb-1.5 flex items-center justify-between">
        <Tag tone={day.type === 'GAME' ? 'warn' : 'accent'}>{label}</Tag>
        <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-faint">{weekMeta}</span>
      </div>
      <div
        className="my-1 font-display text-[52px] font-extrabold leading-[0.88] tracking-[-0.01em]"
        style={{ fontVariationSettings: "'wdth' 108" }}
      >
        {label}
      </div>
      {fixture ? (
        // A match has no distance or pace — show the things that actually matter
        // on the morning of a fixture instead.
        <div className="my-[18px] grid grid-cols-3 gap-0.5 border-t border-hairline">
          <StatBlock label="Kick-off" value={fixture.kickoff} unit="" isFirst />
          <StatBlock label="Side" value={fixture.homeAway === 'home' ? 'Home' : 'Away'} unit="" />
          <StatBlock label="Duration" value={duration ?? '1:30'} unit="h" />
        </div>
      ) : (
        <div className="my-[18px] grid grid-cols-3 gap-0.5 border-t border-hairline">
          <StatBlock label="Distance" value={day.km != null ? String(day.km) : '—'} unit="km" isFirst />
          <StatBlock label="Pace" value={day.pace ?? '—'} unit="/km" />
          <StatBlock label="Est." value={duration ?? '—'} unit="h" />
        </div>
      )}
      {fixture && (
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <Tag tone="warn">vs {fixture.opponent}</Tag>
          {fixture.venue && (
            <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-faint">{fixture.venue}</span>
          )}
          {fixture.confirmed === false && <Tag tone="warn">Fixture TBC</Tag>}
        </div>
      )}
      {zone && (
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-faint">Zone</span>
          <Tag tone="accent">
            {zone.name} {zone.pace}
          </Tag>
        </div>
      )}
      <div className="mb-[22px] border-l-2 border-accent py-0.5 pl-4">
        <div className="mb-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.2em] text-accent">Coach</div>
        <p className="max-w-[40ch] text-[15.5px] leading-normal text-[#D3DAE1]">{runDayNote(day)}</p>
      </div>
      <div className="flex gap-3">
        <Button variant={done ? 'success' : 'primary'} className="flex-1" onClick={onStart}>
          {done ? '✓ Completed' : ACTION_LABEL[day.type]}
        </Button>
        <Button variant="ghost" className="flex-1" onClick={onDetails}>
          Details
        </Button>
      </div>
    </div>
  );
}
