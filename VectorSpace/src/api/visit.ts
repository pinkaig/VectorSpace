/**
 * @file        visit.ts
 * @project     VectorSpace
 * @author      Goh Pin Kai
 * @brief       A published project opened from its share link (GET /visit/:slug). The token is
 *              sent when there is one: a "My class only" project needs it, the others don't.
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/

import { apiFetch, type GetToken } from "./client";
import type { ShareWith } from "./projects";
import type { ProjectData } from "../project/model";
import { deserializeProject } from "../project/serializer";
import { entranceRoomId } from "../editor/roomLayout";
import { visitorId } from "../analytics/visitorId";

/** What the visitor's page shows: the project and who made it (first name only). */
export type VisitProject = {
  title: string;
  studentName: string;
  className: string | null;
  schoolName: string;
  shareWith: ShareWith;
  project: ProjectData;
  /** The project's id when the visitor is its owner (for "Edit my project"); null for anyone else. */
  ownProjectId: string | null;
  /** sent with every analytics event so it joins to this visit (empty when the API predates it) */
  sessionId: string;
};

type VisitRow = {
  title: string;
  student_name: string;
  class_name: string | null;
  school_name: string;
  share_with: ShareWith;
  data: unknown;
  own_project_id?: string | null;
  session_id?: string;
};

// a visitor comes in at the front: Room 1, whichever room the student last had open
const atEntrance = (project: ProjectData): ProjectData => ({ ...project, activeSceneId: entranceRoomId(project) });

/** Throws ApiError 401 (sign in first) or 404 (not published, or not for this visitor). */
export async function getVisitProject(getToken: GetToken, slug: string): Promise<VisitProject> {
  // this browser's random id, so the teacher's Results count each device as its own visitor
  const id = visitorId();
  const query = id ? `?visitor=${encodeURIComponent(id)}` : "";
  const row = await apiFetch<VisitRow>(getToken, `/visit/${encodeURIComponent(slug)}${query}`);
  return {
    title: row.title,
    studentName: row.student_name,
    className: row.class_name,
    schoolName: row.school_name,
    shareWith: row.share_with,
    ownProjectId: row.own_project_id ?? null,
    sessionId: row.session_id ?? '',
    project: atEntrance(deserializeProject(JSON.stringify({ ...(row.data as object), name: row.title }))),
  };
}
