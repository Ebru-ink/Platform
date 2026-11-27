import type { Suggestion } from '../engine/fairguard.ts';
import { evidenceConfidence, PENDING_THRESHOLD } from '../engine/fairproof.ts';
import { planOwners } from '../engine/fairguard.ts';
import type { Criterion } from '../engine/rubric.ts';
import { translate, type Key, type Lang } from '../i18n/index.ts';
import { classify, useApp, type BoardBackend, type LiveInfo } from '../app/store.ts';
import { ApiError } from './errors.ts';
import { toCriteria, toPeople, toTasks, toTeam, type MemberRow, type TaskRow } from './model.ts';
import { board, projects, type TaskInput } from './services.ts';
import { apply, follow, loadRows, type Change, type Rows } from './workspace.ts';
import { tables } from './client.ts';
import { APPWRITE } from './config.ts';

/**
 * A real project on the board. It loads the rows, keeps them live through Realtime, and carries out the board's
 * actions: each change shows at once, goes to the server, and is put back (with the server's reason) if refused.
 */
export class LiveBoard implements BoardBackend {
  private rows!: Rows;
  private stopFollowing: (() => void) | null = null;
  private progressTimers = new Map<string, number>();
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
    this.stopFollowing = await follow(this.project, (c) => this.onChange(c)).catch(() => null);
  }

  /** Stops listening; the board goes back to whatever opens next. */
  close(): void {
    this.stopFollowing?.();
    this.stopFollowing = null;
    for (const t of this.progressTimers.values()) window.clearTimeout(t);
  }

  private me(): MemberRow | undefined {
    return this.rows.members.find((m) => m.userId === this.userId && m.active);
  }

  private info(me: MemberRow, owner: boolean): LiveInfo {
    const p = this.rows.project;
    return { project: p.$id, name: p.name, course: p.course, me: me.$id, userId: this.userId, owner, kalemOn: p.kalem, archived: p.archived, language: p.language };
  }

  private derive() {
    const team = toTeam(this.rows.project, this.rows.members);
    const people = toPeople(this.rows.members);
    const tasks = toTasks(this.rows.tasks, this.rows.evidence, this.rows.members);
    const rubric = this.rows.rubric ? { name: this.rows.rubric.name, criteria: toCriteria(this.rows.rubric), sample: this.rows.rubric.sample } : { name: 'Rubric', criteria: [], sample: false };
    return { team, people, tasks, rubric };
  }

  /** Whatever changed, the board is drawn again from the rows. */
  private push(): void {
    const me = this.me();
    const live = useApp.getState().live;
    useApp.getState().syncLive({ ...this.derive(), live: me && live ? { ...live, ...this.info(me, live.owner) } : live });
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

  /** Explains a refusal: Appwrite's own errors by key, the backend's by its own sentence. */
  private fail(e: unknown): void {
    const err = ApiError.from(e);
    const fields = Object.values(err.fields).filter((v) => !/^\d+(\.\d+)?$/.test(v));
    const text = err.key ? this.t(err.key as Key) : fields.length && err.code === 'invalid' ? `${err.message} ${fields[0]}` : err.message;
    this.say(text, 'warn');
  }

  private task(id: string): TaskRow | undefined {
    return this.rows.tasks.find((t) => t.$id === id);
  }

  /** Shows a task change at once, sends it, and settles on what the server answers. */
  private async change(id: string, local: Partial<TaskRow>, send: (row: TaskRow) => Promise<TaskRow>, done?: string): Promise<void> {
    const before = this.task(id);
    if (!before) return;
    this.rows = { ...this.rows, tasks: this.rows.tasks.map((t) => (t.$id === id ? { ...t, ...local } : t)) };
    this.push();
    try {
      const after = await send(before);
      this.rows = { ...this.rows, tasks: this.rows.tasks.map((t) => (t.$id === id ? after : t)) };
      this.push();
      if (done) this.say(done, 'good');
    } catch (e) {
      const err = ApiError.from(e);
      if (err.code === 'changed') {
        await this.refresh(id);
        this.say(this.t('live.changed'), 'warn');
        return;
      }
      this.rows = { ...this.rows, tasks: this.rows.tasks.map((t) => (t.$id === id ? before : t)) };
      this.push();
      this.fail(err);
    }
  }

  /** Reads one task again, after someone else changed it. */
  private async refresh(id: string): Promise<void> {
    try {
      const row = await tables.getRow<TaskRow>({ databaseId: APPWRITE.database, tableId: 'tasks', rowId: id });
      this.onChange({ table: 'tasks', row: row as unknown as Change['row'], deleted: row.removed });
    } catch {
      this.onChange({ table: 'tasks', row: { $id: id } as Change['row'], deleted: true });
    }
  }

  private update(id: string, input: TaskInput) {
    return (row: TaskRow) => board.updateTask(id, { ...input, version: row.version });
  }

  start(id: string): void {
    const t = this.task(id);
    void this.change(id, { status: 'doing', progress: Math.max(t?.progress ?? 0, 0.1) }, this.update(id, { status: 'doing', progress: Math.max(t?.progress ?? 0, 0.1) }));
  }

  putBack(id: string): void {
    void this.change(id, { status: 'todo', progress: 0 }, this.update(id, { status: 'todo', progress: 0 }));
  }

  /** The slider moves freely; the server hears the value it settles on. */
  progress(id: string, value: number): void {
    const v = Math.max(0, Math.min(1, value));
    const status = v >= 0.95 ? 'review' : 'doing';
    this.rows = { ...this.rows, tasks: this.rows.tasks.map((t) => (t.$id === id ? { ...t, progress: v, status } : t)) };
    this.push();
    window.clearTimeout(this.progressTimers.get(id));
    this.progressTimers.set(
      id,
      window.setTimeout(() => {
        this.progressTimers.delete(id);
        void this.change(id, {}, this.update(id, { progress: v, status }));
      }, 700),
    );
  }

  deliver(id: string): boolean {
    const task = useApp.getState().tasks.find((t) => t.id === id);
    if (!task) return false;
    if (evidenceConfidence(task) < PENDING_THRESHOLD) {
      this.say(this.t('live.notYet', { title: task.title }), 'warn');
      return false;
    }
    void this.change(id, { status: 'done', progress: 1, doneAt: new Date().toISOString() }, (row) => board.deliver(id, row.version), this.t('live.delivered'));
    useApp.setState({ fresh: { id, at: Date.now() } });
    return true;
  }

  give(id: string, member: string): void {
    const t = this.task(id);
    if (!t) return;
    this.history.push({ task: id, owners: t.owners, shares: t.shares });
    const name = this.rows.members.find((m) => m.$id === member)?.first ?? '';
    void this.change(id, { owners: [member], shares: [1] }, this.update(id, { owners: [{ member, share: 1 }] }), this.t('live.gave', { name }));
  }

  findOwners(): void {
    const { team, tasks } = useApp.getState();
    const { ideas } = planOwners(team, tasks);
    for (const idea of ideas) this.give(idea.taskId, idea.member);
  }

  addFile(id: string, file: File): void {
    const task = useApp.getState().tasks.find((t) => t.id === id);
    if (!task) return;
    const c = classify(file.name, task);
    this.say(this.t('live.uploading', { name: file.name }));
    void (async () => {
      try {
        const fileId = await board.upload(file, this.userId);
        const row = await board.addEvidence({ task: id, kind: c.kind, title: file.name.slice(0, 200), file: fileId, source: 'Upload' });
        this.onChange({ table: 'evidence', row: row as unknown as Change['row'], deleted: false });
        this.say(this.t('live.uploaded', { name: file.name }), 'good');
      } catch (e) {
        this.fail(e);
      }
    })();
  }

  addLink(id: string, url: string): void {
    const task = useApp.getState().tasks.find((t) => t.id === id);
    if (!task) return;
    const href = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    const c = classify(href, task);
    void (async () => {
      try {
        const row = await board.addEvidence({ task: id, kind: c.kind, title: c.title, url: href, source: c.source });
        this.onChange({ table: 'evidence', row: row as unknown as Change['row'], deleted: false });
        this.say(this.t('live.linked'), 'good');
      } catch (e) {
        this.fail(e);
      }
    })();
  }

  removeEvidence(_id: string, evidenceId: string): void {
    const before = this.rows.evidence;
    this.rows = { ...this.rows, evidence: before.filter((e) => e.$id !== evidenceId) };
    this.push();
    board.removeEvidence(evidenceId).catch((e) => {
      this.rows = { ...this.rows, evidence: before };
      this.push();
      this.fail(e);
    });
  }

  review(id: string, accept: boolean): void {
    const me = this.me()?.$id ?? '';
    const local: Partial<TaskRow> = accept ? { accepted: true, reviewer: me } : { accepted: false, reviewer: me, status: 'doing', doneAt: null };
    void this.change(id, local, (row) => board.review(id, row.version, accept), this.t(accept ? 'live.reviewed' : 'live.sentBack'));
  }

  setPoints(id: string, points: number): void {
    void this.change(id, { points, pointsBy: 'team' }, this.update(id, { points }));
  }

  /**
   * A new task. Its points are not chosen here: the task starts pending and the effort function writes Kalem's
   * estimate on it (Realtime brings it in); `points` only holds the place until then.
   */
  addTask(title: string, member: string | null, points: number, due?: string): string {
    const temp = `new-${Date.now()}`;
    const p = this.rows.project;
    const row = {
      $id: temp, $createdAt: new Date().toISOString(), project: p.$id, title, notes: '', stage: '', skills: [], status: 'todo', points, pointsBy: 'pending',
      owners: member ? [member] : [], shares: member ? [1] : [], starts: '', due: due ?? p.deadline, doneAt: null, progress: 0,
      locked: false, dependsOn: [], reviewer: '', accepted: false, sortKey: Date.now(), version: 1, createdBy: this.me()?.$id ?? '', removed: false,
    } as unknown as TaskRow;
    this.rows = { ...this.rows, tasks: [...this.rows.tasks, row] };
    this.push();
    board
      .createTask({ project: p.$id, title, due: due ?? p.deadline, owners: member ? [{ member }] : [] })
      .then((created) => {
        this.rows = { ...this.rows, tasks: [...this.rows.tasks.filter((t) => t.$id !== temp && t.$id !== created.$id), created] };
        this.push();
        const { open } = useApp.getState();
        if (open === temp) useApp.setState({ open: created.$id });
        this.say(this.t('live.added'), 'good');
      })
      .catch((e) => {
        this.rows = { ...this.rows, tasks: this.rows.tasks.filter((t) => t.$id !== temp) };
        this.push();
        this.fail(e);
      });
    return temp;
  }

  approve(s: Suggestion): void {
    const t = this.task(s.taskId);
    if (!t) return;
    this.history.push({ task: s.taskId, owners: t.owners, shares: t.shares });
    const owners = s.kind === 'move' ? [{ member: s.to, share: 1 }] : [{ member: s.from, share: 1 - s.share }, { member: s.to, share: s.share }];
    void this.change(s.taskId, { owners: owners.map((o) => o.member), shares: owners.map((o) => o.share) }, this.update(s.taskId, { owners }));
  }

  undoLast(): void {
    const last = this.history.pop();
    if (!last) return;
    const owners = last.owners.map((member, i) => ({ member, share: last.shares[i] ?? 0 }));
    void this.change(last.task, { owners: last.owners, shares: last.shares }, this.update(last.task, { owners }));
  }

  setRubric(name: string, criteria: Criterion[], sample = false): void {
    projects
      .setRubric(this.project, { name, sample, criteria: criteria.map((c) => ({ name: c.name, marks: c.marks, asks: c.asks })) })
      .then((row) => {
        this.onChange({ table: 'rubrics', row: row as unknown as Change['row'], deleted: false });
        this.say(this.t('live.rubricSaved'), 'good');
      })
      .catch((e) => this.fail(e));
  }

  /** Kalem's move cards. */
  async applyMove(id: string): Promise<void> {
    try {
      await board.applyMove(id);
      this.rows = { ...this.rows, moves: this.rows.moves.filter((m) => m.$id !== id) };
      this.push();
      this.say(this.t('live.moveApplied'), 'good');
    } catch (e) {
      this.fail(e);
    }
  }

  async dismissMove(id: string): Promise<void> {
    try {
      await board.dismissMove(id);
      this.rows = { ...this.rows, moves: this.rows.moves.filter((m) => m.$id !== id) };
      this.push();
    } catch (e) {
      this.fail(e);
    }
  }
}
