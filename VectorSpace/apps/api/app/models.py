"""SQLAlchemy models — schema only, no repository/service logic.

Column shapes and constraints are final; relationships are declared for
query convenience. Business rules (validation, versioning semantics,
conflict resolution) belong in Stage 3+ service/repository layers.
"""

from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def _uuid_pk() -> Mapped[uuid.UUID]:
    return mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)


class Organisation(Base):
    __tablename__ = "organisations"

    id: Mapped[uuid.UUID] = _uuid_pk()
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    slug: Mapped[str] = mapped_column(String(200), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    actors: Mapped[list[Actor]] = relationship(back_populates="organisation")
    projects: Mapped[list[Project]] = relationship(back_populates="organisation")
    classes: Mapped[list[Classroom]] = relationship(back_populates="organisation")

    __table_args__ = (UniqueConstraint("slug", name="uq_organisations_slug"),)


class Actor(Base):
    __tablename__ = "actors"

    id: Mapped[uuid.UUID] = _uuid_pk()
    organisation_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False
    )
    auth0_subject: Mapped[str] = mapped_column(String(255), nullable=False)
    email: Mapped[str] = mapped_column(String(320), nullable=False)
    display_name: Mapped[str] = mapped_column(String(200), nullable=False)
    role: Mapped[str] = mapped_column(String(50), nullable=False, default="student")
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    # when this person last asked /me who they are; None means they have never signed in, which is
    # what the admin Accounts page shows as Invited
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # the editor's "Getting started" tips have been shown and closed once on this account
    # (POST /me/tutorial-seen), so they do not open by themselves again on any computer
    tutorial_seen: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    # the rooms button's "New" badge was pressed (POST /me/rooms-new-seen)
    rooms_new_seen: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    organisation: Mapped[Organisation] = relationship(back_populates="actors")
    projects: Mapped[list[Project]] = relationship(back_populates="created_by")
    analytics_events: Mapped[list[AnalyticsEvent]] = relationship(back_populates="actor")

    __table_args__ = (
        UniqueConstraint("auth0_subject", name="uq_actors_auth0_subject"),
        UniqueConstraint("organisation_id", "email", name="uq_actors_org_email"),
        CheckConstraint("role in ('admin', 'teacher', 'student')", name="ck_actors_role"),
    )


class Classroom(Base):
    """A class within a school. Teachers and students are linked through ClassMember."""

    __tablename__ = "classes"

    id: Mapped[uuid.UUID] = _uuid_pk()
    organisation_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    organisation: Mapped[Organisation] = relationship(back_populates="classes")
    members: Mapped[list[ClassMember]] = relationship(back_populates="classroom")

    __table_args__ = (UniqueConstraint("organisation_id", "name", name="uq_classes_org_name"),)


class ClassMember(Base):
    __tablename__ = "class_members"

    class_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("classes.id", ondelete="CASCADE"), primary_key=True
    )
    actor_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("actors.id", ondelete="CASCADE"), primary_key=True
    )

    classroom: Mapped[Classroom] = relationship(back_populates="members")
    actor: Mapped[Actor] = relationship()

class Assignment(Base):
    """A project a teacher gives to a class, with the task and due date the students see.
    Each student's copy points back here (projects.assignment_id), so the task is stored
    once per class instead of once per student."""

    __tablename__ = "assignments"

    id: Mapped[uuid.UUID] = _uuid_pk()
    class_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("classes.id", ondelete="CASCADE"), nullable=False
    )
    # the teacher's project or template the students' copies were made from
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="RESTRICT"), nullable=False
    )
    task: Mapped[str] = mapped_column(Text, nullable=False)
    # the teacher's mission brief (due, to-dos, rules) in the editor's MissionBrief shape;
    # sent with every copy's GET /projects/{id}, so changing it reaches students who already
    # have a copy. None for an assignment made before briefs (see 0006).
    mission_brief: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    # a day, not a time: the student home shows "Due Friday"
    due_at: Mapped[date | None] = mapped_column(Date, nullable=True)
    created_by_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("actors.id", ondelete="RESTRICT"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

class Project(Base):
    __tablename__ = "projects"

    id: Mapped[uuid.UUID] = _uuid_pk()
    organisation_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False
    )
    created_by_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("actors.id", ondelete="RESTRICT"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    slug: Mapped[str] = mapped_column(String(200), nullable=False)
    status: Mapped[str] = mapped_column(String(50), nullable=False, default="draft")
    # A template is a project with kind='template': read-only to students, copied into a
    # student project on "start from template". template_id/template_revision record the source.
    kind: Mapped[str] = mapped_column(String(20), nullable=False, default="project", server_default="project")
    class_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("classes.id", ondelete="SET NULL"), nullable=True
    )
    template_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="SET NULL"), nullable=True
    )
    template_revision: Mapped[int | None] = mapped_column(Integer, nullable=True)
    current_version_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("project_versions.id", ondelete="SET NULL", use_alter=True), nullable=True
    )
    # the assignment this student copy belongs to; None for a teacher's own projects and templates
    assignment_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("assignments.id", ondelete="SET NULL", use_alter=True, name="fk_projects_assignment_id"),
        nullable=True,
    )
    # a published museum a teacher chose for the public sign-in page (routers/showcase.py)
    showcase: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    organisation: Mapped[Organisation] = relationship(back_populates="projects")
    created_by: Mapped[Actor] = relationship(back_populates="projects")
    versions: Mapped[list[ProjectVersion]] = relationship(
        back_populates="project", foreign_keys="ProjectVersion.project_id"
    )
    media_assets: Mapped[list[MediaAsset]] = relationship(back_populates="project")
    media_links: Mapped[list[MediaLink]] = relationship(back_populates="project")
    interaction_rules: Mapped[list[InteractionRule]] = relationship(back_populates="project")
    analytics_events: Mapped[list[AnalyticsEvent]] = relationship(back_populates="project")

    __table_args__ = (
        UniqueConstraint("organisation_id", "slug", name="uq_projects_org_slug"),
        CheckConstraint("status in ('draft', 'published', 'archived')", name="ck_projects_status"),
        CheckConstraint("kind in ('project', 'template')", name="ck_projects_kind"),
    )


class ProjectVersion(Base):
    __tablename__ = "project_versions"

    id: Mapped[uuid.UUID] = _uuid_pk()
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    created_by_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("actors.id", ondelete="RESTRICT"), nullable=False
    )
    content_snapshot_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("content_snapshots.id", ondelete="SET NULL"), nullable=True
    )
    label: Mapped[str | None] = mapped_column(String(200), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    project: Mapped[Project] = relationship(back_populates="versions", foreign_keys=[project_id])
    created_by: Mapped[Actor] = relationship()
    content_snapshot: Mapped[ContentSnapshot | None] = relationship(back_populates="project_version")

    __table_args__ = (UniqueConstraint("project_id", "revision", name="uq_project_versions_project_revision"),)

class Submission(Base):
    """One hand-in of a student's museum for the teacher to review.

    A new row each time the student sends it in, so a museum that was sent back and sent
    again keeps both, with the teacher's comment on each. The project's current state is
    its newest submission's status (waiting, approved, sent_back).
    """

    __tablename__ = "submissions"

    id: Mapped[uuid.UUID] = _uuid_pk()
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    # the save the student sent, so the teacher reviews that one even if they keep editing
    version_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("project_versions.id", ondelete="SET NULL"), nullable=True
    )
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="waiting")
    # who the student wants to share it with once it is approved
    share_with: Mapped[str | None] = mapped_column(String(20), nullable=True)
    grade: Mapped[str | None] = mapped_column(String(20), nullable=True)
    comment: Mapped[str | None] = mapped_column(String(500), nullable=True)
    submitted_by_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("actors.id", ondelete="RESTRICT"), nullable=False
    )
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    reviewed_by_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("actors.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        CheckConstraint("status in ('waiting', 'approved', 'sent_back')", name="ck_submissions_status"),
        CheckConstraint(
            "share_with is null or share_with in ('public', 'unlisted', 'sign_in_only')",
            name="ck_submissions_share_with",
        ),
        Index("ix_submissions_project_submitted_at", "project_id", "submitted_at"),
    )


class Notification(Base):
    """One thing a student is told about: a new project, a send-back, an approval or a reminder.

    Written by app/notifications.py in the same commit as the change that causes it. payload holds
    the text as it was at that moment (title, teacher, due date, grade, comment), so a later rename
    does not rewrite it. dedupe_key is unique, so a repeat (a double-click on Approve) writes nothing.
    seen_at clears the bell's dot; read_at clears the home banner.
    """

    __tablename__ = "notifications"

    id: Mapped[uuid.UUID] = _uuid_pk()
    recipient_actor_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("actors.id", ondelete="CASCADE"), nullable=False
    )
    # the school fence: every read filters on it as well as on the recipient
    organisation_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False
    )
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    # the student's copy: where a click on the notification goes
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=True
    )
    submission_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("submissions.id", ondelete="SET NULL"), nullable=True
    )
    payload: Mapped[dict] = mapped_column(JSON, nullable=False)
    dedupe_key: Mapped[str] = mapped_column(String(200), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        UniqueConstraint("dedupe_key", name="uq_notifications_dedupe_key"),
        CheckConstraint(
            "kind in ('assigned', 'sent_back', 'approved', 'reminder')", name="ck_notifications_kind"
        ),
        Index("ix_notifications_recipient_created_at", "recipient_actor_id", "created_at"),
    )

class MediaAsset(Base):
    __tablename__ = "media_assets"

    id: Mapped[uuid.UUID] = _uuid_pk()
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    uploaded_by_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("actors.id", ondelete="RESTRICT"), nullable=False
    )
    kind: Mapped[str] = mapped_column(String(50), nullable=False)
    storage_key: Mapped[str] = mapped_column(String(500), nullable=False)
    content_type: Mapped[str] = mapped_column(String(150), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(50), nullable=False, default="pending")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    project: Mapped[Project] = relationship(back_populates="media_assets")
    uploaded_by: Mapped[Actor] = relationship()

    __table_args__ = (
        UniqueConstraint("project_id", "storage_key", name="uq_media_assets_project_storage_key"),
        CheckConstraint("kind in ('model', 'image', 'audio', 'video', 'other')", name="ck_media_assets_kind"),
        CheckConstraint("status in ('pending', 'uploaded', 'failed')", name="ck_media_assets_status"),
        CheckConstraint("size_bytes >= 0", name="ck_media_assets_size_nonnegative"),
    )


class MediaLink(Base):
    """An external video or image (YouTube first) a teacher added to a project's media library.

    A sibling of media_assets rather than extra columns on it, so the upload path and its
    storage_key/kind constraints stay untouched. Only the parsed provider and id are trusted:
    url is rebuilt from them, never the text the teacher pasted. A link plays for students
    only once approval is 'approved'.
    """

    __tablename__ = "media_links"

    id: Mapped[uuid.UUID] = _uuid_pk()
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    created_by_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("actors.id", ondelete="RESTRICT"), nullable=False
    )
    kind: Mapped[str] = mapped_column(String(50), nullable=False)
    provider: Mapped[str] = mapped_column(String(50), nullable=False)
    provider_id: Mapped[str] = mapped_column(String(100), nullable=False)
    url: Mapped[str] = mapped_column(String(500), nullable=False)
    approval: Mapped[str] = mapped_column(String(50), nullable=False, default="pending")
    approved_by_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("actors.id", ondelete="SET NULL"), nullable=True
    )
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    review_comment: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    project: Mapped[Project] = relationship(back_populates="media_links")
    created_by: Mapped[Actor] = relationship(foreign_keys=[created_by_id])

    __table_args__ = (
        UniqueConstraint("project_id", "provider", "provider_id", name="uq_media_links_project_provider_id"),
        CheckConstraint("kind in ('image', 'video')", name="ck_media_links_kind"),
        CheckConstraint("provider in ('youtube')", name="ck_media_links_provider"),
        CheckConstraint("approval in ('pending', 'approved', 'rejected')", name="ck_media_links_approval"),
    )


class LibraryAsset(Base):
    """One file in the shared, admin-curated asset library.

    A sibling of media_assets, not a loosened version of it: no project_id (a curated asset
    belongs to a pack, not a project) and no organisation_id (packs are platform-wide). The key
    is library/<content_sha256>/<filename>, so the bytes at a key can never change, which is what
    makes an immutable cache header honest. One row per distinct file: the unique hash is what
    turns the hash-first upload ticket into a dedup.
    """

    __tablename__ = "library_assets"

    id: Mapped[uuid.UUID] = _uuid_pk()
    content_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    storage_key: Mapped[str] = mapped_column(String(500), nullable=False)
    kind: Mapped[str] = mapped_column(String(50), nullable=False)
    content_type: Mapped[str] = mapped_column(String(150), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    # the sanitised name the bytes arrived under; title is what a person sees and edits
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    # licence or source; it has to survive into a published manifest or the licence is broken
    attribution: Mapped[str | None] = mapped_column(String(500), nullable=True)
    visibility: Mapped[str] = mapped_column(String(20), nullable=False, default="public")
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")
    uploaded_by_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("actors.id", ondelete="RESTRICT"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    uploaded_by: Mapped[Actor] = relationship()

    __table_args__ = (
        UniqueConstraint("content_sha256", name="uq_library_assets_sha256"),
        CheckConstraint("kind in ('model', 'environment', 'image', 'audio', 'video')", name="ck_library_assets_kind"),
        CheckConstraint("visibility in ('public', 'signed')", name="ck_library_assets_visibility"),
        CheckConstraint("status in ('pending', 'uploaded', 'failed')", name="ck_library_assets_status"),
        CheckConstraint("size_bytes >= 0", name="ck_library_assets_size_nonnegative"),
        Index("ix_library_assets_kind_created", "kind", "created_at"),
    )


class AssetPack(Base):
    """A named group of library files that an admin can turn on for a school.

    A draft until published: publish writes library/packs/<slug>/<revision>.json (an immutable
    manifest) and then bumps published_revision, so a revision never points at a missing file.
    Platform-wide like the library itself (decision D2): no organisation_id here; pack_grants
    says which schools may use it.
    """

    __tablename__ = "asset_packs"

    id: Mapped[uuid.UUID] = _uuid_pk()
    slug: Mapped[str] = mapped_column(String(100), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(String(500), nullable=True)
    kind: Mapped[str] = mapped_column(String(20), nullable=False, default="objects")
    published_revision: Mapped[int | None] = mapped_column(Integer, nullable=True)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_by_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("actors.id", ondelete="RESTRICT"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    # the draft's contents in order; publishing copies them into the manifest
    items: Mapped[list[PackAsset]] = relationship(
        back_populates="pack", cascade="all, delete-orphan", order_by="PackAsset.position"
    )

    __table_args__ = (
        UniqueConstraint("slug", name="uq_asset_packs_slug"),
        CheckConstraint("kind in ('objects', 'environments')", name="ck_asset_packs_kind"),
        CheckConstraint("published_revision is null or published_revision >= 1", name="ck_asset_packs_revision"),
    )


class PackAsset(Base):
    """One library file in one pack, at a position. RESTRICT on the file: a shipped file cannot vanish."""

    __tablename__ = "pack_assets"

    pack_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("asset_packs.id", ondelete="CASCADE"), primary_key=True
    )
    library_asset_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("library_assets.id", ondelete="RESTRICT"), primary_key=True
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    pack: Mapped[AssetPack] = relationship(back_populates="items")
    asset: Mapped[LibraryAsset] = relationship()

    # the delete guard asks "does any pack use this file?", which is a lookup by library_asset_id
    __table_args__ = (Index("ix_pack_assets_library_asset", "library_asset_id"),)


class PackGrant(Base):
    """A school may use a pack. A row with enabled=False remembers a switch turned off."""

    __tablename__ = "pack_grants"

    organisation_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organisations.id", ondelete="CASCADE"), primary_key=True
    )
    pack_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("asset_packs.id", ondelete="CASCADE"), primary_key=True
    )
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    granted_by_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("actors.id", ondelete="SET NULL"), nullable=True
    )
    granted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class SchoolPermission(Base):
    """One permission setting as a school's admin saved it. No row = the default in app/permissions.py."""

    __tablename__ = "school_permissions"

    organisation_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organisations.id", ondelete="CASCADE"), primary_key=True
    )
    # a key from app/permissions.py SETTINGS; the route refuses any other
    key: Mapped[str] = mapped_column(String(50), primary_key=True)
    students: Mapped[bool] = mapped_column(Boolean, nullable=False)
    educators: Mapped[bool] = mapped_column(Boolean, nullable=False)
    can_adjust: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    updated_by_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("actors.id", ondelete="SET NULL"), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class ContentSnapshot(Base):
    __tablename__ = "content_snapshots"

    id: Mapped[uuid.UUID] = _uuid_pk()
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    data: Mapped[dict] = mapped_column(JSON, nullable=False)
    checksum: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    project: Mapped[Project] = relationship()
    project_version: Mapped[ProjectVersion | None] = relationship(
        back_populates="content_snapshot", uselist=False
    )

    __table_args__ = (UniqueConstraint("project_id", "checksum", name="uq_content_snapshots_project_checksum"),)


class AnalyticsEvent(Base):
    __tablename__ = "analytics_events"

    id: Mapped[uuid.UUID] = _uuid_pk()
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    actor_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("actors.id", ondelete="SET NULL"), nullable=True
    )
    session_id: Mapped[str] = mapped_column(String(100), nullable=False)
    # the random id the visitor's browser keeps (routers/visit.py), copied onto every event of the visit
    visitor_key: Mapped[str | None] = mapped_column(String(64), nullable=True)
    event_type: Mapped[str] = mapped_column(String(100), nullable=False)
    payload: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    project: Mapped[Project] = relationship(back_populates="analytics_events")
    actor: Mapped[Actor | None] = relationship(back_populates="analytics_events")

    __table_args__ = (
        Index("ix_analytics_events_project_occurred_at", "project_id", "occurred_at"),
        Index("ix_analytics_events_project_visitor_occurred_at", "project_id", "visitor_key", "occurred_at"),
    )


class InteractionRule(Base):
    __tablename__ = "interaction_rules"

    id: Mapped[uuid.UUID] = _uuid_pk()
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    object_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    zone_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    triggers: Mapped[list] = mapped_column(JSON, nullable=False)
    actions: Mapped[list] = mapped_column(JSON, nullable=False)
    priority: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    project: Mapped[Project] = relationship(back_populates="interaction_rules")

    __table_args__ = (
        UniqueConstraint("project_id", "id", name="uq_interaction_rules_project_id_id"),
    )
