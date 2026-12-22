import type { InkName } from '../brand/palette.ts';
import type { Lang } from '../i18n/index.ts';
import { api } from './api.ts';
import { teams } from './client.ts';
import { FUNCTIONS, PLATFORM_API } from './config.ts';
import { ApiError } from './errors.ts';
import { gateway } from './gateway.ts';
import type { Visual } from './kalem.ts';
import { report } from './monitor.ts';
import type { BriefRow, DecisionRow, EvidenceRow, MemberRow, MoveRow, MovePayload, ProjectRow, RubricRow, TaskRow } from './model.ts';
import type { EvidenceKind, TaskStatus } from '../engine/types.ts';

const idem = (key?: string): Record<string, string> | undefined => (key ? { 'Idempotency-Key': key } : undefined);

export interface ProjectInput {
  name?: string;
  course?: string;
  starts?: string;
  deadline?: string;
  description?: string;
  timezone?: string;
  language?: 'en' | 'ar';
  kalem?: boolean;
  archived?: boolean;
}

// projects, members, rubric, invites, and admin endpoints
export class ProjectService {
  // create project; retry without timezone if backend rejects an unknown device zone
  async create(input: ProjectInput, idempotencyKey?: string) {
    const make = (body: ProjectInput, key?: string) => gateway.call<{ project: ProjectRow; member: MemberRow }>(FUNCTIONS.projects, 'POST', '/projects', body, idem(key));
    try {
      return await make(input, idempotencyKey);
    } catch (e) {
      const problem = ApiError.from(e);
      const onlyTheZone = problem.status === 422 && Boolean(problem.fields.timezone) && Object.keys(problem.fields).length === 1;
      if (!onlyTheZone || !input.timezone) throw e;
      report(new Error(`a device time zone the server does not know: ${input.timezone}`), 'new-project');
      const { timezone: _unknown, ...rest } = input;
      return make(rest, idempotencyKey && `${idempotencyKey}-zone`);
    }
  }

  update(project: string, input: ProjectInput) {
    return gateway.call<ProjectRow>(FUNCTIONS.projects, 'PATCH', `/projects/${project}`, input);
  }

  updateMe(project: string, input: { name?: string; first?: string; skills?: string[]; leads?: string[]; learning?: string[]; ink?: string }) {
    return gateway.call<MemberRow>(FUNCTIONS.projects, 'PATCH', `/projects/${project}/me`, input);
  }

  leave(project: string) {
    return gateway.call<{ left: boolean }>(FUNCTIONS.projects, 'POST', `/projects/${project}/leave`);
  }

  // update display name and portrait on account and all project memberships
  async savePerson(input: { name: string; portrait: number }) {
    await api('/auth/account', 'PATCH', { name: input.name, prefs: { portrait: input.portrait } });
    await gateway.call<{ updated: number }>(FUNCTIONS.projects, 'PATCH', '/people/me', input);
  }

  // permanently delete current account (confirm must match email)
  deleteAccount(confirm: string) {
    return gateway.call<{ deleted: boolean }>(FUNCTIONS.projects, 'POST', '/me/delete', { confirm });
  }

  makeOwner(project: string, member: string) {
    return gateway.call<{ owner: boolean }>(FUNCTIONS.projects, 'POST', `/projects/${project}/members/${member}/owner`);
  }

  remove(project: string, member: string) {
    return gateway.call<{ removed: boolean }>(FUNCTIONS.projects, 'DELETE', `/projects/${project}/members/${member}`);
  }

  setRubric(project: string, rubric: { name: string; sample?: boolean; criteria: { name: string; marks: number; asks: string }[] }, idempotencyKey?: string) {
    return gateway.call<RubricRow>(FUNCTIONS.projects, 'PUT', `/projects/${project}/rubric`, rubric, idem(idempotencyKey));
  }

  // invite teammate by email (creates account if needed and sends invite email)
  invite(project: string, email: string, lang: Lang, name?: string) {
    return gateway.call<Invited>(FUNCTIONS.projects, 'POST', `/projects/${project}/invites`, { email: email.trim(), name: name?.trim() || undefined, lang });
  }

  // project members with email, owner flag, and invite status
  async people(project: string) {
    return (await gateway.call<{ people: TeamPerson[] }>(FUNCTIONS.projects, 'GET', `/projects/${project}/people`)).people;
  }

  // team membership records for role checks
  async memberships(project: string) {
    try {
      return (await teams.listMemberships({ teamId: project })).memberships;
    } catch (e) {
      throw ApiError.from(e);
    }
  }

  adminInvite(input: { email: string; name?: string; project?: string; request?: string; lang: Lang }) {
    return gateway.call<Invited>(FUNCTIONS.projects, 'POST', '/admin/invites', input);
  }

  // paginated user accounts for admin page
  accounts(after = '', search = '') {
    const q = new URLSearchParams();
    if (after) q.set('after', after);
    if (search) q.set('q', search);
    return gateway.call<{ people: Account[]; next: string }>(FUNCTIONS.projects, 'GET', `/admin/people${q.size ? `?${q}` : ''}`);
  }

  // toggle hosted ai access for a user
  setAI(user: string, on: boolean) {
    return gateway.call<Account>(FUNCTIONS.projects, 'POST', `/admin/people/${user}/ai`, { on });
  }

  // paginated website access requests
  requests(status: AccessRequest['status'] = 'open', after = '') {
    const q = new URLSearchParams({ status });
    if (after) q.set('after', after);
    return gateway.call<{ requests: AccessRequest[]; next: string }>(FUNCTIONS.projects, 'GET', `/admin/requests?${q}`);
  }

  decline(request: string) {
    return gateway.call<AccessRequest>(FUNCTIONS.projects, 'POST', `/admin/requests/${request}/decline`);
  }
}

// invite response (emailed=false if added without sending mail)
export interface Invited {
  invited: boolean;
  already?: boolean;
  newAccount?: boolean;
  emailed?: boolean;
}

export interface TeamPerson {
  member: string;
  userId: string;
  name: string;
  first: string;
  ink: InkName;
  email: string;
  owner: boolean;
  // false until invited user signs in
  joined: boolean;
  you: boolean;
}

export interface Account {
  id: string;
  name: string;
  email: string;
  admin: boolean;
  // whether hosted ai is enabled
  ai: boolean;
  signedIn: boolean;
  since: string;
}

// website access request row
export interface AccessRequest {
  $id: string;
  $createdAt: string;
  email: string;
  name: string;
  school?: string;
  team?: number;
  why?: string;
  lang?: Lang;
  status: 'open' | 'invited' | 'declined';
}

export interface TaskInput {
  project?: string;
  version?: number;
  title?: string;
  notes?: string;
  stage?: string;
  skills?: string[];
  status?: TaskStatus;
  points?: number;
  pointsBy?: 'team' | 'kalem' | 'pending';
  owners?: { member: string; share?: number }[];
  starts?: string;
  due?: string;
  progress?: number;
  locked?: boolean;
  dependsOn?: string[];
  sortKey?: number;
}

// batched task and decision mutations
export interface BatchInput {
  project: string;
  create?: TaskInput[];
  edit?: (TaskInput & { task: string })[];
  decisions?: { body: string }[];
}

// tasks, evidence, uploads, decisions, and move endpoints
export class BoardService {
  createTask(input: TaskInput) {
    return gateway.call<TaskRow>(FUNCTIONS.board, 'POST', '/tasks', input);
  }

  updateTask(id: string, input: TaskInput) {
    return gateway.call<TaskRow>(FUNCTIONS.board, 'PATCH', `/tasks/${id}`, input);
  }

  deliver(id: string, version: number) {
    return gateway.call<TaskRow>(FUNCTIONS.board, 'POST', `/tasks/${id}/deliver`, { version });
  }

  // accept or reject delivered task with optional review note
  review(id: string, version: number, accept: boolean, note = '') {
    return gateway.call<TaskRow>(FUNCTIONS.board, 'POST', `/tasks/${id}/review`, { version, accept, note });
  }

  reopen(id: string, version: number) {
    return gateway.call<TaskRow>(FUNCTIONS.board, 'POST', `/tasks/${id}/reopen`, { version });
  }

  removeTask(id: string, version: number) {
    return gateway.call<null>(FUNCTIONS.board, 'DELETE', `/tasks/${id}?version=${version}`);
  }

  import(project: string, tasks: TaskInput[], decisions: { body: string; madeOn?: string }[], idempotencyKey?: string) {
    return gateway.call<{ tasks: number; decisions: number }>(FUNCTIONS.board, 'POST', '/tasks/import', { project, tasks, decisions }, idem(idempotencyKey));
  }

  // presigned put upload with progress callback and server completion check
  async upload(file: File, project: string, onProgress?: (p: number) => void): Promise<string> {
    const route = '/projects/' + encodeURIComponent(project) + '/uploads';
    const upload = await api<{ id: string; url: string; contentType: string }>(
      route, 'POST', { name: file.name, size: file.size }, true, { 'Idempotency-Key': crypto.randomUUID() },
    );
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', upload.url);
      xhr.setRequestHeader('Content-Type', upload.contentType);
      xhr.timeout = 180_000;
      const failed = () => reject(new ApiError(0, 'upload_failed', 'The file could not be uploaded. Please try again.'));
      xhr.onerror = failed;
      xhr.ontimeout = failed;
      xhr.onabort = failed;
      xhr.onload = () => xhr.status >= 200 && xhr.status < 300 ? resolve() : failed();
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress?.((100 * e.loaded) / e.total);
      };
      xhr.send(file);
    });
    const completion = await api<{ status: string }>(route + '/' + encodeURIComponent(upload.id) + '/complete', 'POST');
    if (completion.status === 'rejected') throw new ApiError(422, 'invalid_file', 'This file could not be accepted.');
    return upload.id;
  }

  fileUrl(project: string, id: string): string {
    return PLATFORM_API + '/v1/platform/projects/' + encodeURIComponent(project) + '/uploads/' + encodeURIComponent(id) + '/download';
  }

  addEvidence(input: { task: string; kind: EvidenceKind; title: string; note?: string; url?: string; file?: string; source?: string }) {
    return gateway.call<EvidenceRow>(FUNCTIONS.board, 'POST', '/evidence', input);
  }

  removeEvidence(id: string) {
    return gateway.call<null>(FUNCTIONS.board, 'DELETE', `/evidence/${id}`);
  }

  addDecision(project: string, body: string, tasks: string[] = []) {
    return gateway.call<DecisionRow>(FUNCTIONS.board, 'POST', '/decisions', { project, body, tasks });
  }

  removeDecision(id: string) {
    return gateway.call<null>(FUNCTIONS.board, 'DELETE', `/decisions/${id}`);
  }

  // apply batched creates, edits, and decisions atomically
  batch(input: BatchInput, idempotencyKey?: string) {
    return gateway.call<{ tasks: TaskRow[]; decisions: DecisionRow[] }>(FUNCTIONS.board, 'POST', '/batch', input, idem(idempotencyKey));
  }

  // apply a suggested move and return updated task
  applyMove(id: string) {
    return gateway.call<{ move: MoveRow; task: TaskRow }>(FUNCTIONS.board, 'POST', `/moves/${id}/apply`);
  }

  dismissMove(id: string) {
    return gateway.call<MoveRow>(FUNCTIONS.board, 'POST', `/moves/${id}/dismiss`);
  }
}

export interface Proposal {
  id: string;
  kind: MoveRow['kind'];
  task: string;
  payload: MovePayload;
  why: string;
}

export interface CapturedTask {
  title: string;
  owner: string | null;
  ownerName?: string;
  due: string | null;
  points: number | null;
  quote: string;
  matches: string | null;
}

// user-supplied ai provider config (api key omitted)
export interface OwnAI {
  baseUrl: string;
  last4: string;
  models: { answer: string; vision?: string; effort?: string };
  updated: string;
}

// user ai availability (hosted status and custom provider)
export interface MyAI {
  hosted: boolean;
  ready: boolean;
  own: OwnAI | null;
}

// streaming progress step from /fill
export type FillStep =
  | { step: 'read'; files: number; tasks?: number; people?: number; criteria?: number }
  | { step: 'write'; field: string; item?: number }
  | { step: 'check' };

// kalem assistant and daily brief endpoints
export class KalemService {
  status(project: string) {
    return gateway.call<{ ready: boolean; on: boolean; own: boolean; hosted: boolean; used: number; allowance: number }>(FUNCTIONS.kalem, 'GET', `/status?project=${project}`);
  }

  // cached per tab; invalidated by saveai and removeai
  private mine: Promise<MyAI> | null = null;

  myAI(): Promise<MyAI> {
    this.mine ??= gateway.call<MyAI>(FUNCTIONS.kalem, 'GET', '/me/ai').catch((e: unknown) => {
      this.mine = null;
      throw e;
    });
    return this.mine;
  }

  // save custom ai provider (empty key keeps existing key for same base url)
  async saveAI(input: { baseUrl: string; key: string; models: OwnAI['models'] }) {
    const own = await gateway.call<OwnAI>(FUNCTIONS.kalem, 'PUT', '/me/ai', input);
    this.mine = null;
    return own;
  }

  async removeAI() {
    const out = await gateway.call<{ removed: boolean }>(FUNCTIONS.kalem, 'DELETE', '/me/ai');
    this.mine = null;
    return out;
  }

  // fetch available models for a provider (listed=false if unsupported)
  models(baseUrl: string, key: string) {
    return gateway.call<{ models: string[]; listed: boolean }>(FUNCTIONS.kalem, 'POST', '/me/ai/models', { baseUrl, key });
  }

  capture(project: string, text: string, lang: string) {
    return gateway.call<{ tasks: CapturedTask[]; decisions: { body: string; quote: string }[]; questions: string[] }>(FUNCTIONS.kalem, 'POST', '/capture', { project, text, lang });
  }

  rubric(project: string, text: string) {
    return gateway.call<{ name: string; criteria: { name: string; marks: number; asks: string }[]; readBy: 'kalem' | 'rules' }>(FUNCTIONS.kalem, 'POST', '/rubric', { project, text });
  }

  estimate(project: string, title: string, notes: string, lang: string) {
    return gateway.call<{
      points: number;
      difficulty: number;
      hoursLow: number;
      hoursHigh: number;
      confidence: 'low' | 'medium' | 'high';
      skills: string[];
      factors: { label: string; value: number }[];
      split: string | null;
      why: string;
    }>(FUNCTIONS.kalem, 'POST', '/estimate', { project, title, notes, lang });
  }

  // draft form values from prompt/files with optional ndjson progress stream
  fill<D>(input: { form: 'project' | 'task' | 'rubric'; project?: string; values: Record<string, unknown>; field: string; text: string; files: { name: string; text: string }[]; lang: string }, onStep?: (step: FillStep) => void) {
    return onStep
      ? gateway.follow<{ draft: D }>(FUNCTIONS.kalem, 'POST', '/fill', input, (step) => onStep(step as FillStep))
      : gateway.call<{ draft: D }>(FUNCTIONS.kalem, 'POST', '/fill', input);
  }

  log(project: string, lang: string) {
    return gateway.call<{
      people: {
        member: string;
        first: string;
        summary: string;
        verifiedShare?: number;
        claimedShare?: number;
        workPoints?: number;
        items: { task: string; title: string; what: string }[];
      }[];
      note: string;
      visuals?: Visual[];
    }>(FUNCTIONS.kalem, 'POST', '/log', { project, lang });
  }

  brief(project: string, lang: string) {
    return gateway.call<{ brief: BriefRow; fresh: boolean }>(FUNCTIONS.brief, 'POST', '/brief', { project, lang });
  }

  // enqueue async daily brief generation
  briefAsync(project: string, lang: string) {
    return gateway.call<{ status: 'working'; state: 'queued' | 'working'; id: string; day: string; lang: string }>(
      FUNCTIONS.brief,
      'POST',
      '/brief?async=1',
      { project, lang, async: true },
    );
  }

  // poll status of today's daily brief job
  briefStatus(project: string, lang: string) {
    const q = new URLSearchParams({ project, lang });
    return gateway.call<{ status: 'idle' | 'working' | 'done' | 'failed'; error?: string; updatedAt?: string }>(FUNCTIONS.brief, 'GET', `/status?${q}`);
  }
}

export const projects = new ProjectService();
export const board = new BoardService();
export const kalem = new KalemService();
