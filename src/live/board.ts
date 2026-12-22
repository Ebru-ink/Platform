import type { Suggestion } from '../engine/fairguard.ts';
import { planOwners } from '../engine/fairguard.ts';
import type { Criterion } from '../engine/rubric.ts';
import { translate, type Key, type Lang } from '../i18n/index.ts';
import { rightsOf } from '../app/rights.ts';
import { classify, useApp, type BoardBackend, type LiveInfo, type SkillLists, type TaskEdit } from '../app/store.ts';
import { ApiError } from './errors.ts';
import { report } from './monitor.ts';
import { toCriteria, toPeople, toTasks, toTeam, type BriefRow, type MemberRow, type TaskRow } from './model.ts';
import { board, projects, type BatchInput, type TaskInput } from './services.ts';
import { apply, follow, loadRows, type Change, type Rows } from './workspace.ts';
import { tables } from './client.ts';

// live board backend synced with server state; mutations wait for server confirmation
export class LiveBoard implements BoardBackend {
  private rows!: Rows;
  private stopFollowing: (() => void) | null = null;
  private history: { task: string; owners: string[]; shares: number[] }[] = [];

  constructor(
    readonly project: string,
    private readonly userId: string,
  ) {}

  // load project rows, populate store, and start sync
  async open(): Promise<void> {
    this.rows = await loadRows(this.project);
    const me = this.me();
    if (!me) throw new ApiError(404, 'not_found', 'This project is not here any more, or you are not in it.');
    const memberships = await projects.memberships(this.project).catch(() => []);
    const owner = memberships.some((m) => m.userId === this.userId && m.roles.includes('owner'));
    const { team, people, tasks, rubric } = this.derive();
    useApp.getState().openLive(this.info(me, owner), team, people, tasks, rubric, this);
    this.stopFollowing = follow(this.project, (rows, owner) => {
      this.rows = rows;
      this.push(owner);
    });
  }

  close(): void {
    this.stopFollowing?.();
    this.stopFollowing = null;
  }

  private me(): MemberRow | undefined {
    return this.rows.members.find((m) => m.userId === this.userId && m.active);
  }

  private info(me: MemberRow, owner: boolean): LiveInfo {
    const p = this.rows.project;
    return {
      project: p.$id, name: p.name, course: p.course, me: me.$id, userId: this.userId, owner, kalemOn: p.kalem, archived: p.archived, language: p.language,
      starts: p.starts, deadline: p.deadline, description: p.description ?? '', timezone: p.timezone,
    };
  }

  private derive() {
    const team = toTeam(this.rows.project, this.rows.members);
    const people = toPeople(this.rows.members);
    const tasks = toTasks(this.rows.tasks, this.rows.evidence, this.rows.members);
    const rubric = this.rows.rubric ? { name: this.rows.rubric.name, criteria: toCriteria(this.rows.rubric), sample: this.rows.rubric.sample } : { name: 'Rubric', criteria: [], sample: false };
    return { team, people, tasks, rubric };
  }

  // recompute store state from current rows
  private push(owner?: boolean): void {
    const me = this.me();
    const live = useApp.getState().live;
    useApp.getState().syncLive({ ...this.derive(), live: me && live ? { ...live, ...this.info(me, owner ?? live.owner) } : live });
  }

  private onChange(c: Change): void {
    this.rows = apply(this.rows, c);
    this.push();
  }

  get decisions() {
    return this.rows.decisions;
  }

  get moves() {
    return this.rows.moves;
  }

  get briefs() {
    return this.rows.briefs;
  }

  get members() {
    return this.rows.members;
  }

  get projectRow() {
    return this.rows.project;
  }

  private t(key: Key, vars?: Record<string, string | number>): string {
    return translate(useApp.getState().lang as Lang, key, vars);
  }

  private say(text: string, tone: 'plain' | 'good' | 'warn' = 'plain'): void {
    useApp.getState().say(text, tone);
  }

  // format api/appwrite errors for display and report 5xx to sentry
  explain(e: unknown): string {
    const err = ApiError.from(e);
    if (err.status >= 500) report(err, 'board');
    const fields = Object.values(err.fields).filter((v) => !/^\d+(\.\d+)?$/.test(v));
    if (err.key) return this.t(err.key as Key);
    return fields.length && err.code === 'invalid' ? `${err.message} ${fields[0]}` : err.message;
  }

  private task(id: string): TaskRow | undefined {
    return this.rows.tasks.find((t) => t.$id === id);
  }

  private keep(row: TaskRow): void {
    this.rows = { ...this.rows, tasks: [...this.rows.tasks.filter((t) => t.$id !== row.$id), row] };
    this.push();
  }

  // send task mutation, track saving state, and refresh on version conflict
  private async send(id: string, call: (row: TaskRow) => Promise<TaskRow>): Promise<void> {
    const before = this.task(id);
    if (!before) return;
    useApp.getState().setSaving(id, true);
    try {
      this.keep(await call(before));
    } catch (e) {
      const err = ApiError.from(e);
      if (err.code === 'changed') await this.refresh(id);
      throw err;
    } finally {
      useApp.getState().setSaving(id, false);
    }
  }

  // refetch a single task after a concurrent edit
  private async refresh(id: string): Promise<void> {
    try {
      const row = await tables.getRow<TaskRow>({ tableId: 'tasks', rowId: id });
      this.onChange({ table: 'tasks', row: row as unknown as Change['row'], deleted: row.removed });
    } catch {
      this.onChange({ table: 'tasks', row: { $id: id } as Change['row'], deleted: true });
    }
  }

  private update(id: string, input: TaskInput) {
    return (row: TaskRow) => board.updateTask(id, { ...input, version: row.version });
  }

  // run background mutation and show errors as toast notes
  private quietly(job: Promise<void>): void {
    job.catch((e) => {
      const err = ApiError.from(e);
      this.say(err.code === 'changed' ? this.t('live.changed') : this.explain(err), 'warn');
    });
  }

  start(id: string): Promise<void> {
    return this.send(id, this.update(id, { status: 'doing' }));
  }

  putBack(id: string): Promise<void> {
    return this.send(id, this.update(id, { status: 'todo', progress: 0 }));
  }

  // claim an unassigned task
  claim(id: string): Promise<void> {
    const me = this.me()?.$id;
    if (!me) return Promise.resolve();
    return this.send(id, this.update(id, { owners: [{ member: me, share: 1 }] }));
  }

  progress(id: string, value: number): void {
    this.quietly(this.send(id, this.update(id, { progress: Math.max(0, Math.min(1, value)) })));
  }

  // submit task for delivery (server validates proof)
  async deliver(id: string): Promise<boolean> {
    await this.send(id, (row) => board.deliver(id, row.version));
    useApp.setState({ fresh: { id, at: Date.now() } });
    return true;
  }

  reopen(id: string): Promise<void> {
    return this.send(id, (row) => board.reopen(id, row.version));
  }

  async give(id: string, member: string | null): Promise<void> {
    const t = this.task(id);
    if (!t) return;
    await this.send(id, this.update(id, { owners: member ? [{ member, share: 1 }] : [] }));
    this.history.push({ task: id, owners: t.owners, shares: t.shares });
  }

  // auto-assign unassigned tasks this user is allowed to steer
  async findOwners(): Promise<number> {
    const { team, tasks, live } = useApp.getState();
    if (!live) return 0;
    // exclude unassigned tasks this user cannot steer by treating them as backlog
    const plannable = tasks.map((t) => (t.assignees.length === 0 && !rightsOf(t, live).steers ? { ...t, status: 'backlog' as const } : t));
    const { ideas } = planOwners(team, plannable);
    let given = 0;
    for (const idea of ideas) {
      await this.give(idea.taskId, idea.member);
      given += 1;
    }
    return given;
  }

  editTask(id: string, edit: TaskEdit): Promise<void> {
    const input: TaskInput = {};
    if (edit.title !== undefined) input.title = edit.title;
    if (edit.notes !== undefined) input.notes = edit.notes;
    if (edit.due !== undefined) input.due = edit.due;
    return this.send(id, this.update(id, input));
  }

  setTaskSkills(id: string, skills: string[]): Promise<void> {
    return this.send(id, this.update(id, { skills }));
  }

  // save current user's skill lists
  async setMySkills(lists: SkillLists): Promise<void> {
    const row = await projects.updateMe(this.project, lists);
    this.rows = { ...this.rows, members: this.rows.members.map((m) => (m.$id === row.$id ? row : m)) };
    this.push();
  }

  async removeTask(id: string): Promise<void> {
    const t = this.task(id);
    if (!t) return;
    useApp.getState().setSaving(id, true);
    try {
      await board.removeTask(id, t.version);
      this.rows = { ...this.rows, tasks: this.rows.tasks.filter((x) => x.$id !== id) };
      this.push();
    } catch (e) {
      const err = ApiError.from(e);
      if (err.code === 'changed') await this.refresh(id);
      throw err;
    } finally {
      useApp.getState().setSaving(id, false);
    }
  }

  // upload proof file and attach evidence row
  async addFile(id: string, file: File, onProgress?: (percent: number) => void): Promise<void> {
    const task = useApp.getState().tasks.find((t) => t.id === id);
    if (!task) return;
    const c = classify(file.name, task);
    const fileId = await board.upload(file, this.project, onProgress);
    const row = await board.addEvidence({ task: id, kind: c.kind, title: file.name.slice(0, 200), file: fileId, source: 'Upload' });
    this.onChange({ table: 'evidence', row: row as unknown as Change['row'], deleted: false });
  }

  async addLink(id: string, url: string): Promise<void> {
    const task = useApp.getState().tasks.find((t) => t.id === id);
    if (!task) return;
    const href = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    const c = classify(href, task);
    const row = await board.addEvidence({ task: id, kind: c.kind, title: c.title, url: href, source: c.source });
    this.onChange({ table: 'evidence', row: row as unknown as Change['row'], deleted: false });
  }

  async removeEvidence(_id: string, evidenceId: string): Promise<void> {
    await board.removeEvidence(evidenceId);
    this.rows = { ...this.rows, evidence: this.rows.evidence.filter((e) => e.$id !== evidenceId) };
    this.push();
  }

  review(id: string, accept: boolean, note = ''): Promise<void> {
    return this.send(id, (row) => board.review(id, row.version, accept, note));
  }

  setPoints(id: string, points: number): void {
    this.quietly(this.send(id, this.update(id, { points })));
  }

  // create task; points=0 triggers server effort estimation
  async addTask(title: string, member: string | null, points: number, due?: string, notes?: string): Promise<string> {
    const p = this.rows.project;
    const sized = points > 0 ? { points, pointsBy: 'kalem' as const } : {};
    const created = await board.createTask({ project: p.$id, title, due: due ?? p.deadline, owners: member ? [{ member }] : [], notes: notes || undefined, ...sized });
    this.keep(created);
    return created.$id;
  }

  async approve(s: Suggestion): Promise<void> {
    const t = this.task(s.taskId);
    if (!t) return;
    const owners = s.kind === 'move' ? [{ member: s.to, share: 1 }] : [{ member: s.from, share: 1 - s.share }, { member: s.to, share: s.share }];
    await this.send(s.taskId, this.update(s.taskId, { owners }));
    this.history.push({ task: s.taskId, owners: t.owners, shares: t.shares });
  }

  undoLast(): void {
    const last = this.history.pop();
    if (!last) return;
    const owners = last.owners.map((member, i) => ({ member, share: last.shares[i] ?? 0 }));
    this.quietly(this.send(last.task, this.update(last.task, { owners })));
  }

  // cache a freshly fetched brief row locally
  keepBrief(row: BriefRow): void {
    this.onChange({ table: 'briefs', row: row as unknown as Change['row'], deleted: false });
  }

  async setRubric(name: string, criteria: Criterion[], sample = false, idempotencyKey?: string): Promise<void> {
    const row = await projects.setRubric(
      this.project,
      { name, sample, criteria: criteria.map((c) => ({ name: c.name, marks: c.marks, asks: c.asks })) },
      idempotencyKey,
    );
    this.onChange({ table: 'rubrics', row: row as unknown as Change['row'], deleted: false });
  }

  async addDecision(text: string): Promise<void> {
    const row = await board.addDecision(this.project, text);
    this.onChange({ table: 'decisions', row: row as unknown as Change['row'], deleted: false });
  }

  async applyMove(id: string): Promise<void> {
    const { task } = await board.applyMove(id);
    this.rows = { ...this.rows, moves: this.rows.moves.filter((m) => m.$id !== id), tasks: [...this.rows.tasks.filter((t) => t.$id !== task.$id), task] };
    this.push();
  }

  // apply batched creates, edits, and decisions in one request
  async applyBatch(input: Omit<BatchInput, 'project'>, idempotencyKey?: string): Promise<TaskRow[]> {
    const out = await board.batch({ project: this.project, ...input }, idempotencyKey);
    const ids = new Set(out.tasks.map((t) => t.$id));
    const decided = new Set(out.decisions.map((d) => d.$id));
    this.rows = {
      ...this.rows,
      tasks: [...this.rows.tasks.filter((t) => !ids.has(t.$id)), ...out.tasks],
      decisions: [...this.rows.decisions.filter((d) => !decided.has(d.$id)), ...out.decisions],
    };
    this.push();
    return out.tasks;
  }

  async dismissMove(id: string): Promise<void> {
    await board.dismissMove(id);
    this.rows = { ...this.rows, moves: this.rows.moves.filter((m) => m.$id !== id) };
    this.push();
  }

  // current optimistic-lock version for a task
  version(id: string): number | undefined {
    return this.task(id)?.version;
  }

  fileUrl(id: string): string {
    return board.fileUrl(this.project, id);
  }
}
