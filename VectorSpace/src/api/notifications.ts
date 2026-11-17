/**
 * @file        notifications.ts
 * @project     VectorSpace
 * @author      Weian Ching
 * @brief       The student's notifications: the four routes (GET /me/notifications,
 *              POST /me/notifications/seen, POST /me/notifications/{id}/read and the
 *              teacher's POST /projects/{id}/remind), and the words the bell, the home
 *              banner and the pop-up show for each one.
 *
 * @responsibility
 * The API stores what happened (kind + a frozen payload: title, teacher, due, grade,
 * comment, slug); this file turns it into the prototype V3.06 wording. Pure helpers take
 * `now` so they can be tested without a clock. Seen clears the bell's dot; read clears the
 * banner (see apps/api/app/routers/me.py).
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/

import { apiFetch, type GetToken } from "./client";
import type { AppNotification } from "../ui/NotificationBell";

export type StudentNotificationKind = "assigned" | "sent_back" | "approved" | "reminder";

/** The words frozen when it happened; a later rename does not change them. */
export type NotificationPayload = {
  title?: string;
  teacher?: string;
  due?: string | null; // YYYY-MM-DD
  grade?: string | null;
  comment?: string | null;
  slug?: string; // approved only: the share link is /visit/{slug}
};

export type StudentNotification = {
  id: string;
  kind: StudentNotificationKind;
  project_id: string | null;
  submission_id: string | null;
  payload: NotificationPayload;
  created_at: string;
  seen_at: string | null;
  read_at: string | null;
};

export type NotificationFeed = { items: StudentNotification[]; unseen: number };

/** The newest 20 of the caller's notifications and how many are unseen. Teachers and admins get none. */
export function getMyNotifications(getToken: GetToken, base?: string): Promise<NotificationFeed> {
  return apiFetch<NotificationFeed>(getToken, "/me/notifications", {}, base);
}

/** The bell was opened: everything is seen, so the dot clears. */
export function markNotificationsSeen(getToken: GetToken, base?: string): Promise<void> {
  return apiFetch<void>(getToken, "/me/notifications/seen", { method: "POST" }, base);
}

/** One notification was opened: it is read (and seen), so its banner clears. */
export function markNotificationRead(getToken: GetToken, id: string, base?: string): Promise<StudentNotification> {
  return apiFetch<StudentNotification>(getToken, `/me/notifications/${id}/read`, { method: "POST" }, base);
}

/** Teachers: nudges the student who owns this copy. already_sent when they were reminded today. */
export function remindStudent(getToken: GetToken, projectId: string, base?: string): Promise<{ already_sent: boolean }> {
  return apiFetch<{ already_sent: boolean }>(getToken, `/projects/${projectId}/remind`, { method: "POST" }, base);
}

// ── Words ────────────────────────────────────────────────────────────────

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_MS = 24 * 60 * 60 * 1000;

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** When it happened: "Just now", "Today", a weekday within the last week, else "12 Nov". */
export function whenLabel(createdAt: string, now: Date): string {
  const created = new Date(createdAt);
  if (now.getTime() - created.getTime() < 60_000) return "Just now";
  const daysAgo = Math.round((startOfDay(now) - startOfDay(created)) / DAY_MS);
  if (daysAgo <= 0) return "Today";
  if (daysAgo < 7) return DAYS[created.getDay()];
  return `${created.getDate()} ${MONTHS[created.getMonth()]}`;
}

/** A due date: a weekday when it is within the coming week, else "20 Nov". */
export function dueLabel(due: string, now: Date): string {
  const [y, m, d] = due.split("-").map(Number);
  const date = new Date(y, m - 1, d); // a date, not a moment: read it in local time
  const daysAhead = Math.round((date.getTime() - startOfDay(now)) / DAY_MS);
  if (daysAhead === 0) return "today";
  if (daysAhead > 0 && daysAhead < 7) return DAYS[date.getDay()];
  return `${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

const teacherOf = (p: NotificationPayload) => p.teacher || "Your teacher";
const titleOf = (p: NotificationPayload) => p.title || "project";

/** The bell row's two lines, as the prototype words them. */
export function notificationText(n: StudentNotification, now: Date): { title: string; meta: string } {
  const p = n.payload;
  const when = whenLabel(n.created_at, now);
  const due = p.due ? dueLabel(p.due, now) : null;
  switch (n.kind) {
    case "assigned":
      return { title: `${teacherOf(p)} gave you a new project: ${titleOf(p)}`, meta: due ? `${when} · due ${due}` : when };
    case "reminder":
      return { title: `${teacherOf(p)} sent you a reminder: ${titleOf(p)}${due ? ` (due ${due})` : ""}`, meta: when };
    case "sent_back":
      return { title: `${teacherOf(p)} sent your ${titleOf(p)} back`, meta: `${when} · tap to see the comment` };
    case "approved":
      return {
        title: `${teacherOf(p)} approved your ${titleOf(p)}`,
        meta: p.grade ? `${when} · Grade ${p.grade} · tap to see feedback` : `${when} · tap to see feedback`,
      };
  }
}

/** What the bell shows: newest first, with the rows not opened yet marked. */
export function toBellItems(items: StudentNotification[], now: Date): AppNotification[] {
  return items.map((n) => ({ id: n.id, kind: n.kind, ...notificationText(n, now), unread: n.read_at === null }));
}

/**
 * The home banner: the newest sent-back or approved result the student has not opened yet.
 * Only each project's latest review counts: once a send-back is followed by an approval, the
 * older send-back is out of date, so opening the approval must not bring it back.
 * items are newest first, as GET /me/notifications returns them.
 */
export function bannerNotification(items: StudentNotification[]): StudentNotification | null {
  const decided = new Set<string | null>(); // projects whose latest review has been passed
  for (const n of items) {
    if (n.kind !== "sent_back" && n.kind !== "approved") continue;
    if (decided.has(n.project_id)) continue; // an older review of a project already decided
    if (n.read_at === null) return n;
    decided.add(n.project_id);
  }
  return null;
}

/** The approved museum's share link, built the way the editor's share pop-up builds it (SharePopup.tsx). */
export function shareLink(slug: string, location: Pick<Location, "origin" | "pathname"> = window.location): string {
  return `${location.origin}${location.pathname}#/visit/${slug}`;
}

/** The banner's sentence and button, as the prototype words them. */
export function bannerText(n: StudentNotification): { text: string; button: string } {
  const p = n.payload;
  if (n.kind === "approved") {
    return {
      text: `${teacherOf(p)} approved your ${titleOf(p)}. It is live!`,
      button: p.grade ? "See your grade" : "See feedback",
    };
  }
  return { text: `${teacherOf(p)} sent your ${titleOf(p)} back with a comment.`, button: "See comment" };
}
