/**
 * @file        useEditorHistory.ts
 * @author      Sherman Goh Wee Hao
 * @date        2026-10-12
 * @extracted   2026-10-12 by Sherman Goh Wee Hao, from src/pages/EditorPage.tsx
 * @brief       The editor's project value and its undo/redo timeline.
 *
 * @responsibility
 * Holds the current ProjectData, the command timeline behind undo/redo, and the only
 * functions that change either: commit, runCommand, resetTimeline, undo, redo.
 *
 * @inputs
 * The project loaded when the page mounted, and a bumpSync callback.
 *
 * @outputs
 * project, timelineRef and the five mutators.
 *
 * @boundary
 * Every change to the project goes through commit or resetTimeline, which call
 * setProject. EditorPage reads timelineRef.current.canUndo during render and relies on
 * that: a mutator that skipped setProject would leave the Undo button stale.
 * No useCallback/useMemo: handlers are re-created each render, as they were in EditorPage.
 *
 * @documentation
 * https://github.com/gsherman01/Project5_Team17_DoReMi-yaki/wiki/Application-Shell-and-Routing
 */
import { useRef, useState } from 'react'
import { createCommandTimeline, executeCommand } from '@vectorspace/authoring-engine'
import { createLogger } from '../../../packages/debugging/src/index'
import type { ProjectData } from '../../project/model'
import type { EditorCommandBuilder } from '../editorOperations'
import { describeEdit, type ChangeKind } from '../describeChange'

/** What a message is about: an edit's own kind, or 'undo' for Undo and Redo. */
export type EditMessageKind = ChangeKind | 'undo'

const logger = createLogger('editor.commands')

// finalize: a last fix-up every edit passes through before it reaches history (EditorPage keeps zones over their things)
// onMessage: a short line for each edit, undo and redo ("Moved Pedestal", "Undid: Moved Pedestal"), shown above the bottom bar;
// kind says what it is about, so the page picks its colour (or holds it back) without matching the words
export function useEditorHistory(initialProject: ProjectData, bumpSync: () => void, finalize: (next: ProjectData) => ProjectData = (next) => next, onMessage: (text: string, kind: EditMessageKind) => void = () => {}) {
  const [project, setProject] = useState<ProjectData>(initialProject)
  const timelineRef = useRef(createCommandTimeline(initialProject, (state) => JSON.parse(JSON.stringify(state)) as ProjectData))
  // Whose reaction the last step was picking, or null. Every WHEN/THEN pick saves at once; without this,
  // building one reaction left a string of undo steps and Undo took it apart one pick at a time.
  const pickingFor = useRef<string | null>(null)
  // Done, any other edit, Undo, Redo or a new project: the next pick starts a step of its own.
  const endReactionStep = () => { pickingFor.current = null }

  // label: the edit's name in the student's own words ("Renamed a room"). It is only shown when
  // describeEdit can't spot the change itself, but then it shows in the message and in "Undid: ...".
  const commit = (label: string, next: ProjectData) => {
    const fixed = finalize(next) // e.g. a deleted thing's zone moves over what is left
    const message = describeEdit(timelineRef.current.current, fixed, label) // the step is named by what it did, so Undo can say it too
    // another pick on the same thing's reaction: fold it into the step before, so one Undo takes the reaction back
    const fold = message.kind === 'reactionPick' && message.subject !== undefined && pickingFor.current === message.subject
    const name = fold ? (timelineRef.current.undoLabel ?? message.text) : message.text // keep the run's first name, e.g. "Added a reaction to Pedestal"
    if (fold) timelineRef.current.undo() // back to before the run, so the one step goes from there to now
    timelineRef.current.commit(name, fixed)
    pickingFor.current = message.kind === 'reactionPick' ? (message.subject ?? null) : null
    setProject(timelineRef.current.current)
    onMessage(message.text, message.kind)
  }
  /**
   * The single entry point for transform edits. The command service owns whether
   * an edit reaches history; this only reflects the outcome into React.
   *
   * A rejected edit leaves ProjectData untouched, so the viewport's render
   * signature would not change and the previewed mesh would stay at the invalid
   * pose. Bumping syncToken forces the viewport to rebuild from ProjectData.
   * An 'unchanged' result needs no resync: the mesh is already correct.
   */
  const runCommand = (build: EditorCommandBuilder) => {
    // read "before" from the timeline, not from `project`: that is the last render's copy, and a second
    // command in the same click would otherwise be described against a stale project
    const before = timelineRef.current.current
    const result = executeCommand(timelineRef.current, build)
    if (result.status === 'committed') {
      endReactionStep()
      const landed = timelineRef.current.current
      const fixed = finalize(landed)
      const message = describeEdit(before, fixed, 'Changed a thing')
      // swap the step for one named by what it did, with any zones moved too, so one undo takes back both
      timelineRef.current.undo()
      timelineRef.current.commit(message.text, fixed)
      setProject(timelineRef.current.current)
      onMessage(message.text, message.kind)
    }
    if (result.status === 'rejected') {
      logger.warn('Transform rejected; no history entry was created', { error: result.error })
      bumpSync()
    }
    return result
  }
  const resetTimeline = (next: ProjectData) => {
    timelineRef.current = createCommandTimeline(next, (state) => JSON.parse(JSON.stringify(state)) as ProjectData)
    endReactionStep()
    setProject(timelineRef.current.current)
  }
  const undo = () => {
    if (!timelineRef.current.canUndo) return
    const label = timelineRef.current.undoLabel // the step about to be undone (undoLabel copies nothing; past would clone every step)
    timelineRef.current.undo()
    endReactionStep() // a pick after Undo must not fold into a step that is no longer the last one
    setProject(timelineRef.current.current)
    if (label) onMessage(`Undid: ${label}`, 'undo')
  }
  const redo = () => {
    if (!timelineRef.current.canRedo) return
    const label = timelineRef.current.redoLabel // the step about to be redone
    timelineRef.current.redo()
    endReactionStep()
    setProject(timelineRef.current.current)
    if (label) onMessage(`Redid: ${label}`, 'undo')
  }

  return { project, timelineRef, commit, runCommand, resetTimeline, undo, redo, endReactionStep }
}
