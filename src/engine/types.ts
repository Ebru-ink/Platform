// shared plain-data domain types for fairproof and fairguard

// lowercase skill name
export type Skill = string;

export interface Member {
  id: string;
  name: string;
  first: string;
  role: string;
  // skills the member can handle solo
  skills: Skill[];
  // subset of skills the member can lead
  leads?: Skill[];
  // skills the member wants to learn by pairing (disjoint from skills)
  learning?: Skill[];
  // css color for charts and avatars
  color: string;
  // light background tint for cards
  tint: string;
  // optional avatar path
  avatar?: string;
}

export type TaskStatus = 'backlog' | 'todo' | 'doing' | 'review' | 'done';

export type EvidenceKind =
  | 'commit'
  | 'pull'
  | 'design'
  | 'doc'
  | 'file'
  | 'screenshot'
  | 'link'
  | 'review'
  | 'test';

export interface Evidence {
  id: string;
  kind: EvidenceKind;
  title: string;
  // source platform (e.g. github, figma, drive, upload)
  source: string;
  author: string;
  at: string;
  // 0..1 ai relevance score
  relevance: number;
  // kalem proof analysis result, pending state, or unread reason
  seen?: EvidenceSeen | 'reading' | { unread: 'kalem_off' | 'ai_off' | 'failed' };
  // uploaded file id or path
  file?: string;
  // external url for link evidence
  url?: string;
}

export interface EvidenceSeen {
  summary: string;
  shows: string[];
  missing: string[];
  // method used by kalem to inspect the proof
  how: 'image' | 'file' | 'text' | 'link' | 'none';
}

export interface ProofTogether {
  // 0..1 combined task coverage
  complete: number;
  summary: string;
  covered: string[];
  missing: string[];
  ask?: string;
}

export interface Assignment {
  member: string;
  // ownership fraction (shares sum to 1)
  share: number;
}

export interface Execution {
  reviewedBy?: string;
  merged?: boolean;
  accepted?: boolean;
}

export interface DifficultyFactor {
  label: string;
  // point contribution to total estimate
  value: number;
}

// kalem task difficulty and hour estimate
export interface TaskEstimate {
  // 1 (routine) to 5 (very hard)
  difficulty: number;
  // estimated focused hours [low, high]
  hours: [number, number];
  confidence: 'low' | 'medium' | 'high';
  why: string;
  // suggested split for 8+ point tasks
  split?: string;
}

export interface Task {
  id: string;
  title: string;
  epic: string;
  skills: Skill[];
  status: TaskStatus;
  // fibonacci effort points
  points: number;
  difficulty?: DifficultyFactor[];
  // kalem estimate payload or status
  estimate?: TaskEstimate | 'estimating' | 'failed' | 'off';
  // creator member id
  createdBy?: string;
  // feedback note when sent back from review
  reviewNote?: string;
  assignees: Assignment[];
  // iso date (yyyy-mm-dd)
  due: string;
  // earliest start date (iso)
  start?: string;
  completedAt?: string;
  // 0..1 in-progress completion
  progress?: number;
  evidence: Evidence[];
  // combined kalem check across all task evidence
  together?: ProofTogether;
  execution: Execution;
  // prevents full reassignment (fairguard may still split)
  locked?: boolean;
  dependsOn?: string[];
  description?: string;
}

export interface Team {
  id: string;
  name: string;
  project: string;
  members: Member[];
  // reference iso date for overdue checks
  today: string;
  // project deadline (iso date)
  deadline: string;
}
