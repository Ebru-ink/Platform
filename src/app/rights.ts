import type { Task } from '../engine/types.ts';
import type { LiveInfo } from './store.ts';

// client-side task permission flags mirroring backend board rules
export interface Rights {
  // assignee actions (start, attach proof, deliver)
  works: boolean;
  // edit task metadata and owner
  steers: boolean;
  // claim unassigned task
  claims: boolean;
  // peer review submitted task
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

export type Stage = 'todo' | 'doing' | 'handed' | 'accepted';

export function stageOf(task: Task): Stage {
  if (task.status === 'done') return task.execution.accepted ? 'accepted' : 'handed';
  if (task.status === 'doing' || task.status === 'review') return 'doing';
  return 'todo';
}
