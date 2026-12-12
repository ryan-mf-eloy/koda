/**
 * Guardrails (L09): policy, rules, taint and egress lists (package G); approvals, budgets, the kill
 * switch and loop limits (package A).
 */
export type * from './ports';
export { createGuardrailsPolicy, type GuardrailsPolicy, type GuardrailsPolicyDeps } from './module';
export type { GuardrailsService } from './service/guardrails';
export type { MachineFacts } from './service/policy-context';
export type { RuleStore } from './rules/store';
export type { RuleSource } from './rules/view';
export type { TaintStore } from './taint/store';
export type { EgressStore, EgressInput } from './egress/store';
export type { AuditStore, AuditFilter } from './audit/store';
export type { FirstUseStore } from './audit/first-use';
export { builtInDenylist, expandDenyEntries, type DenyPlatform } from './paths/denylist';
export { checkScope, realpathAll, resolvePath, type ResolveOptions } from './paths/resolve';
export {
  countEntries,
  listChecked,
  mkdirChecked,
  readChecked,
  writeChecked,
  type CheckedFsOptions,
  type ListedEntry,
} from './paths/checked-fs';
export type { ScopeRoots } from './paths/scope';
export { parseCommandLine } from './argv/parse';
export type { CommandLine, ShellTarget } from './argv/types';
export { EGRESS_HOSTS_COVERED, GUARDRAIL_RULES_COVERED } from './rules/covered';
export { normaliseUrl } from './taint/store';

// Package A: approvals, budgets, kill switch and loop limits.
export * from './approvals';
export * from './budgets';
export * from './kill-switch';
export * from './limits';
