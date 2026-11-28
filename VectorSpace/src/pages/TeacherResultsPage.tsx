/**
 * @file        TeacherResultsPage.tsx
 * @project     VectorSpace
 * @author      Chloe Lau Rey En
 * @author      Goh Pin Kai
 * @brief       Teacher Results tab: pick one of the projects sent to a class; it opens on the
 *              whole class (published count, visits, where the class is at, who is waiting),
 *              then any published museum from the list or the Visits by student bars.
 *              Shown inside TeacherLayout.
 *
 *              Laid out like the designer's prototype (V3.06 Results). Visits come from
 *              GET /analytics/visits; average visit, reached room 2, cards opened and most clicked
 *              come from assignment analytics (GET /analytics/overview for the class,
 *              GET /projects/{id}/analytics/summary for one museum), which the visitor's page
 *              records (src/analytics/visitTracker.ts). Nothing counts the owner's own views.
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/

import { useMemo, useState } from "react";
import { useLocation } from "react-router";
import { ChevronLeft, Users } from "lucide-react";
import { apiUrl } from "../api/client";
import {
  getAnalyticsSummary,
  getClassOverview,
  listMuseumVisits,
  listMyProjects,
  listStudentMuseums,
  type AnalyticsSummary,
  type ClassUsage,
  type MuseumVisits,
  type Project,
} from "../api/projects";
import { useLoad } from "../api/useLoad";
import { useSession } from "../session/session";
import "./TeacherResultsPage.css";

type Range = "Last 7 days" | "Last 30 days" | "All time";
const ranges: Range[] = ["Last 7 days", "Last 30 days", "All time"];
const rangeDays: Record<Range, number | undefined> = {
  "Last 7 days": 7,
  "Last 30 days": 30,
  "All time": undefined,
};

type Stage = "published" | "waiting" | "building" | "not-started";

const stages: { stage: Stage; label: string; colour: string }[] = [
  { stage: "published", label: "Published", colour: "results-status-published" },
  { stage: "waiting", label: "Waiting for approval", colour: "results-status-waiting" },
  { stage: "building", label: "Building", colour: "results-status-building" },
  { stage: "not-started", label: "Not started", colour: "results-status-not-started" },
];

// where one student's copy is: a copy is "not started" until the student saves it themselves
const stageOf = (copy: Project): Stage => {
  if (copy.status === "published") return "published";
  if (copy.review_status === "waiting") return "waiting";
  if (copy.saved_by_name && copy.saved_by_name === copy.created_by_name) return "building";
  return "not-started";
};

const shareLabel: Record<string, string> = {
  public: "Anyone, listed on the showcase",
  unlisted: "Anyone with the link",
  sign_in_only: "Signed-in classmates only",
};

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

const dateLabel = (iso: string, withWeekday = false) => {
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-GB", {
    ...(withWeekday ? { weekday: "long" } : {}),
    day: "numeric",
    month: "short",
  });
};

// the last 7 days' short names, oldest first, today last
const lastSevenDays = (): string[] =>
  Array.from({ length: 7 }, (_, index) => {
    const day = new Date();
    day.setDate(day.getDate() - (6 - index));
    return index === 6 ? "Today" : day.toLocaleDateString("en-GB", { weekday: "short" });
  });

// "3m 41s"; a visit with no time reported yet shows a dash
const duration = (seconds: number) => {
  if (!seconds) return "-";
  const whole = Math.round(seconds);
  return whole < 60 ? `${whole}s` : `${Math.floor(whole / 60)}m ${whole % 60}s`;
};

const percent = (value: number) => `${Math.round(value)}%`;

// ── Small pieces ─────────────────────────────────────────────────────────

function StatTile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="results-tile">
      <span className="results-tile-label">{label}</span>
      <strong>{value}</strong>
      <span className="results-tile-sub">{sub}</span>
    </div>
  );
}

type Museum = { copy: Project; visits: number; days: number[] };

// the whole class: tiles, visits by student, where the class is at, most clicked across the class
function ClassResults({
  copies,
  museums,
  usage,
  onPickStudent,
}: {
  copies: Project[];
  museums: Museum[];
  usage: ClassUsage | undefined;
  onPickStudent: (id: string) => void;
}) {
  const counts = stages.map((item) => ({
    ...item,
    count: copies.filter((copy) => stageOf(copy) === item.stage).length,
  }));
  const waiting = copies.filter((copy) => stageOf(copy) === "waiting");
  const totalVisits = museums.reduce((sum, museum) => sum + museum.visits, 0);
  const mostVisits = Math.max(1, ...museums.map((museum) => museum.visits));

  return (
    <>
      <div className="results-tiles">
        <StatTile
          label="Museums published"
          value={`${museums.length} of ${copies.length}`}
          sub={waiting.length ? `${waiting.length} waiting for you to approve` : "none waiting for you"}
        />
        <StatTile label="Visits" value={String(totalVisits)} sub="across all published museums" />
        <StatTile label="Average visit" value={duration(usage?.average_seconds ?? 0)} sub="time spent inside" />
        <StatTile label="Reached room 2" value={percent(usage?.reached_second_room_pct ?? 0)} sub="walked through the door" />
      </div>

      <div className="results-class-grid">
        <div className="results-chart results-visits-card">
          <div className="results-chart-head">
            <h3 className="results-chart-title">Visits by student</h3>
            {museums.length > 0 && (
              <span className="results-chart-hint">Click a name to see their museum</span>
            )}
          </div>
          {museums.length === 0 ? (
            <p className="results-chart-note">
              Nobody's museum is published yet. Approve one from Review and it shows here.
            </p>
          ) : (
            <ul className="results-bars">
              {museums.map((museum) => (
                <li key={museum.copy.id}>
                  <button
                    type="button"
                    className="results-student-row"
                    onClick={() => onPickStudent(museum.copy.id)}
                  >
                    <span className="results-student-name">{museum.copy.created_by_name}</span>
                    <span className="results-bar-track">
                      <span
                        className="results-bar-fill"
                        style={{ width: `${(museum.visits / mostVisits) * 100}%` }}
                      />
                    </span>
                    <span className="results-bar-value">{museum.visits}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="results-chart">
          <h3 className="results-chart-title">Where the class is at</h3>
          <div className="results-status-bar">
            {counts
              .filter((item) => item.count > 0)
              .map((item) => (
                <span key={item.stage} className={item.colour} style={{ flex: item.count }} />
              ))}
          </div>
          <ul className="results-status-legend">
            {counts.map((item) => (
              <li key={item.stage}>
                <span className={`results-status-dot ${item.colour}`} />
                {item.label}
                <strong>{item.count}</strong>
              </li>
            ))}
          </ul>
        </div>

        <div className="results-chart">
          <h3 className="results-chart-title">Most clicked across the class</h3>
          {!usage || usage.top_clicks.length === 0 ? (
            <p className="results-chart-note">No exhibit has been clicked yet.</p>
          ) : (
            <ul className="results-top-list">
              {usage.top_clicks.slice(0, 4).map((item) => (
                <li key={item.object_id}>
                  <span className="results-top-name">{item.name}</span>
                  <span className="results-top-where">in {plural(item.museums, "museum")}</span>
                  <strong>{item.clicks}</strong>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  );
}

// one student's museum: tiles, most clicked exhibits, visits per day
function StudentResults({ museum, usage }: { museum: Museum; usage: AnalyticsSummary | undefined }) {
  const dayNames = lastSevenDays();
  const mostInADay = Math.max(1, ...museum.days);
  const clicks = Object.entries(usage?.hotspot_clicks ?? {})
    .map(([id, count]) => ({ id, name: usage?.names[id] ?? id, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);
  const mostClicks = Math.max(1, ...clicks.map((item) => item.count));

  return (
    <>
      <div className="results-tiles">
        <StatTile label="Visits" value={String(museum.visits)} sub="people who opened the link" />
        <StatTile label="Average visit" value={duration(usage?.average_seconds ?? 0)} sub="time spent inside" />
        <StatTile label="Reached room 2" value={percent(usage?.reached_second_room_pct ?? 0)} sub="walked through the door" />
        <StatTile label="Cards opened" value={String(usage?.cards_opened ?? 0)} sub="fact cards read" />
      </div>

      <div className="results-charts">
        <div className="results-chart">
          <h3 className="results-chart-title">Most clicked exhibits</h3>
          {clicks.length === 0 ? (
            <p className="results-chart-note">No exhibit has been clicked yet.</p>
          ) : (
            <ul className="results-bars">
              {clicks.map((item) => (
                <li key={item.id} className="results-bar-row">
                  <span>{item.name}</span>
                  <span className="results-bar-track">
                    <span className="results-bar-fill" style={{ width: `${(item.count / mostClicks) * 100}%` }} />
                  </span>
                  <span className="results-bar-value">{item.count}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="results-chart-note">Clicks on each exhibit's fact card or reaction.</p>
        </div>

        <div className="results-chart">
          <h3 className="results-chart-title">Visits per day</h3>
          <div className="results-days">
            {museum.days.map((count, index) => (
              <div key={dayNames[index]} className="results-day">
                <span className="results-day-value">{count}</span>
                <span
                  className="results-day-bar"
                  style={{ height: `${(count / mostInADay) * 100}%` }}
                />
                <span className="results-day-label">{dayNames[index]}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

// ── The page ─────────────────────────────────────────────────────────────

export default function TeacherResultsPage() {
  const { getToken } = useSession();
  const location = useLocation();
  // See results on the teacher home names the project to open on
  const askedFor = (location.state as { projectId?: string } | null)?.projectId;

  const [range, setRange] = useState<Range>("Last 7 days");
  const [projectId, setProjectId] = useState<string | null>(askedFor ?? null);
  // null = the whole class, otherwise one student's museum
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const own = useLoad(() => (apiUrl ? listMyProjects(getToken) : Promise.resolve([])), "results-projects");
  const students = useLoad(
    () => (apiUrl ? listStudentMuseums(getToken) : Promise.resolve([])),
    "results-copies",
  );
  const visits = useLoad(
    () => (apiUrl ? listMuseumVisits(getToken, rangeDays[range]) : Promise.resolve([] as MuseumVisits[])),
    `results-visits-${range}`,
  );

  // the projects sent to students, most published first
  const sentProjects = useMemo(
    () =>
      (own.data ?? [])
        .filter((project) => project.sent && project.status !== "archived")
        .sort((a, b) => (b.published_copies ?? 0) - (a.published_copies ?? 0)),
    [own.data],
  );
  const project = sentProjects.find((item) => item.id === projectId) ?? sentProjects[0];

  // this project's copies, and its published ones with their visits, most visited first
  const copies = useMemo(() => {
    const ids = new Set(project?.assignment_ids ?? []);
    return (students.data ?? [])
      .filter((copy) => copy.assignment_id && ids.has(copy.assignment_id))
      .sort((a, b) => a.created_by_name.localeCompare(b.created_by_name));
  }, [project, students.data]);
  const museums: Museum[] = useMemo(() => {
    const byProject = new Map((visits.data ?? []).map((row) => [row.project_id, row]));
    return copies
      .filter((copy) => copy.status === "published")
      .map((copy) => ({
        copy,
        visits: byProject.get(copy.id)?.visits ?? 0,
        days: byProject.get(copy.id)?.last_7_days ?? [0, 0, 0, 0, 0, 0, 0],
      }))
      .sort((a, b) => b.visits - a.visits);
  }, [copies, visits.data]);

  const selected = museums.find((museum) => museum.copy.id === selectedId);

  // assignment analytics: the class across this project's published museums, or the one picked
  const museumIds = museums.map((museum) => museum.copy.id).join(",");
  const classUsage = useLoad(
    () =>
      apiUrl && museumIds
        ? getClassOverview(getToken, { projectIds: museumIds.split(","), days: rangeDays[range] })
        : Promise.resolve(undefined),
    `results-overview-${range}-${museumIds}`,
  );
  const museumUsage = useLoad(
    () => (apiUrl && selectedId ? getAnalyticsSummary(getToken, selectedId, rangeDays[range]) : Promise.resolve(undefined)),
    `results-summary-${range}-${selectedId ?? ""}`,
  );
  const problem = own.error ?? students.error ?? visits.error;
  const loading = own.loading || students.loading;

  const pickProject = (id: string) => {
    setProjectId(id);
    setSelectedId(null);
  };

  if (!apiUrl || (!loading && !problem && !project)) {
    return (
      <main className="results">
        <section className="results-list-panel">
          <h1 className="results-list-title">Results</h1>
          <p className="results-list-sub">Published projects show here, most visited first.</p>
        </section>
        <section className="results-detail-panel">
          <header className="results-detail-header">
            <div className="results-detail-heading">
              <div>
                <h2 className="results-detail-title">No results yet</h2>
                <p className="results-detail-sub">
                  {apiUrl
                    ? "Assign a project to a class from Classes. Its results show here once students start."
                    : "Results need the database: set VITE_API_URL."}
                </p>
              </div>
            </div>
          </header>
        </section>
      </main>
    );
  }

  return (
    <main className="results">
      <section className="results-list-panel">
        {sentProjects.length > 1 ? (
          <select
            className="results-project-picker"
            aria-label="Project"
            value={project?.id ?? ""}
            onChange={(event) => pickProject(event.target.value)}
          >
            {sentProjects.map((item) => (
              <option key={item.id} value={item.id}>
                {item.class_name ? `${item.class_name} · ${item.name}` : item.name}
              </option>
            ))}
          </select>
        ) : (
          <h1 className="results-list-title">
            {project ? (project.class_name ? `${project.class_name} · ${project.name}` : project.name) : "Results"}
          </h1>
        )}
        <p className="results-list-sub">Start with the whole class, then pick a student.</p>

        <button
          type="button"
          className={
            selectedId === null
              ? "results-item results-class-item results-item-selected"
              : "results-item results-class-item"
          }
          onClick={() => setSelectedId(null)}
        >
          <span className="results-class-icon">
            <Users size={16} />
          </span>
          <strong>Whole class</strong>
          <span>{plural(copies.length, "student")}</span>
        </button>

        <h2 className="results-list-label">Published · most visited first</h2>

        <div className="results-list">
          {museums.length === 0 && !loading && (
            <p className="results-list-sub">None published yet.</p>
          )}
          {museums.map((museum) => (
            <button
              key={museum.copy.id}
              type="button"
              className={museum.copy.id === selectedId ? "results-item results-item-selected" : "results-item"}
              onClick={() => setSelectedId(museum.copy.id)}
            >
              <strong>{museum.copy.created_by_name}</strong>
              <span>{plural(museum.visits, "visit")}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="results-detail-panel">
        <header className="results-detail-header">
          <div className="results-detail-heading">
            {selected && (
              <button
                type="button"
                className="results-back"
                aria-label="Back to the whole class"
                onClick={() => setSelectedId(null)}
              >
                <ChevronLeft size={18} />
              </button>
            )}
            <div>
              <h2 className="results-detail-title">
                {selected
                  ? `${selected.copy.created_by_name.split(" ")[0]}'s ${selected.copy.name}`
                  : project
                    ? project.class_name
                      ? `${project.class_name} · ${project.name}`
                      : project.name
                    : "Loading results"}
              </h2>
              <p className="results-detail-sub">
                {selected
                  ? `Published · ${shareLabel[selected.copy.share_with ?? ""] ?? "Signed-in classmates only"}`
                  : [`Whole class · ${plural(copies.length, "student")}`, project?.due_at && `due ${dateLabel(project.due_at, true)}`]
                      .filter(Boolean)
                      .join(" · ")}
              </p>
            </div>
          </div>

          <div className="results-range" role="group" aria-label="Date range">
            {ranges.map((item) => (
              <button
                key={item}
                type="button"
                className={item === range ? "results-range-option results-range-selected" : "results-range-option"}
                onClick={() => setRange(item)}
              >
                {item}
              </button>
            ))}
          </div>
        </header>

        {problem ? (
          <p className="results-chart-note">Couldn't load the results: {problem}</p>
        ) : selected ? (
          <StudentResults museum={selected} usage={museumUsage.data ?? undefined} />
        ) : (
          <ClassResults
            copies={copies}
            museums={museums}
            usage={classUsage.data ?? undefined}
            onPickStudent={setSelectedId}
          />
        )}
      </section>
    </main>
  );
}
