import type { ID, ISODate } from './common';

/** Visual + behavioural state of an agent's mascot. */
export type AgentMood =
  | 'idle'
  | 'thinking'
  | 'working'
  | 'speaking'
  | 'success'
  | 'error'
  | 'waiting' // needs a decision from the user
  | 'sleeping';

/** Plush silhouettes. */
export type MascotShape =
  | 'circle'
  | 'square'
  | 'diamond'
  | 'cloud'
  | 'drop'
  | 'capsule'
  | 'star'
  | 'bean';

/** The closed fur palette. Each name maps to tuned colours in design-system/mascots. */
export type MascotHue =
  | 'coral'
  | 'tangerine'
  | 'honey'
  | 'moss'
  | 'mint'
  | 'lagoon'
  | 'sky'
  | 'iris'
  | 'orchid'
  | 'cocoa'
  | 'fog';

/** The one accessory a mascot may wear. */
export type MascotAccessory =
  | 'none'
  | 'cap'
  | 'tophat'
  | 'beanie'
  | 'crown'
  | 'glasses'
  | 'sunglasses'
  | 'monocle'
  | 'earring'
  | 'cigar'
  | 'bowtie'
  | 'scarf'
  | 'headphones'
  | 'tuft'
  | 'moustache';

/** Everything needed to draw a mascot. Same spec → same character, always. */
export interface MascotSpec {
  /** Drives the fur pattern and blink rhythm, so two identical specs still feel individual. */
  seed: string;
  shape: MascotShape;
  hue: MascotHue;
  accessory: MascotAccessory;
}

export type ReasoningEffort = 'low' | 'medium' | 'high' | 'max';
export type PermissionMode = 'ask' | 'auto-edit' | 'full-access' | 'plan';

export interface MemoryEntry {
  id: ID;
  title: string;
  content: string;
  kind: 'fact' | 'preference' | 'project' | 'feedback';
  source: 'user' | 'agent';
  updatedAt: ISODate;
  pinned?: boolean;
}

export interface KnowledgeItem {
  id: ID;
  kind: 'file' | 'link' | 'folder' | 'repo';
  name: string;
  /** URL for links, path for files/folders. */
  location: string;
  sizeBytes?: number;
  status: 'indexed' | 'indexing' | 'failed';
  /** 0–1 while indexing. */
  progress?: number;
  addedAt: ISODate;
}

export interface Skill {
  id: ID;
  name: string;
  description: string;
  enabled: boolean;
  source: 'built-in' | 'library' | 'agent';
}

export type RoutineTrigger =
  | { kind: 'schedule'; cron: string; label: string }
  | { kind: 'event'; integrationId: ID; event: string; label: string }
  | { kind: 'webhook'; label: string };

/** A saved instruction the agent runs on a trigger. */
export interface Routine {
  id: ID;
  name: string;
  instruction: string;
  trigger: RoutineTrigger;
  enabled: boolean;
  lastRunAt?: ISODate;
  nextRunAt?: ISODate;
}

export interface Artifact {
  id: ID;
  title: string;
  kind: 'document' | 'page' | 'code' | 'image' | 'sheet' | 'slides';
  summary: string;
  updatedAt: ISODate;
  sizeBytes?: number;
}

export interface AgentToolGrant {
  integrationId: ID;
  access: 'read' | 'write' | 'off';
  requiresApproval: boolean;
}

export interface AgentPermissions {
  mode: PermissionMode;
  canSendMessages: boolean;
  canSpendMoney: boolean;
  canDeleteFiles: boolean;
  canPublish: boolean;
  /** Who may talk to this agent. */
  audience: 'only-me' | 'workspace' | 'anyone';
}

export interface AgentActivity {
  id: ID;
  at: ISODate;
  kind: 'message' | 'task' | 'routine' | 'memory' | 'error' | 'tool';
  summary: string;
}

export interface Agent {
  id: ID;
  name: string;
  /** Short role tag shown next to the name, e.g. "Team lead". */
  role: string;
  description: string;
  mascot: MascotSpec;
  mood: AgentMood;
  /** One line describing what the agent is doing now, if anything. */
  activity?: string;
  providerId: ID;
  modelId: ID;
  effort: ReasoningEffort;
  instructions: string;
  memoryEnabled: boolean;
  memory: MemoryEntry[];
  knowledge: KnowledgeItem[];
  tools: AgentToolGrant[];
  skills: Skill[];
  routines: Routine[];
  artifacts: Artifact[];
  permissions: AgentPermissions;
  recentActivity: AgentActivity[];
  /** 0–1 share of the context window in use. */
  contextUsage: number;
  workingCount: number;
  createdAt: ISODate;
  /** Usage over the last seven days, for the agent overview. */
  stats?: AgentStats;
}

export interface AgentStats {
  messages: number;
  tasksDone: number;
  tokensThisWeek: number;
  costThisWeekUsd: number;
  /** Tokens per day, oldest first (7 values). */
  tokensByDay: number[];
}

/** Ready-made agent a user can add from the gallery. */
export interface AgentTemplate {
  id: ID;
  name: string;
  role: string;
  description: string;
  category: 'engineering' | 'research' | 'product' | 'design' | 'operations' | 'personal';
  mascot: MascotSpec;
  skills: string[];
}
