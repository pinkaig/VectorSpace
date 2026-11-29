/**
 * @file        MissionBriefPanel.tsx
 * @project     VectorSpace
 * @author      Daniel Tee Ming Zhe
 * @brief       The mission brief as students see it in the editor: hangs from the top edge of
 *              the room, 24px in from the left. Two looks:
 *                open:   the full card (to-dos, rules, "Got it, let's build")
 *                folded: a slim tab with one bar per to-do and "2 of 4 done"; click to open
 *              It starts open, and "Got it, let's build" folds it so it is out of the way.
 *              Under the title: who it is from and when it is due ("From Ms Tan · due Friday,
 *              6 Nov"), with the teacher's name shortened to title and surname (teacherName,
 *              passed in by the editor); just "Due …" when no teacher is known.
 *
 *              The to-dos TICK THEMSELVES: each one's text is read by parseTodo and counted
 *              against the live project by checkGoal, so placing an exhibit updates it at once.
 *              A to-do parseTodo cannot read shows a dashed box: the teacher ticks it in review.
 *              To-dos that clash (mission/conflicts.ts) still tick themselves here: not every
 *              to-do has to be done, and the teacher was warned about the clash at setup.
 *
 *              Under the rules, "On every fact card" lists the questions the teacher set
 *              (brief.cardTasks) and how far each one is: not started, in progress on a
 *              thing, or done. A card the teacher assigned to a thing is a button that goes
 *              to that thing (Weian Ching).
 *
 *              The brief comes from project.missionBrief, which the teacher's template setup
 *              page writes. With no brief (or an empty one) nothing is shown.
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ChevronRight, ClipboardList } from "lucide-react";
import type { CardTask, ProjectData } from "../../project/model";
import type { MissionBrief } from "../../mission/missionBrief";
import { parseTodo } from "../../mission/parseTodo";
import { checkGoal, progressLabel, type GoalProgress, type IsExhibit } from "../../mission/checkTodo";
import { blanksText, taskStatus } from "../../mission/cardTasks";
import { uiSound } from "../../audio";
import "./missionBriefPanel.css";

type MissionBriefPanelProps = {
  brief: MissionBrief;
  // the project being built, which the to-dos are counted against
  project: ProjectData;
  // which placed things count as exhibits ("Place 3 exhibits"); left out = every thing
  isExhibit?: IsExhibit;
  // the teacher who assigned it, for "From Ms Tan" under the title; left out = only the due date
  teacherName?: string | null;
  // a card assigned to a thing was clicked: go to that thing
  onOpenCard?: (objectId: string) => void;
};

// one to-do, worked out: its text, and how far along it is (null = the teacher ticks it)
type TodoState = { id: string; text: string; progress: GoalProgress | null };

// "Ms Tan Hui Min" → "Ms Tan": the title and the surname, the way students address a teacher.
// A name without a title (or a lone word) is shown as it is.
const TITLES = ["Mr", "Ms", "Mrs", "Mdm", "Miss", "Dr"];
const shortTeacherName = (name: string): string => {
  const [title, surname] = name.trim().split(/\s+/);
  return TITLES.includes(title.replace(".", "")) && surname ? `${title} ${surname}` : name.trim();
};

// a task as one line: its question, or its sentence with the gaps
const taskText = (task: CardTask): string =>
  task.kind === "blanks" ? blanksText(task.fields) : task.fields.map((field) => field.label).join(" ");

export function MissionBriefPanel({ brief, project, isExhibit, teacherName, onOpenCard }: MissionBriefPanelProps) {
  // open on desktop; folded to its tab on tablets and phones, where the card would cover the room
  const [open, setOpen] = useState(() => !window.matchMedia("(max-width: 1024px)").matches);

  // worked out again on every render, so the ticks follow the student's edits
  const todos: TodoState[] = brief.todos.map((todo) => {
    const goal = parseTodo(todo.text);
    return { id: todo.id, text: todo.text, progress: goal ? checkGoal(goal, project, isExhibit) : null };
  });
  const doneCount = todos.filter((todo) => todo.progress?.complete).length;
  const doneText = `${doneCount} of ${todos.length} done`;
  // the one reward sound while building: a to-do ticking itself off (ui.task-complete). Only a rise
  // in the same brief counts, so opening a half-done project, or the teacher changing the brief, is silent
  const todoKey = todos.map((todo) => todo.id).join("|");
  const lastDone = useRef<{ key: string; count: number } | null>(null);
  useEffect(() => {
    const last = lastDone.current;
    if (last && last.key === todoKey && doneCount > last.count) uiSound.play("ui.task-complete");
    lastDone.current = { key: todoKey, count: doneCount };
  }, [todoKey, doneCount]);
  // "Friday, 6 Nov" → "Friday": the prototype shows only the day
  const dueDay = brief.due ? brief.due.split(",")[0].trim() : "";
  // "From Ms Tan · due Friday", or just "Due Friday" when the teacher isn't known
  const subline = teacherName
    ? `From ${shortTeacherName(teacherName)}${dueDay ? ` · due ${dueDay}` : ""}`
    : dueDay ? `Due ${dueDay}` : "";

  const cardTasks = (brief.cardTasks ?? []).map((task, index) => ({ task, index, status: taskStatus(project, task) }));
  // the thing the teacher suggested a card for, by name, if it is still in the project
  const suggestedName = (objectId?: string) =>
    objectId ? project.scenes.flatMap((scene) => scene.objects).find((object) => object.id === objectId)?.name : undefined;
  // clickable when the teacher assigned it to a thing that is still in the project
  const canOpen = (objectId?: string) => onOpenCard !== undefined && suggestedName(objectId) !== undefined;

  if (todos.length === 0 && brief.rules.length === 0 && cardTasks.length === 0) return null;

  // ── FOLDED: a tab to open it again ──
  if (!open) {
    return (
      <button type="button" className="mb-tab" onClick={() => setOpen(true)}>
        <ClipboardList size={20} className="mb-tab-icon" />
        <span className="mb-tab-title">Mission brief</span>
        <span className="mb-bars">{/*one bar per to-do, green when done*/}
          {todos.map((todo) => <span key={todo.id} className={`mb-bar ${todo.progress?.complete ? "mb-bar-done" : ""}`} />)}
        </span>
        <span className="mb-tab-done">{doneText}</span>
        <ChevronDown size={16} />
      </button>
    );
  }

  // ── OPEN: the whole brief ──
  return (
    <section className="mb-card">
      <div className="mb-head">{/*TITLE: icon, name, due date, progress*/}
        <div className="mb-head-icon"><ClipboardList size={22} /></div>
        <div className="mb-head-text">
          <h2 className="mb-title">Mission brief</h2>
          {subline && <p className="mb-due">{subline}</p>}
        </div>
        <span className="mb-done-chip">{doneText}</span>
      </div>
      {/*TO DO: tick, text, count*/}
      {todos.length > 0 && (
        <>
          <h3 className="mb-heading">To do</h3>
          <ul className="mb-todos">
            {todos.map((todo) => <TodoRow key={todo.id} todo={todo} />)}
          </ul>
        </>
      )}
      {/*RULES: just read, nothing checks them*/}
      {brief.rules.length > 0 && (
        <>
          <h3 className="mb-heading">Rules</h3>
          <ul className="mb-rules">
            {brief.rules.map((rule) => <li key={rule.id}>{rule.text}</li>)}
          </ul>
        </>
      )}
      {/*INFO CARDS TO WRITE: the teacher's cards, and how far each one is*/}
      {cardTasks.length > 0 && (
        <>
          <h3 className="mb-heading">On every fact card</h3>
          <ul className="mb-todos">
            {cardTasks.map(({ task, index, status }) => {
              const rowClass = `mb-todo ${status.state === "done" ? "mb-todo-done" : ""}`;
              const row = (
                <>
                  <span className={`mb-tick ${status.state === "done" ? "mb-tick-done" : ""}`}>
                    {status.state === "done" && <Check size={14} strokeWidth={3.5} />}
                  </span>
                  <span className="mb-todo-text">{task.title || taskText(task) || `Task ${index + 1}`}</span>
                  <span className="mb-todo-count">
                    {status.state === "todo"
                      ? suggestedName(task.objectId) ? `for ${suggestedName(task.objectId)}` : task.kind === "blanks" ? "fill in the blanks" : "answer the questions"
                      : status.state === "done" ? `on ${status.objectName}` : `started on ${status.objectName}`}
                  </span>
                </>
              );
              return canOpen(task.objectId) ? (
                <li key={task.id}>
                  <button type="button" className={`${rowClass} mb-todo-go`} title={`Go to ${suggestedName(task.objectId)}`} onClick={() => onOpenCard?.(task.objectId as string)}>
                    {row}
                    <ChevronRight size={15} className="mb-todo-go-icon" />
                  </button>
                </li>
              ) : (
                <li key={task.id} className={rowClass}>{row}</li>
              );
            })}
          </ul>
          <p className="mb-card-hint">
            {cardTasks.some(({ task }) => canOpen(task.objectId)) ? "Click one to go to its thing, then open Fact card." : "Pick an exhibit, open Info, then Fact card."}
          </p>
        </>
      )}

      <button type="button" className="mb-fold" onClick={() => setOpen(false)}>Got it, let's build</button>
    </section>
  );
}

function TodoRow({ todo }: { todo: TodoState }) {
  // the teacher ticks this one: a dashed box and a note instead of a count
  if (!todo.progress) {
    return (
      <li className="mb-todo">
        <span className="mb-tick mb-tick-teacher" />
        <span className="mb-todo-text">{todo.text}</span>
        <span className="mb-todo-count">teacher</span>
      </li>
    );
  }
  const { complete } = todo.progress;
  return (
    <li className={`mb-todo ${complete ? "mb-todo-done" : ""}`}>
      <span className={`mb-tick ${complete ? "mb-tick-done" : ""}`}>
        {complete && <Check size={14} strokeWidth={3.5} />}
      </span>
      <span className="mb-todo-text">{todo.text}</span>
      <span className="mb-todo-count">{progressLabel(todo.progress)}</span>
    </li>
  );
}
