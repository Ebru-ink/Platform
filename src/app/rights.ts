import type { Task } from '../engine/types.ts';
import type { LiveInfo } from './store.ts';

/**
 * Who may do what with a task, the same rules the board function enforces (Backend functions/board rules.go), so the
 * screen only offers what the server will accept. The sample board has no people signed in: everything is allowed.
 */
export interface Rights {
  /** Does the work: starts it, proves it, hands it in. */
  works: boolean;
  /** Shapes it: words, date, owner. */
  steers: boolean;
  /** Takes it: nobody owns it yet. */
  claims: boolean;
  /** Checks handed-in work: someone who did not do it. */
  checks: boolean;
}

export function rightsOf(task: Task, live: LiveInfo | null): Rights {
  if (!live) return { works: true, steers: true, claims: task.assignees.length === 0, checks: task.status === 'done' && !task.execution.accepted };
  if (live.archived) return { works: false, steers: false, claims: false, checks: false };
  const works = task.assignees.some((a) => a.member === live.me);
  const unowned = task.assignees.length === 0;
  return {
    works,
    steers: live.owner || works || (unowned && task.createdBy === live.me),
    claims: unowned && task.status !== 'done',
    checks: task.status === 'done' && !works && !task.execution.accepted,
  };
}

/** Where a task stands, in the words the board uses. */
export type Stage = 'todo' | 'doing' | 'handed' | 'accepted';

export function stageOf(task: Task): Stage {
  if (task.status === 'done') return task.execution.accepted ? 'accepted' : 'handed';
  if (task.status === 'doing' || task.status === 'review') return 'doing';
  return 'todo';
}
