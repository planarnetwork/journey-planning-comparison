import { memo } from 'react';
import { useStations } from '../feed/stations';
import { formatDuration, formatTime } from '../journey/time';
import { isTrainLeg, type Journey } from '../journey/types';
import type { PlannerResult } from '../planners/types';
import { operatorColor, plannerColor } from '../theme/colors';
import type { Selection } from '../types';
import styles from './Columns.module.css';
import { LegList } from './LegList';

interface ColumnsProps {
  results: PlannerResult[];
  /** What to say when there is nothing to show, which is not always the same thing. */
  empty: string;
  selection: Selection | null;
  /** Keys of the journeys showing their legs, and of the legs showing their calling points. */
  expanded: ReadonlySet<string>;
  onSelect: (selection: Selection) => void;
  onToggle: (key: string) => void;
}

export function Columns({ results, empty, selection, expanded, onSelect, onToggle }: ColumnsProps) {
  if (!results.length) {
    return (
      <div className={styles.columns}>
        <div className={styles.empty}>{empty}</div>
      </div>
    );
  }

  const fastest = Math.min(...results.map((r) => r.ms));

  return (
    <div className={styles.columns}>
      {results.map((result) => (
        <Column
          key={result.planner.id}
          result={result}
          fastest={fastest}
          selectedIndex={selection?.planner === result.planner.id ? selection.index : null}
          expanded={expanded}
          onSelect={onSelect}
          onToggle={onToggle}
        />
      ))}
    </div>
  );
}

interface ColumnProps {
  result: PlannerResult;
  fastest: number;
  selectedIndex: number | null;
  expanded: ReadonlySet<string>;
  onSelect: (selection: Selection) => void;
  onToggle: (key: string) => void;
}

const Column = memo(function Column({
  result,
  fastest,
  selectedIndex,
  expanded,
  onSelect,
  onToggle,
}: ColumnProps) {
  const stations = useStations();
  const { planner, journeys } = result;

  return (
    <div className={styles.column} style={{ '--h': plannerColor(planner) } as React.CSSProperties}>
      <div className={styles.head}>
        <div className={styles.title}>
          <span className={styles.dot} />
          <b>{planner.name}</b>
        </div>
        <i>
          {planner.sub} · {planner.pkg}@{planner.version}
        </i>
        <div className={styles.perf}>
          <span
            className={result.ms === fastest ? `${styles.stat} ${styles.statBest}` : styles.stat}
          >
            <b>{result.ms.toFixed(1)}</b> ms
          </span>
          <span className={styles.stat}>
            <b>{result.queries}</b> {result.queries === 1 ? 'query' : 'queries'}
          </span>
          <span className={styles.stat}>
            <b>{journeys.length}</b> found
          </span>
          {result.preparedMs !== undefined && (
            <span className={styles.stat} title="Once for each date, and not in the time beside it">
              date prepared in <b>{(result.preparedMs / 1000).toFixed(1)}</b> s
            </span>
          )}
        </div>
      </div>

      <div className={styles.body}>
        {result.error && <div className={styles.empty}>{result.error}</div>}
        {!result.error && journeys.length === 0 && (
          <div className={styles.empty}>no itinerary within the current constraints</div>
        )}
        {result.note && <div className={styles.empty}>{result.note}</div>}
        {journeys.map((journey, index) => {
          const selected = selectedIndex === index;
          const key = `${planner.id}|${index}`;
          const open = expanded.has(key);
          const first = journey.legs[0];
          const last = journey.legs[journey.legs.length - 1];
          return (
            <div
              // Journeys are identified by their departure/arrival/changes triple.
              key={`${journey.dep}-${journey.arr}-${journey.transfers}`}
              className={selected ? `${styles.journey} ${styles.journeyOn}` : styles.journey}
            >
              {/* The summary selects the journey and opens its legs; the legs below are their own
                  buttons, so the row itself cannot be one. */}
              <button
                type="button"
                className={styles.select}
                aria-expanded={open}
                onClick={() => {
                  onSelect({ planner: planner.id, index });
                  onToggle(key);
                }}
              >
                <div className={styles.journeyHead}>
                  <span className={styles.chevron}>{open ? '▾' : '▸'}</span>
                  <span className={styles.clock}>{formatTime(journey.dep)}</span>
                  <span className={styles.arrow}>→</span>
                  <span className={styles.clock}>{formatTime(journey.arr)}</span>
                  <span className={styles.spacer} />
                  <span className={styles.duration}>
                    {formatDuration(journey.duration)} · {journey.transfers} chg
                    {journey.footLegs > 0 && ` · ${journey.footLegs}✱`}
                  </span>
                </div>
                {first && last && (
                  <div className={styles.ends}>
                    {stations.name(first.from)} → {stations.name(last.to)}
                  </div>
                )}
                <RouteStrip journey={journey} />
              </button>
              {open && (
                <LegList
                  journey={journey}
                  expanded={expanded}
                  keyFor={(legIndex) => `${key}|${legIndex}`}
                  onToggle={(legKey) => {
                    onSelect({ planner: planner.id, index });
                    onToggle(legKey);
                  }}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
});

/**
 * The journey as a bar: one segment per leg, as long as the leg takes, in its operator's colour, with
 * a dot and the station's code where each one starts and ends. A change between trains at one
 * station shares its dot; a walk or a Tube ride between two is a dashed segment of its own.
 */
function RouteStrip({ journey }: { journey: Journey }) {
  const stations = useStations();

  return (
    <div className={styles.strip}>
      {journey.legs.map((leg, i) => {
        const previous = journey.legs[i - 1];
        const train = isTrainLeg(leg);
        return (
          <span
            key={`${leg.from}-${leg.to}-${leg.dep}`}
            className={train ? styles.segment : `${styles.segment} ${styles.segmentChange}`}
            style={
              {
                '--o': train ? operatorColor(leg.toc) : undefined,
                flexGrow: Math.max(leg.arr - leg.dep, 1),
              } as React.CSSProperties
            }
            title={`${stations.name(leg.from)} → ${stations.name(leg.to)}${train ? ` · ${leg.operator}` : ''}`}
          >
            {(!previous || previous.to !== leg.from) && (
              <b className={styles.stopStart}>{stations.short(leg.from)}</b>
            )}
            <b className={styles.stopEnd}>{stations.short(leg.to)}</b>
          </span>
        );
      })}
    </div>
  );
}
