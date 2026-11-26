/**
 * @file        cardTasks.ts
 * @project     VectorSpace
 * @author      Weian Ching
 * @brief       Info card tasks: cards a teacher sets in the mission brief for
 *              students to complete. Two kinds:
 *                fill in the blanks: "The T-rex lived [how long ago?] million years ago."
 *                questions (pointers): "What did it eat?", "Where was it found?"
 *
 * @responsibility
 * Pure helpers, no storage and no React. The teacher writes a blanks passage
 * as plain text with [square brackets] (or ___) marking each blank; the words
 * inside the brackets become the hint. That text is turned into CardFields
 * (locked words and blanks, in reading order) and back. On the student's
 * card the same fields carry the answers in `value`, and cardBody() builds the
 * card's visible text from them, so a task card shows in Play like any other.
 *
 * @documentation
 * packages/project/src/index.ts (CardTask, CardField, MissionBrief.cardTasks).
 */
import type { CardField, CardTask, ProjectData } from '../project/model'

// [hint] or [ ] or three or more underscores mark a blank
const BLANK = /\[([^\]]*)\]|_{3,}/g

let nextKey = 0
const key = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${nextKey++}`

export const newTaskId = () => key('card-task')

/** "The T-rex lived [how long ago?] years ago." -> locked words and blanks, in reading order. */
export const parseBlanks = (text: string): CardField[] => {
  const fields: CardField[] = []
  let last = 0
  let index = 0
  for (const match of text.matchAll(BLANK)) {
    const before = text.slice(last, match.index)
    if (before) fields.push({ key: `t${index++}`, label: before, locked: true })
    const hint = (match[1] ?? '').trim()
    fields.push({ key: `b${index++}`, label: '', ...(hint ? { prompt: hint } : {}) })
    last = (match.index ?? 0) + match[0].length
  }
  const after = text.slice(last)
  if (after) fields.push({ key: `t${index}`, label: after, locked: true })
  return fields
}

/** The teacher's passage back from its fields: blanks become ___, or [hint] if they have one. */
export const blanksText = (fields: CardField[]): string =>
  fields.map((field) => (field.locked ? field.label : field.prompt ? `[${field.prompt}]` : '___')).join('')

/** One unlocked field per pointer or question. */
export const promptFields = (prompts: string[]): CardField[] =>
  prompts.map((prompt, index) => ({ key: `q${index}`, label: prompt }))

export const blankCount = (fields: CardField[]) => fields.filter((field) => !field.locked).length

/** A task's fields as a student starts them: every answer empty. */
export const startFields = (task: CardTask): CardField[] => task.fields.map((field) => ({ ...field, ...(field.locked ? {} : { value: '' }) }))

/** The most tasks a teacher can set; each one is on every fact card. */
export const MAX_FACT_TASKS = 3
/**
 * The most fields one task can have. A saved card holds at most 50 fields (src/project/serializer.ts):
 * three full tasks (48) and the student's own text.
 */
export const MAX_TASK_FIELDS = 16

// a card holds every task's fields in one list; the part before ':' says which task a field is from
const taskOf = (field: CardField) => field.key.split(':')[0]
/** The card's own free text, kept beside the answers. Never counts as a question. */
export const OWN_TEXT = 'own'
/** The card's taskId once it carries every task, rather than one picked task (older saves). */
export const ALL_TASKS = 'all'

/**
 * A card's fields for the tasks set now: every task's, with the answers given so far. Answers to a
 * task the teacher has since removed are dropped, as nothing asks for them any more.
 * Only the first MAX_FACT_TASKS tasks and MAX_TASK_FIELDS fields of each are used: a brief saved
 * before those caps (the file allows 20 tasks of 50 fields) would otherwise give a card too many
 * fields to load.
 */
export const fieldsForTasks = (tasks: CardTask[], saved: CardField[] = []): CardField[] =>
  tasks.slice(0, MAX_FACT_TASKS).flatMap((task) => startFields(task).slice(0, MAX_TASK_FIELDS).map((field) => {
    const key = `${task.id}:${field.key}`
    const value = saved.find((item) => item.key === key)?.value
    return { ...field, key, ...(value && !field.locked ? { value } : {}) }
  }))

/** The fields of each task in turn, with its kind. A blank has no label of its own; a question does. */
export const groupByTask = (fields: CardField[]): { taskId: string; kind: CardTask['kind']; fields: CardField[] }[] => {
  const groups: { taskId: string; kind: CardTask['kind']; fields: CardField[] }[] = []
  for (const field of fields) {
    if (field.key === OWN_TEXT) continue
    const last = groups.at(-1)
    if (last && last.taskId === taskOf(field)) last.fields.push(field)
    else groups.push({ taskId: taskOf(field), kind: 'prompts', fields: [field] })
  }
  for (const group of groups) if (group.fields.some((field) => field.locked || field.label === '')) group.kind = 'blanks'
  return groups
}

/** A fact card's visible text: what the student wrote, then each task they have answered something in. */
export const factCardBody = (own: string, fields: CardField[]): string =>
  [own.trim(), ...groupByTask(fields).map((group) => {
    const answered = group.fields.filter((field) => !field.locked && (field.value ?? '').trim() !== '')
    if (answered.length === 0) return '' // visitors never see an empty question
    return cardBody(group.kind, group.kind === 'blanks' ? group.fields : answered)
  })].filter(Boolean).join('\n\n')

/** Every blank or question has an answer. */
export const isComplete = (fields: CardField[]) => fields.every((field) => field.locked || field.key === OWN_TEXT || (field.value ?? '').trim() !== '')

/**
 * The card's visible text, built from the answers. Blanks: the passage with the
 * answers in place (an empty blank shows as ____). Questions: each question in
 * bold, then its answer.
 */
export const cardBody = (kind: CardTask['kind'], fields: CardField[]): string => {
  if (kind === 'blanks') return fields.map((field) => (field.locked ? field.label : (field.value ?? '').trim() || '____')).join('').trim()
  return fields
    .filter((field) => !field.locked)
    .map((field) => `**${field.label.trim()}**\n\n${(field.value ?? '').trim() || '…'}`)
    .join('\n\n')
}

/** Tasks as they should be saved: titles trimmed, empty questions dropped, empty tasks dropped. */
export const tidyCardTasks = (tasks: CardTask[]): CardTask[] =>
  tasks
    .map((task) => ({
      ...task,
      title: task.title.trim(),
      fields: task.kind === 'prompts'
        ? task.fields.filter((field) => field.label.trim() !== '').map((field) => ({ ...field, label: field.label.trim() }))
        : task.fields,
    }))
    .filter((task) => blankCount(task.fields) > 0)

export type TaskStatus = { state: 'todo' } | { state: 'started' | 'done'; objectName: string; objectId: string }

/** Whether a student has a card for this task anywhere in the project, and how far along it is. */
export const taskStatus = (project: ProjectData, task: CardTask): TaskStatus => {
  let started: TaskStatus | null = null
  for (const scene of project.scenes) {
    for (const object of scene.objects) {
      for (const attachment of object.attachments ?? []) {
        if (attachment.kind !== 'text') continue
        // a card carries every task (this one's fields by key), or in an older save the one it was started from
        const { taskId, fields: all = [] } = attachment.presentation
        const fields = taskId === task.id ? all : taskId === ALL_TASKS ? all.filter((field) => taskOf(field) === task.id) : []
        if (blankCount(fields) === 0 || (taskId === ALL_TASKS && fields.every((field) => field.locked || !(field.value ?? '').trim()))) continue
        if (isComplete(fields)) return { state: 'done', objectName: object.name, objectId: object.id }
        started ??= { state: 'started', objectName: object.name, objectId: object.id }
      }
    }
  }
  return started ?? { state: 'todo' }
}
