/**
 * @file        CardTasksSection.tsx
 * @project     VectorSpace
 * @author      Weian Ching
 * @brief       Template setup, mission brief panel, "Fact card tasks" tab: up to three
 *              optional tasks that are on every fact card a student writes. Each is either
 *                fill in the blanks: a sentence with ___ for each gap, or
 *                a question the student answers in their own words.
 *
 *              The tasks are part of the mission brief (brief.cardTasks), so they are
 *              saved and assigned with it. Students answer them on the fact card form
 *              (sections/objectPanel/InfoCardSection). An older task with several
 *              questions shows a box for each.
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/

import { useState } from "react";
import { X } from "lucide-react";
import { Button } from "../../ui/button";
import type { CardTask, MissionBrief } from "../../mission/missionBrief";
import { MAX_FACT_TASKS, blanksText, newTaskId, parseBlanks } from "../../mission/cardTasks";
import "../../ui/field.css";
import "./cardTasks.css";

const MAX_TEXT = 200;
// a saved card holds at most 50 fields (src/project/serializer.ts): three tasks and the student's own text
const MAX_TASK_FIELDS = 16;

type CardTasksSectionProps = {
  brief: MissionBrief;
  onChange: (next: MissionBrief) => void;
};

// a new task starts empty, with an example as its placeholder
const starter = (kind: CardTask["kind"]): CardTask => ({
  id: newTaskId(),
  title: "",
  kind,
  fields: kind === "blanks" ? [] : [{ key: "q0", label: "" }],
});

export function CardTasksSection({ brief, onChange }: CardTasksSectionProps) {
  const tasks = brief.cardTasks ?? [];
  const setTasks = (next: CardTask[]) => onChange({ ...brief, cardTasks: next });
  // the task just added takes the cursor
  const [focusId, setFocusId] = useState<string | null>(null);
  const add = (kind: CardTask["kind"]) => {
    const task = starter(kind);
    setTasks([...tasks, task]);
    setFocusId(task.id);
  };
  const setFields = (id: string, fields: CardTask["fields"]) =>
    setTasks(tasks.map((task) => (task.id === id ? { ...task, fields } : task)));
  const full = tasks.length >= MAX_FACT_TASKS;

  return (
    <>
      <h3 className="setup-heading">On every fact card · students answer in step 2</h3>
      <ol className="tasks-list">
        {tasks.map((task, index) => (
          <li key={task.id} className="task-card">
            <div className="task-head">
              <span className={`task-chip task-chip-${task.kind}`}>
                {task.kind === "blanks" ? "Fill in the blanks" : "Question to answer"}
              </span>
              <button
                type="button"
                className="ui-icon-btn brief-remove"
                aria-label={`Remove task ${index + 1}`}
                onClick={() => setTasks(tasks.filter((item) => item.id !== task.id))}
              >
                <X size={18} />
              </button>
            </div>
            {task.kind === "blanks" ? (
              <BlanksInput label={`Task ${index + 1}`} fields={task.fields} autoFocus={task.id === focusId} onFields={(fields) => setFields(task.id, fields)} />
            ) : (
              task.fields.map((field) => (
                <input
                  key={field.key}
                  className="ui-input task-text"
                  aria-label={`Task ${index + 1}`}
                  placeholder="e.g. What did it eat? How do we know?"
                  maxLength={MAX_TEXT}
                  autoFocus={task.id === focusId}
                  value={field.label}
                  onChange={(event) => setFields(task.id, task.fields.map((item) => (item.key === field.key ? { ...item, label: event.target.value } : item)))}
                />
              ))
            )}
            <p className="brief-help">
              {task.kind === "blanks" ? "Each ___ becomes a box students fill in." : "Students answer in their own words."}
            </p>
          </li>
        ))}
      </ol>
      {!full && (
        <div className="tasks-add">
          <Button variant="add" size="small" onClick={() => add("blanks")}>+ Fill in the blanks</Button>
          <Button variant="add" size="small" onClick={() => add("prompts")}>+ Question to answer</Button>
        </div>
      )}
      <p className="brief-help">Write ___ for each blank. Tasks are optional. Up to {MAX_FACT_TASKS}.</p>
    </>
  );
}

// the sentence as typed; kept as text here so a half-typed "__" is not rewritten under the cursor
function BlanksInput({ label, fields, autoFocus, onFields }: {
  label: string;
  fields: CardTask["fields"];
  autoFocus: boolean;
  onFields: (fields: CardTask["fields"]) => void;
}) {
  const [text, setText] = useState(() => blanksText(fields));
  return (
    <>
      <input
        className="ui-input task-text"
        aria-label={label}
        placeholder="e.g. The ___ lived about ___ million years ago."
        maxLength={MAX_TEXT * 2}
        autoFocus={autoFocus}
        value={text}
        onChange={(event) => {
          const next = parseBlanks(event.target.value);
          if (next.length > MAX_TASK_FIELDS) return; // three full tasks must still fit on one card
          setText(event.target.value);
          onFields(next);
        }}
      />
      {text.trim() !== "" && !fields.some((field) => !field.locked) && (
        <p className="task-warning" role="status">Add at least one ___, or this task won't be saved.</p>
      )}
    </>
  );
}
