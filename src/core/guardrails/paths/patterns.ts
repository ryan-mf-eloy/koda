import { components } from './scope';

/**
 * File name patterns of L09: sensitive files (§5.2 step 18), instruction files (§5.15 effect 2,
 * step 17) and CI/hook configuration (§5.15 "Independent of taint"). Matched on components,
 * case-insensitively (a `.ENV` on macOS is the same file).
 */

/** `.env`, `.env.*` except `.env.example`, `*.pem`, `*.key`, `id_*`. */
export function isSensitiveName(name: string): boolean {
  const n = name.toLowerCase();
  if (n === '.env') return true;
  if (n.startsWith('.env.')) return n !== '.env.example';
  return n.endsWith('.pem') || n.endsWith('.key') || n.startsWith('id_');
}

export function isSensitiveFile(path: string): boolean {
  const parts = components(path);
  return isSensitiveName(parts[parts.length - 1] ?? '');
}

const INSTRUCTION_NAMES = new Set(['agents.md', 'claude.md', 'gemini.md', '.cursorrules']);
const INSTRUCTION_DIRS = new Set(['.claude', '.agents', '.codex']);

export function isInstructionFile(path: string): boolean {
  const parts = components(path).map((p) => p.toLowerCase());
  const name = parts[parts.length - 1] ?? '';
  if (INSTRUCTION_NAMES.has(name)) return true;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i] ?? '';
    if (INSTRUCTION_DIRS.has(part)) return true;
    if (part === '.cursor' && parts[i + 1] === 'rules' && i + 1 < parts.length - 1) return true;
    if (part === '.github' && parts[i + 1] === 'copilot-instructions.md') return true;
  }
  return false;
}

export function isWorkflowFile(path: string): boolean {
  const parts = components(path).map((p) => p.toLowerCase());
  const name = parts[parts.length - 1] ?? '';
  if (name === '.gitlab-ci.yml') return true;
  for (let i = 0; i < parts.length - 1; i++) {
    if (parts[i] === '.husky') return true;
    if (parts[i] === '.github' && parts[i + 1] === 'workflows' && i + 1 < parts.length - 1)
      return true;
  }
  return false;
}
