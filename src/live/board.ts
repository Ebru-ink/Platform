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

/**
 * A real project on the board. It loads the rows, keeps them live through Realtime, and carries out the board's
 * actions. Every action waits for the server: the task being saved shows that it is saving (the store's `saving`), and
 * the board changes only with what the server answered, so nothing appears twice and nothing claims success early.
 */
export class LiveBoard implements BoardBackend {
  private rows!: Rows;
  private stopFollowing: (() => void) | null = null;
  private history: { task: string; owners: string[]; shares: number[] }[] = [];

  constructor(
    readonly project: string,
    private readonly userId: string,
  ) {}

  /** Loads the project and opens it on the board. Throws ApiError when the person cannot see it. */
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

  /** Stops listening; the board goes back to whatever opens next. */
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

  /** Whatever changed, the board is drawn again from the rows. */
  private push(owner?: boolean): void {
    const me = this.me();
    const live = useApp.getState().live;
    useApp.getState().syncLive({ ...this.derive(), live: me && live ? { ...live, ...this.info(me, owner ?? live.owner) } : live });
  }

  private onChange(c: Change): void {
    this.rows = apply(this.rows, c);
    this.push();
  }

  /** Others in the project will see these too, through Realtime: these are the rows everybody shares. */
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

  // The board's words, in the open language.
  private t(key: Key, vars?: Record<string, string | number>): string {
    return translate(useApp.getState().lang as Lang, key, vars);
  }

  private say(text: string, tone: 'plain' | 'good' | 'warn' = 'plain'): void {
    useApp.getState().say(text, tone);
  }

  /** A refusal in words: Appwrite's own errors by key, the backend's by its own sentence. */
  explain(e: unknown): string {
    const err = ApiError.from(e);
    //the person reads why; a fault on our side is also kept for us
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

  /**
   * Sends a change of one task and settles on the server's answer. While it is on its way the task shows that it is
   * saving; nothing moves on the board until the server says yes. A refusal throws, for the caller to explain where
   * the person is looking; a task someone changed a moment ago is read again first.
   */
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

  /** Reads one task again, after someone else changed it. */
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

  /** Runs an action that has no one place to answer (a drag): its refusal becomes a note. */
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

  /** Takes a task nobody owns: it becomes the caller's. */
  claim(id: string): Promise<void> {
    const me = this.me()?.$id;
    if (!me) return Promise.resolve();
    return this.send(id, this.update(id, { owners: [{ member: me, share: 1 }] }));
  }

  progress(id: string, value: number): void {
    this.quietly(this.send(id, this.update(id, { progress: Math.max(0, Math.min(1, value)) })));
  }

  /** Hands the work in. The server checks the proof; its refusal comes back as words for the person. */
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

  /** One task after the other, only the ones this person may give away; the first refusal stops it. */
  async findOwners(): Promise<number> {
    const { team, tasks, live } = useApp.getState();
    if (!live) return 0;
    // Tasks this person may not give away stay out of the plan, as if they were for later.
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

  /** The person's skills; the board shows them once the server kept them (Realtime brings them to the others). */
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

  /** Uploads a file as proof, reporting how far it got; the proof appears once the server keeps it. */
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

  /**
   * A new task. Nothing is drawn until the server made it: then it appears once, and Realtime's copy of the same row
   * only replaces it. Without points (0) Kalem estimates it (the effort function); points come only from a change Kalem
   * prepared and the person confirmed.
   */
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

  /** Keeps a freshly fetched brief row in the live workspace cache. */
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

  /** Kalem's move cards. */
  async applyMove(id: string): Promise<void> {
    const { task } = await board.applyMove(id);
    this.rows = { ...this.rows, moves: this.rows.moves.filter((m) => m.$id !== id), tasks: [...this.rows.tasks.filter((t) => t.$id !== task.$id), task] };
    this.push();
  }

  /** Changes the person confirmed together, written by the server in one request; the board shows them at once. */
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

  /** The current version of a task, for an action prepared elsewhere (Kalem's cards). */
  version(id: string): number | undefined {
    return this.task(id)?.version;
  }

  fileUrl(id: string): string {
    return board.fileUrl(this.project, id);
  }
}
