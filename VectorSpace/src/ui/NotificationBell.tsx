/**
 * @file        NotificationBell.tsx
 * @project     VectorSpace
 * @author      Chloe Lau Rey En
 * @contributor Weian Ching (the four student kinds, unread rows, "N new", clickable rows)
 * @brief       The bell in the top bar and its Notifications dropdown. A dot shows
 *              while there are unseen ones; opening the list tells the page, which marks
 *              them seen. A row not yet opened keeps a tint and counts toward "N new";
 *              clicking a row hands it to the page. Closes on a click outside or Escape.
 *              The page passes the notifications in; this only shows them.
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/

import { useEffect, useRef, useState } from "react";
import { Bell, Box, Check, Clock, Eye, TriangleAlert } from "lucide-react";
import "./NotificationBell.css";

// visits is drawn in the prototype but on hold until analytics is clearer; nothing sends it yet
export type NotificationKind = "assigned" | "reminder" | "sent_back" | "approved" | "visits";

export type AppNotification = {
  id: string;
  kind: NotificationKind;
  title: string; // "Ms Tan gave you a new project: Dinosaur museum"
  meta: string; // "Monday · due Friday"
  unread?: boolean; // not opened yet: tinted, and counted in "N new"
};

// one icon and colour per kind; the reminder's is not designed yet (Clock, in the purple of a new project)
const ICONS = { assigned: Box, reminder: Clock, sent_back: TriangleAlert, approved: Check, visits: Eye };

type NotificationBellProps = {
  notifications: AppNotification[];
  unread: boolean; // shows the dot
  onOpen: () => void; // the page marks them seen
  onSelect?: (notification: AppNotification) => void; // a row was clicked
  footer?: string; // a quiet line under the list
};

export function NotificationBell({ notifications, unread, onOpen, onSelect, footer }: NotificationBellProps) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);

  // a click outside or Escape closes it
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!anchorRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const toggle = () => {
    if (!open) onOpen();
    setOpen(!open);
  };

  const select = (notification: AppNotification) => {
    setOpen(false);
    onSelect?.(notification);
  };

  const fresh = notifications.filter((n) => n.unread).length;

  return (
    <div className="notification-bell" ref={anchorRef}>
      <button
        type="button"
        className="notification-bell-button"
        aria-label={unread ? "Notifications, new" : "Notifications"}
        aria-expanded={open}
        onClick={toggle}
      >
        <Bell size={20} />
        {unread && <span className="notification-bell-dot" />}
      </button>

      {open && (
        <div className="notification-bell-panel" role="dialog" aria-label="Notifications">
          <div className="notification-bell-head">
            <h2>Notifications</h2>
            <span>{fresh > 0 ? `${fresh} new` : "All caught up"}</span>
          </div>

          {notifications.length === 0 ? (
            <p className="notification-bell-empty">Nothing new yet.</p>
          ) : (
            <ul className="notification-bell-list">
              {notifications.map((n) => {
                const Icon = ICONS[n.kind];
                const body = (
                  <>
                    <span className={`notification-bell-icon notification-bell-icon-${n.kind}`}>
                      <Icon size={18} />
                    </span>
                    <span className="notification-bell-text">
                      <strong>{n.title}</strong>
                      <small>{n.meta}</small>
                    </span>
                  </>
                );
                return (
                  <li key={n.id} className={`notification-bell-item${n.unread ? " is-unread" : ""}`}>
                    {onSelect ? (
                      <button type="button" className="notification-bell-row" onClick={() => select(n)}>
                        {body}
                      </button>
                    ) : (
                      body
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {footer && <p className="notification-bell-footer">{footer}</p>}
        </div>
      )}
    </div>
  );
}
