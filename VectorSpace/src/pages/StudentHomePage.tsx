/**
 * @file        StudentHomePage.tsx
 * @project     VectorSpace
 * @author      Chloe Lau Rey En
 * @contributor Weian Ching (notifications: the bell's feed, the approved banner and pop-up)
 * @brief       Student home: greeting, the project assigned by the teacher
 *              (with Start building / Keep building / Fix my project, which
 *              opens the editor), the student's other projects, and the
 *              notification bell in the top bar. Uses the shared
 *              LandingPageTopBar. Everything shown comes from the API: the
 *              assigned project, its task, due date and teacher (assignments),
 *              and its status chip: Waiting for approval or Sent back from its
 *              newest hand-in, otherwise Published, Building or Not started.
 *              The bell shows the student's notifications (GET /me/notifications),
 *              loaded on open and every 60 s while the page is visible; opening
 *              the bell marks them seen. The banner shows the newest sent-back
 *              (amber) or approved (green) result not opened yet; opening its
 *              pop-up marks it read, which clears the banner. A sent-back hand-in
 *              from before notifications existed still shows its banner from the
 *              project's review status.
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/

import { useState, useEffect } from "react";
import { useNavigate } from "react-router";
import { useSession } from "../session/session";
import { LandingPageTopBar } from "../ui/LandingPageTopBar";
import { MuseumPreview } from "../ui/museumPreview";
import { NotificationBell, type AppNotification } from "../ui/NotificationBell";
import { listMyProjects, type Project } from "../api/projects";
import { useLoad } from "../api/useLoad";
import { apiUrl } from "../api/client";
import {
  bannerNotification,
  bannerText,
  getMyNotifications,
  markNotificationRead,
  markNotificationsSeen,
  shareLink,
  toBellItems,
  type StudentNotification,
} from "../api/notifications";
import { AlertTriangle, Check, X } from "lucide-react";
import "./StudentHomePage.css";

// how often the feed is asked again while the page is visible
const POLL_MS = 60_000;

const isReview = (n: StudentNotification) => n.kind === "sent_back" || n.kind === "approved";

// the chip on the assigned project: published, waiting for the teacher, sent back by them,
// untouched since the teacher sent it, or being built
const statusLabel = (project: Project): string => {
  // a published museum stays published while an update waits or after one is sent back
  if (project.status === "published") return project.review_status === "waiting" ? "Update waiting" : "Published";
  if (project.review_status === "sent_back") return "Sent back";
  if (project.review_status === "waiting") return "Waiting for approval";
  if (project.status === "archived") return "Archived";
  if (project.current_revision === 0) return "Not started";
  // a copy the teacher sent is saved once, by the teacher; the student's first save makes it theirs
  return project.saved_by_name === project.created_by_name
    ? "Building"
    : "Not started";
};

// the status chip's colour, from the manual's chip colours
const STATUS_CHIP: Record<string, string> = {
  "Sent back": "student-home-chip-red",
  "Waiting for approval": "student-home-chip",
  "Update waiting": "student-home-chip-green",
  Published: "student-home-chip-green",
  Building: "student-home-chip-purple",
  "Not started": "student-home-chip-muted",
};

// "Due Friday" when it's within a week, otherwise "Due 30 Oct"
const dueLabel = (iso: string): string => {
  const [year, month, day] = iso.split("-").map(Number);
  const due = new Date(year, month - 1, day);
  const days = Math.ceil((due.getTime() - Date.now()) / 86_400_000);
  if (days >= 0 && days < 7)
    return `Due ${due.toLocaleDateString("en-GB", { weekday: "long" })}`;
  return `Due ${due.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
};

// "today", "yesterday" or "3 days ago", from an ISO date string
const daysAgo = (iso: string): string => {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
};

export default function StudentHomePage() {
  const { signOut, displayName, getToken } = useSession();
  const {
    data: projects,
    error,
    loading,
  } = useLoad(() => listMyProjects(getToken), "my-projects");
  const firstName = displayName.split(" ")[0];
  const navigate = useNavigate();

  // the student's notifications; the bell's dot shows while any are unseen
  const [feed, setFeed] = useState<StudentNotification[]>([]);
  const [unseen, setUnseen] = useState(0);
  const [now, setNow] = useState(() => new Date());

  // loaded on open, then every 60 s and on coming back to the tab, while the page is visible
  useEffect(() => {
    if (!apiUrl) return; // the offline role picker has no API, so no notifications
    let alive = true;
    const load = () => {
      getMyNotifications(getToken)
        .then((answer) => {
          if (!alive) return;
          setFeed(answer.items);
          setUnseen(answer.unseen);
          setNow(new Date());
        })
        .catch(() => undefined); // keep what is shown; the next poll tries again
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    load();
    const timer = window.setInterval(onVisible, POLL_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [getToken]);

  // opening the bell: everything listed is seen, so the dot clears
  const openBell = () => {
    if (unseen === 0) return;
    setUnseen(0);
    const at = new Date().toISOString();
    setFeed((items) => items.map((n) => (n.seen_at ? n : { ...n, seen_at: at })));
    if (apiUrl) markNotificationsSeen(getToken).catch(() => undefined);
  };

  // opening one: it is read, so its row loses the tint and its banner clears
  const markRead = (n: StudentNotification) => {
    if (n.read_at) return;
    const at = new Date().toISOString();
    setFeed((items) =>
      items.map((item) => (item.id === n.id ? { ...item, read_at: at, seen_at: item.seen_at ?? at } : item)),
    );
    if (apiUrl) markNotificationRead(getToken, n.id).catch(() => undefined);
  };

  // the pop-up: a review notification, or "legacy" for a sent-back hand-in with no notification
  const [dialog, setDialog] = useState<StudentNotification | "legacy" | null>(null);
  const [copied, setCopied] = useState(false);

  const openNotice = (n: StudentNotification) => {
    markRead(n);
    setCopied(false);
    setDialog(n);
  };

  useEffect(() => {
    if (!dialog) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDialog(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [dialog]);

  // the student's projects, without archived ones
  const myProjects = (projects ?? []).filter((p) => p.status !== "archived");

  // the project the teacher assigned; until every student has one, fall back to the newest draft
  const assignedProject =
    myProjects.find((p) => p.assignment_id) ??
    myProjects.find((p) => p.status === "draft");

  // everything except the assigned one goes under "Your other projects"
  const otherProjects = myProjects.filter((p) => p.id !== assignedProject?.id);

  // the assigned project's status, and whether the teacher sent it back
  const status = assignedProject ? statusLabel(assignedProject) : "";
  const sentBack = status === "Sent back";
  const teacher = assignedProject?.assigned_by_name ?? "Your teacher";

  // the banner: the newest review result not opened yet. A sent-back project with no review
  // notification at all (sent back before notifications existed) keeps the old banner.
  const reviewNotice = bannerNotification(feed);
  const legacySentBack =
    sentBack && !feed.some((n) => isReview(n) && n.project_id === assignedProject?.id);

  // a bell row: a review opens its pop-up; a reminder or a new project opens the project
  const selectNotification = (item: AppNotification) => {
    const n = feed.find((f) => f.id === item.id);
    if (!n) return;
    if (isReview(n)) return openNotice(n);
    markRead(n);
    if (n.project_id) navigate(`/editor/${n.project_id}`);
  };

  // what the pop-up shows
  const notice = dialog && dialog !== "legacy" ? dialog : null;
  const noticeTeacher = notice?.payload.teacher || teacher;
  const noticeTitle = notice?.payload.title || assignedProject?.name || "project";
  const noticeComment = notice ? notice.payload.comment : assignedProject?.review_comment;
  const noticeGrade = notice ? notice.payload.grade : assignedProject?.review_grade;
  const noticeProjectId = notice?.project_id ?? assignedProject?.id;
  const noticeLink =
    notice?.kind === "approved" && notice.payload.slug ? shareLink(notice.payload.slug) : null;

  const copyLink = async () => {
    if (!noticeLink) return;
    try {
      await navigator.clipboard.writeText(noticeLink);
      setCopied(true);
    } catch {
      setCopied(false); // clipboard blocked: the link can still be selected by hand
    }
  };

  return (
    <div className="student-home">
      <LandingPageTopBar
        userName={firstName}
        userSubline="Student"
        onSignOut={signOut}
        actions={
          <NotificationBell
            notifications={toBellItems(feed, now)}
            unread={unseen > 0}
            onOpen={openBell}
            onSelect={selectNotification}
            footer="Grades show only to you, your teacher and VThere staff."
          />
        }
      />
      <main className="student-home-content">
        <h1 className="student-home-greeting">Hi {firstName}</h1>
        {!error && (
          <p className="student-home-lead">
            {loading
              ? "Loading your projects…"
              : sentBack
                ? `${teacher} left you a comment on your project.`
                : assignedProject
                  ? "You have a project waiting for you."
                  : "No projects yet. Your teacher will send you one."}
          </p>
        )}

        {reviewNotice && (
          <div
            className={`student-home-banner${reviewNotice.kind === "approved" ? " student-home-banner-approved" : ""}`}
            role="status"
          >
            <span className="student-home-banner-icon">
              {reviewNotice.kind === "approved" ? <Check size={18} /> : <AlertTriangle size={18} />}
            </span>
            <span className="student-home-banner-text">{bannerText(reviewNotice).text}</span>
            <button
              type="button"
              className="student-home-banner-button"
              onClick={() => openNotice(reviewNotice)}
            >
              {bannerText(reviewNotice).button}
            </button>
          </div>
        )}

        {!reviewNotice && legacySentBack && assignedProject && (
          <div className="student-home-banner" role="status">
            <span className="student-home-banner-icon">
              <AlertTriangle size={18} />
            </span>
            <span className="student-home-banner-text">
              {teacher} sent your {assignedProject.name} back with a comment.
            </span>
            <button
              type="button"
              className="student-home-banner-button"
              onClick={() => setDialog("legacy")}
            >
              See comment
            </button>
          </div>
        )}

        {assignedProject?.assigned_by_name && (
          <h2 className="student-home-label">
            From {assignedProject.assigned_by_name}
          </h2>
        )}

        {assignedProject && (
          <article className="student-home-assigned">
            <div className="student-home-assigned-image">
              <MuseumPreview title={assignedProject.name} />
            </div>

            <div className="student-home-assigned-info">
              <div className="student-home-chips">
                {assignedProject.due_at && (
                  <span className="student-home-chip">
                    {dueLabel(assignedProject.due_at)}
                  </span>
                )}
                <span
                  className={`student-home-chip ${STATUS_CHIP[status] ?? ""}`}
                >
                  {status}
                </span>
              </div>

              <h3 className="student-home-assigned-title">
                {assignedProject.name}
              </h3>

              {assignedProject.task && (
                <p className="student-home-task">{assignedProject.task}</p>
              )}
              {assignedProject.template_name && (
                <p className="student-home-template">
                  Starts from {assignedProject.template_name}
                </p>
              )}

              <div className="student-home-start-actions">
                <button
                  type="button"
                  className="student-home-start"
                  onClick={() => navigate(`/editor/${assignedProject.id}`)}
                >
                  {status === "Not started"
                    ? "Start building"
                    : sentBack
                      ? "Fix my project"
                      : status === "Published" || status === "Update waiting"
                        ? "Open my project"
                        : "Keep building"}
                </button>
                {/* the share link: the version the teacher approved, exactly as visitors see it */}
                {assignedProject.status === "published" && assignedProject.slug && (
                  <button
                    type="button"
                    className="student-home-start student-home-start-secondary"
                    onClick={() => navigate(`/visit/${assignedProject.slug}`)}
                  >
                    View live
                  </button>
                )}
              </div>
            </div>
          </article>
        )}

        {error && <p role="alert">Could not load your projects.</p>}

        {otherProjects.length > 0 && (
          <section className="student-home-all">
            <h2 className="student-home-all-title">
              All projects ({otherProjects.length})
            </h2>
            <div className="student-home-all-list">
              {!loading && otherProjects.length === 0 && (
                <p className="student-home-empty">No other projects yet.</p>
              )}
              {otherProjects.map((project) => {
                const rowStatus = statusLabel(project);
                const published = rowStatus === "Published" || rowStatus === "Update waiting";
                return (
                  <div key={project.id} className="student-home-row">
                    {project.assigned_by_name && (
                      <span className="student-home-from">
                        From {project.assigned_by_name}
                      </span>
                    )}
                    <span className="student-home-row-name">
                      {project.name}
                    </span>
                    <span
                      className={
                        published
                          ? "student-home-row-details student-home-row-details-published"
                          : "student-home-row-details"
                      }
                    >
                      {published
                        ? `Published${project.review_grade ? ` · Grade ${project.review_grade}` : ""}${rowStatus === "Update waiting" ? " · update waiting" : ""}`
                        : rowStatus === "Not started" ||
                            rowStatus === "Building"
                          ? `Draft · edited ${daysAgo(project.updated_at)}`
                          : rowStatus}
                    </span>
                    {/* the share link: the version the teacher approved, exactly as visitors see it */}
                    {project.status === "published" && project.slug && (
                      <button
                        type="button"
                        className="student-home-small"
                        onClick={() => navigate(`/visit/${project.slug}`)}
                      >
                        View live
                      </button>
                    )}
                    <button
                      type="button"
                      className={
                        published
                          ? "student-home-small"
                          : "student-home-small student-home-small-primary"
                      }
                      onClick={() => navigate(`/editor/${project.id}`)}
                    >
                      {published
                        ? "Open my project"
                        : rowStatus === "Sent back"
                          ? "Fix my project"
                          : "Keep building"}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {dialog && noticeProjectId && (
          <div className="student-home-overlay" onClick={() => setDialog(null)}>
            <div
              className={`student-home-dialog${notice?.kind === "approved" ? " student-home-dialog-approved" : ""}`}
              role="dialog"
              aria-modal="true"
              aria-labelledby="student-home-comment-title"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="student-home-dialog-head">
                <span className="student-home-banner-icon student-home-dialog-icon">
                  {notice?.kind === "approved" ? <Check size={24} /> : <AlertTriangle size={24} />}
                </span>
                <div>
                  <h2 id="student-home-comment-title" className="student-home-dialog-title">
                    {notice?.kind === "approved"
                      ? `${noticeTeacher} approved your ${noticeTitle}`
                      : `${noticeTeacher} sent it back`}
                  </h2>
                  <p className="student-home-dialog-text">
                    {noticeTitle}
                    {notice?.kind === "approved" && " · live now"}
                  </p>
                </div>
                <button
                  type="button"
                  className="student-home-dialog-close"
                  aria-label="Close"
                  onClick={() => setDialog(null)}
                >
                  <X size={18} />
                </button>
              </div>

              <div className="student-home-feedback">
                {noticeGrade && (
                  <div className="student-home-grade">
                    <span className="student-home-feedback-label">Grade</span>
                    <strong>{noticeGrade}</strong>
                    <small>
                      Only you, {noticeTeacher} and VThere staff can see this. Visitors never do.
                    </small>
                  </div>
                )}
                {noticeComment ? (
                  <div className="student-home-says">
                    <span className="student-home-feedback-label">{noticeTeacher} says</span>
                    <p>{noticeComment}</p>
                  </div>
                ) : (
                  notice?.kind !== "approved" && (
                    <p className="student-home-dialog-text">Make your changes, then send it again.</p>
                  )
                )}
                {noticeLink && (
                  <div>
                    <span className="student-home-feedback-label">Share your museum</span>
                    <div className="student-home-share">
                      <input readOnly value={noticeLink} aria-label="Share link" onFocus={(e) => e.target.select()} />
                      <button type="button" className="student-home-secondary" onClick={copyLink}>
                        {copied ? "Copied" : "Copy"}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="student-home-dialog-actions">
                <button
                  type="button"
                  className="student-home-secondary"
                  onClick={() => setDialog(null)}
                  autoFocus
                >
                  Close
                </button>
                <button
                  type="button"
                  className="student-home-start"
                  onClick={() => navigate(`/editor/${noticeProjectId}`)}
                >
                  {notice?.kind === "approved" ? "Keep building" : "Fix it now"}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
