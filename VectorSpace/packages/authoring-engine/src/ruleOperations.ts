/**
 * @file        ruleOperations.ts
 * @project     Spatial Experience Builder
 * @author      Chloe Lau Rey En
 * @brief       Pure project operations for adding and removing When-Do rules
 *
 * @copyright   Copyright (C) 2026 DigiPen Institute of Technology.
 *              Reproduction or disclosure of this file or its contents without the
 *              prior written consent of DigiPen Institute of Technology is prohibited.
 */
/******************************************************************************/
import {
  InteractionRule,
  ProjectData,
  cloneProject,
} from "@vectorspace/project";
import {
  ObjectOperationError,
  ObjectTargetInput,
  requireObject,
} from "./objectAccess";

// what addObjectRule needs: which scene and object to target, plus the rule to add
export interface AddObjectRuleInput extends ObjectTargetInput {
  rule: InteractionRule;
}

// what addObjectRule gives back: the updated project and the id of the rule it added
export interface RuleOperationResult {
  project: ProjectData;
  ruleId: string;
}

export const addObjectRule = (
  project: ProjectData,
  input: AddObjectRuleInput,
): RuleOperationResult => {
  // work on a copy so the original project stays untouched for undo
  const next = cloneProject(project);
  const { object } = requireObject(next, input);

  // stop if the rule belongs to a different object, because loading would reject it later
  if (input.rule.objectId !== object.id) {
    throw new ObjectOperationError(
      `Rule "${input.rule.id}" targets "${input.rule.objectId}", not "${object.id}"`,
    );
  }

  // if project has no rules list yet, create one
  const rules = (next.rules ??= []);

  if (rules.some((item) => item.id === input.rule.id)) {
    throw new ObjectOperationError(
      `Rule "${input.rule.id}" already exists in project`,
    );
  }

  // add the new rule to the project
  rules.push(input.rule);
  return { project: next, ruleId: input.rule.id };
};

// what removeRule needs: only the rule's id, because rules live at the project level, not inside a scene
export interface RemoveRuleInput {
  ruleId: string;
}

export const removeRule = (
  project: ProjectData,
  input: RemoveRuleInput,
): RuleOperationResult => {
  // work on a copy so the original project stays untouched for undo
  const next = cloneProject(project);
  const rules = next.rules ?? [];
  const index = rules.findIndex((rule) => rule.id === input.ruleId);
  // stop if the rule doesn't exist, so a stale button can't silently do nothing
  if (index === -1) {
    throw new ObjectOperationError(`Rule "${input.ruleId}" was not found`);
  }
  // remove just that one rule from the copy
  rules.splice(index, 1);
  return { project: next, ruleId: input.ruleId };
};

// what updateRule needs: which rule to replace, and the new version of it
export interface UpdateRuleInput {
  ruleId: string; // id of the saved rule being edited
  rule: InteractionRule; // the whole rule as it should be after any edit
}

export const updateRule = (
  project: ProjectData,
  input: UpdateRuleInput,
): RuleOperationResult => {
    // work on a copy so that the undo dosen't touch the original project
    const next = cloneProject(project)
    const rules = next.rules ?? [] // if no rules list then old project would be empty
    const index = rules.findIndex((rule) => rule.id == input.ruleId) // where rule lives; -1 if not there

    // gives feedback so stale editor can't silently do nothing
    if (index === -1) {
        throw new ObjectOperationError(`Rule "${input.ruleId}" was not found`)
    }

    // id is how undo, the editor and panel find the rule so it must not change
    if (input.rule.id !== input.ruleId) {
        throw new ObjectOperationError(`Rule ${input.ruleId}" cannot be renamed to "${input.rule.id}"`)
    }

    // a reaction belongs to one obj; moving it would fire an error for the wrong thing
    if (input.rule.objectId !== rules[index].objectId) {
        throw new ObjectOperationError(`Rule "${input.ruleId}" cannot move from "${rules[index].objectId}" to "${input.rule.objectId}"`)
    }

    // replace it in the same place, so the reaction keeps its number in the list
    rules[index] = input.rule
    return { project: next, ruleId: input.ruleId } // the new project for history + which rules changed
};
