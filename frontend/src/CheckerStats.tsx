import { Fragment, useState } from "react";
import { ChartColumn, CalendarDays, Layers, Clock3, Eye, Users, Clapperboard } from "lucide-react";
import type { Video } from "./CheckerMedia";
import "./checker-stats.css";

const format = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const number = (value: number | null) => value === null ? "—" : format.format(value);
const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const hour = 3600000;

function duration(seconds: number) {
  const mins = Math.round(seconds / 60);
  if (!mins) return "<1m";
  return mins < 60 ? mins + "m" : Math.floor(mins / 60) + "h " + mins % 60 + "m";
}

function mean(values: number[]) {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

export function getStats(videos: Video[]) {
  const past = videos
    .filter((v) => !v.live && v.duration !== null && v.duration > 0)
    .map((v) => ({
      ...v,
      duration: v.duration!,
      time: Date.parse(v.startedAt.includes(" ") ? v.startedAt.replace(" ", "T") + "Z" : v.startedAt),
    }))
    .sort((a, b) => a.time - b.time);
  const count = past.length;
  const viewers = past.flatMap((v) => v.viewers ?? []);
  const views = past.flatMap((v) => v.views ?? []);
  const seconds = past.reduce((total, v) => total + v.duration, 0);
  const weeks = count ? (past[count - 1].time - past[0].time) / (168 * hour) : 0;
  return {
    past, count, seconds,
    hours: count ? seconds / 3600 : null,
    weekly: count && Number.isFinite(weeks) ? count / Math.max(1, weeks) : null,
    average: mean(viewers),
    best: viewers.length ? Math.max(...viewers) : null,
    vod: mean(views),
  };
}

type Stats = ReturnType<typeof getStats>;

function ViewersChart({ past, average, best }: Stats) {
  const [selected, select] = useState<number | null>(null);
  const active = selected === null ? null : past[selected];
  const ceiling = Math.max(2, Math.ceil((best ?? 0) / 2) * 2);
  const date = (v: Stats["past"][number]) => Number.isFinite(v.time) ? shortDate.format(v.time) : "—";
  return (
    <section className="cs-panel">
      <h3><ChartColumn />Viewers per stream</h3>
      {average === null ? <p>Viewer counts unavailable.</p> : <>
        <div className="cs-detail">
          {active ? <><b>{number(active.viewers)}</b>{date(active)} · {active.title}</> :
            <><b>{number(average)} avg</b> Last recorded viewer counts</>}
        </div>
        <div className="cs-plot">
          <div className="cs-axis">{[ceiling, ceiling / 2, 0].map(value => <span key={value}>{number(value)}</span>)}</div>
          <div className="cs-bars" onMouseLeave={() => select(null)}>
            {past.map((v, i) => (
              <button key={i} type="button" aria-label={date(v) + ", " + v.title + ", viewers " + number(v.viewers)}
                onMouseEnter={() => select(i)} onClick={() => select(i)}
                onFocus={() => select(i)} onBlur={() => select(null)}>
                <span className={v.viewers === null ? "cs-missing" : ""}
                  style={{ height: ((v.viewers ?? 0) / ceiling) * 100 + "%" }} />
              </button>
            ))}
            <div className="cs-mean" style={{ bottom: average / ceiling * 100 + "%" }} />
            <div className="cs-dates"><span>{date(past[0])}</span>{past.length > 1 && <span>{date(past[past.length - 1])}</span>}</div>
          </div>
        </div>
      </>}
    </section>
  );
}

function Schedule({ past }: Pick<Stats, "past">) {
  const [active, setActive] = useState<number | null>(null);
  const slots = Array<number>(168).fill(0);
  for (const v of past) {
    for (let t = v.time; t < v.time + v.duration * 1000; t += hour) {
      const d = new Date(t);
      slots[((d.getDay() + 6) % 7) * 24 + d.getHours()]++;
    }
  }
  const max = Math.max(1, ...slots);
  const label = (i: number) => days[Math.floor(i / 24)] + " " + String(i % 24).padStart(2, "0") + ":00 · " +
    slots[i] + (slots[i] === 1 ? " stream" : " streams");
  return (
    <section className="cs-panel">
      <h3><CalendarDays />Usual streaming hours</h3>
      <div className="cs-detail">{active === null ? "Local time · " + Intl.DateTimeFormat().resolvedOptions().timeZone : label(active)}</div>
      <div className="cs-week" onMouseLeave={() => setActive(null)}>
        {days.map((day, row) => (
          <Fragment key={day}>
            <span>{day}</span>
            {slots.slice(row * 24, row * 24 + 24).map((count, col) => {
              const i = row * 24 + col;
              return <button key={i} type="button" aria-label={label(i)} tabIndex={i === 0 ? 0 : -1}
                onMouseEnter={() => setActive(i)} onClick={() => setActive(i)}
                onFocus={() => setActive(i)} onBlur={() => setActive(null)}
                onKeyDown={(event) => {
                  const offsets: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowUp: -24, ArrowDown: 24 };
                  const offset = offsets[event.key];
                  if (!offset) return;
                  event.preventDefault();
                  event.currentTarget.parentElement?.querySelectorAll("button")[(i + offset + 168) % 168].focus();
                }}>
                {count > 0 && <span style={{ opacity: 0.18 + 0.82 * count / max }} />}
              </button>;
            })}
          </Fragment>
        ))}
        {[0, 4, 8, 12, 16, 20].map(h => <span className="cs-hour" key={h} style={{ gridColumn: (h + 2) + " / span 4" }}>{String(h).padStart(2, "0")}</span>)}
      </div>
    </section>
  );
}

function Categories({ past, seconds }: Stats) {
  const totals = new Map<string, number>();
  for (const v of past) {
    const name = v.category || "Uncategorized";
    totals.set(name, (totals.get(name) ?? 0) + v.duration);
  }
  return (
    <section className="cs-panel">
      <h3><Layers />Time by category</h3>
      <div className="cs-categories">
        {Array.from(totals).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name, time]) => {
          const pct = time * 100 / seconds;
          return <div key={name}>
            <strong title={name}>{name}</strong>
            <span>{duration(time)}</span>
            <b>{pct < 0.1 ? "<0.1" : +pct.toFixed(1)}%</b>
            <div><span style={{ width: pct + "%" }} /></div>
          </div>;
        })}
      </div>
    </section>
  );
}

export function CheckerStats({ videos, topClip }: { videos: Video[] | null; topClip: number | null }) {
  const stats = getStats(videos ?? []);
  const { count, seconds, best, vod } = stats;
  return (
    <div className="cs-stats">
      <section className="cs-panel">
        <h3>Channel stats</h3>
        <p>{!videos ? "Kick couldn’t load recent broadcasts." : !count ? "No completed streams yet." :
          count === 1 ? "Based on the last completed stream." : "Based on the last " + count + " completed streams."}</p>
        <div className="cs-summary">
          {count > 0 && <>
            <div><Clock3 />Avg. stream length<strong>{duration(seconds / count)}</strong></div>
            <div><Eye />Avg. VOD views<strong>{number(vod)}</strong></div>
            <div><Users />Highest recorded count<strong>{number(best)}</strong></div>
          </>}
          {(count > 0 || topClip !== null) && <div><Clapperboard />Top clip views · all time<strong>{number(topClip)}</strong></div>}
        </div>
      </section>
      {count > 0 && <>
        <div className="cs-charts">
          <ViewersChart {...stats} />
          <Schedule past={stats.past} />
        </div>
        <Categories {...stats} />
      </>}
    </div>
  );
}
