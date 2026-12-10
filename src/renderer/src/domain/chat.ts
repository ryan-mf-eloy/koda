import type { ID, ISODate, Tone } from './common';
import type { PermissionMode, ReasoningEffort } from './agent';

export type ConversationKind =
  | 'dm' // one agent
  | 'channel' // several agents, one lead
  | 'session'; // coding session inside a project worktree

export interface Conversation {
  id: ID;
  kind: ConversationKind;
  title: string;
  /** Short tag shown beside the title (channel topic, agent role). */
  tag?: string;
  agentIds: ID[];
  leadAgentId?: ID;
  preview: string;
  updatedAt: ISODate;
  unread: number;
  pinned?: boolean;
  /** Set for coding sessions. */
  worktreeId?: ID;
  modelId?: ID;
}

export type ToolCallStatus = 'running' | 'done' | 'failed';

/** One row inside a collapsed "Worked for 38s" group. */
export interface ToolCall {
  id: ID;
  kind: 'read' | 'edit' | 'create' | 'delete' | 'run' | 'search' | 'web' | 'think' | 'tool';
  /** Verb shown in the row: "Read", "Edited", "Running". */
  label: string;
  /** File path, command or query — rendered in mono. */
  target?: string;
  status: ToolCallStatus;
  added?: number;
  removed?: number;
  output?: string;
}

export interface FormField {
  id: ID;
  kind: 'text' | 'textarea' | 'select' | 'radio' | 'checkbox' | 'number' | 'date' | 'toggle';
  label: string;
  placeholder?: string;
  help?: string;
  required?: boolean;
  options?: { value: string; label: string; description?: string }[];
  defaultValue?: string | number | boolean | string[];
}

export interface DiffLine {
  kind: 'context' | 'add' | 'del';
  oldNumber?: number;
  newNumber?: number;
  content: string;
}

export interface DiffHunk {
  header: string;
  lines: DiffLine[];
}

export interface DiffFile {
  path: string;
  previousPath?: string;
  status: 'modified' | 'added' | 'deleted' | 'renamed';
  language: string;
  added: number;
  removed: number;
  hunks: DiffHunk[];
}

/** Every rich element a message can contain. Rendered by features/chat BlockRenderer. */
export type MessageBlock =
  | { type: 'text'; markdown: string }
  | { type: 'code'; language: string; code: string; filename?: string }
  | { type: 'diff'; file: DiffFile }
  | {
      type: 'images';
      images: { id: ID; src: string; alt: string; width: number; height: number }[];
    }
  | {
      type: 'audio';
      title: string;
      durationSeconds: number;
      waveform: number[];
      transcript?: string;
    }
  | {
      type: 'link';
      url: string;
      title: string;
      description: string;
      site: string;
      image?: string;
    }
  | { type: 'file'; name: string; sizeBytes: number; mime: string }
  | { type: 'table'; columns: string[]; rows: string[][]; caption?: string }
  | {
      type: 'chart';
      title: string;
      chart: 'line' | 'bar' | 'area' | 'donut';
      series: { name: string; values: number[] }[];
      labels: string[];
      unit?: string;
    }
  | {
      /** The agent asks before doing something consequential. */
      type: 'decision';
      id: ID;
      title: string;
      description?: string;
      /** What exactly will happen, shown in a quiet inset. */
      details?: { label: string; value: string }[];
      options: {
        id: ID;
        label: string;
        description?: string;
        tone?: Tone;
        recommended?: boolean;
      }[];
      /** Set once answered. */
      resolvedOptionId?: ID;
    }
  | {
      type: 'form';
      id: ID;
      title: string;
      description?: string;
      fields: FormField[];
      submitLabel: string;
      submitted?: boolean;
    }
  | { type: 'task'; taskId: ID }
  | { type: 'pull-request'; repoId: ID; number: number }
  | { type: 'ci'; repoId: ID; pipelineId: ID }
  | { type: 'issue'; repoId: ID; number: number }
  | { type: 'artifact'; artifactId: ID; agentId: ID }
  | { type: 'sources'; sources: { title: string; url: string; site: string }[] }
  | { type: 'memory'; text: string }
  | { type: 'error'; title: string; detail: string; retryable: boolean }
  | {
      /** Collapsed reasoning + tool calls between replies. */
      type: 'work';
      durationSeconds: number;
      status: 'running' | 'done';
      calls: ToolCall[];
    }
  | {
      /** A sub-agent started by a coordinator, or an update from it. */
      type: 'worker';
      event: 'started' | 'update' | 'finished' | 'failed';
      name: string;
      providerId: ID;
      conversationId?: ID;
      at: ISODate;
      summary?: string;
    }
  | {
      type: 'plan';
      title: string;
      steps: { label: string; status: 'pending' | 'active' | 'done' }[];
    };

export type MessageBlockType = MessageBlock['type'];

export interface Reaction {
  emoji: string;
  count: number;
  mine: boolean;
}

export interface Message {
  id: ID;
  conversationId: ID;
  author: { kind: 'user' } | { kind: 'agent'; agentId: ID } | { kind: 'system' };
  createdAt: ISODate;
  blocks: MessageBlock[];
  /** True while the agent is still producing this message. */
  streaming?: boolean;
  reactions?: Reaction[];
  replyToId?: ID;
  /** File chips attached by the user. */
  attachments?: { name: string; sizeBytes: number; mime: string }[];
}

export interface SlashCommand {
  id: ID;
  name: string;
  description: string;
}

/** State of the composer controls for a conversation. */
export interface ComposerSettings {
  modelId: ID;
  effort: ReasoningEffort;
  permissionMode: PermissionMode;
}
