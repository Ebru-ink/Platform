import { ID, Permission, Role } from 'appwrite';
import { storage, teams } from './client.ts';
import { APPWRITE, FUNCTIONS, INVITE_URL } from './config.ts';
import { ApiError } from './errors.ts';
import { gateway } from './gateway.ts';
import type { BriefRow, DecisionRow, EvidenceRow, MemberRow, MoveRow, MovePayload, ProjectRow, RubricRow, TaskRow } from './model.ts';
import type { EvidenceKind, TaskStatus } from '../engine/types.ts';

export interface ProjectInput {
  name?: string;
  course?: string;
  starts?: string;
  deadline?: string;
  weekend?: number[];
  timezone?: string;
  language?: 'en' | 'ar';
  kalem?: boolean;
  archived?: boolean;
}

/** Projects, people, the rubric and invitations: the projects function, and Appwrite Teams for invitations. */
export class ProjectService {
  create(input: ProjectInput) {
    return gateway.call<{ project: ProjectRow; member: MemberRow }>(FUNCTIONS.projects, 'POST', '/projects', input);
  }

  update(project: string, input: ProjectInput) {
    return gateway.call<ProjectRow>(FUNCTIONS.projects, 'PATCH', `/projects/${project}`, input);
  }

  updateMe(project: string, input: { name?: string; first?: string; skills?: string[]; capacity?: number; ink?: string }) {
    return gateway.call<MemberRow>(FUNCTIONS.projects, 'PATCH', `/projects/${project}/me`, input);
  }

  leave(project: string) {
    return gateway.call<{ left: boolean }>(FUNCTIONS.projects, 'POST', `/projects/${project}/leave`);
  }

  makeOwner(project: string, member: string) {
    return gateway.call<{ owner: boolean }>(FUNCTIONS.projects, 'POST', `/projects/${project}/members/${member}/owner`);
  }

  remove(project: string, member: string) {
    return gateway.call<{ removed: boolean }>(FUNCTIONS.projects, 'DELETE', `/projects/${project}/members/${member}`);
  }

  setRubric(project: string, rubric: { name: string; sample?: boolean; criteria: { name: string; marks: number; asks: string }[] }) {
    return gateway.call<RubricRow>(FUNCTIONS.projects, 'PUT', `/projects/${project}/rubric`, rubric);
  }

  /**
   * Invites a teammate by email. Appwrite emails them a link to /join. While ebru is invite-only, someone without an
   * account cannot be invited this way (Appwrite refuses with invite_only); ask the admins instead with requestInvite.
   */
  async invite(project: string, email: string, name?: string): Promise<void> {
    try {
      await teams.createMembership({ teamId: project, roles: [], email: email.trim(), name, url: `${INVITE_URL}/join` });
    } catch (e) {
      throw ApiError.from(e);
    }
  }

  /** The team's memberships: who joined, who was invited, who owns the project. */
  async memberships(project: string) {
    try {
      return (await teams.listMemberships({ teamId: project })).memberships;
    } catch (e) {
      throw ApiError.from(e);
    }
  }

  requestInvite(input: { email: string; name?: string; project?: string; note?: string }) {
    return gateway.call<{ $id: string }>(FUNCTIONS.projects, 'POST', '/requests', input);
  }

  openRequests() {
    return gateway.call<{ requests: { $id: string; email: string; name: string; project: string; note: string; at: string }[] }>(FUNCTIONS.projects, 'GET', '/admin/requests');
  }

  adminInvite(input: { email: string; name?: string; project?: string; request?: string }) {
    return gateway.call<{ invited: boolean; newAccount: boolean }>(FUNCTIONS.projects, 'POST', '/admin/invites', input);
  }

  decline(request: string) {
    return gateway.call<unknown>(FUNCTIONS.projects, 'POST', `/admin/requests/${request}/decline`);
  }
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
  pointsBy?: 'team' | 'kalem';
  owners?: { member: string; share?: number }[];
  starts?: string;
  due?: string;
  progress?: number;
  locked?: boolean;
  dependsOn?: string[];
  sortKey?: number;
}

/** Tasks, proof, decisions and moves: the board function, and Storage for uploads. */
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

  review(id: string, version: number, accept: boolean) {
    return gateway.call<TaskRow>(FUNCTIONS.board, 'POST', `/tasks/${id}/review`, { version, accept });
  }

  reopen(id: string, version: number) {
    return gateway.call<TaskRow>(FUNCTIONS.board, 'POST', `/tasks/${id}/reopen`, { version });
  }

  removeTask(id: string, version: number) {
    return gateway.call<null>(FUNCTIONS.board, 'DELETE', `/tasks/${id}?version=${version}`);
  }

  import(project: string, tasks: TaskInput[], decisions: { body: string; madeOn?: string }[]) {
    return gateway.call<{ tasks: number; decisions: number }>(FUNCTIONS.board, 'POST', '/tasks/import', { project, tasks, decisions });
  }

  /** Uploads a file privately (only the uploader can see it until the board shares it with the team). */
  async upload(file: File, user: string, onProgress?: (p: number) => void): Promise<string> {
    try {
      const f = await storage.createFile({
        bucketId: APPWRITE.bucket,
        fileId: ID.unique(),
        file,
        permissions: [Permission.read(Role.user(user)), Permission.update(Role.user(user)), Permission.delete(Role.user(user))],
        onProgress: (p) => onProgress?.(p.progress),
      });
      return f.$id;
    } catch (e) {
      throw ApiError.from(e);
    }
  }

  fileUrl(id: string): string {
    return storage.getFileView({ bucketId: APPWRITE.bucket, fileId: id }).toString();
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

  applyMove(id: string) {
    return gateway.call<MoveRow>(FUNCTIONS.board, 'POST', `/moves/${id}/apply`);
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

/** Kalem: the kalem and brief functions. */
export class KalemService {
  status(project: string) {
    return gateway.call<{ ready: boolean; on: boolean; model: string; used: number; allowance: number }>(FUNCTIONS.kalem, 'GET', `/status?project=${project}`);
  }

  capture(project: string, text: string, lang: string) {
    return gateway.call<{ tasks: CapturedTask[]; decisions: { body: string; quote: string }[]; questions: string[] }>(FUNCTIONS.kalem, 'POST', '/capture', { project, text, lang });
  }

  rubric(project: string, text: string) {
    return gateway.call<{ name: string; criteria: { name: string; marks: number; asks: string }[]; readBy: 'kalem' | 'rules' }>(FUNCTIONS.kalem, 'POST', '/rubric', { project, text });
  }

  estimate(project: string, title: string, notes: string, lang: string) {
    return gateway.call<{ points: number; factors: { label: string; value: number }[]; why: string }>(FUNCTIONS.kalem, 'POST', '/estimate', { project, title, notes, lang });
  }

  log(project: string, lang: string) {
    return gateway.call<{ people: { member: string; first: string; summary: string; items: { task: string; title: string; what: string }[] }[]; note: string }>(FUNCTIONS.kalem, 'POST', '/log', { project, lang });
  }

  brief(project: string, lang: string) {
    return gateway.call<{ brief: BriefRow; fresh: boolean }>(FUNCTIONS.brief, 'POST', '/brief', { project, lang });
  }
}

export const projects = new ProjectService();
export const board = new BoardService();
export const kalem = new KalemService();
