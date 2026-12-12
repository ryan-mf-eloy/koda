/**
 * Package U's `request_secret` (L08 §5.10, L03 §5.4): agent-origin Secure Forms bound to one
 * origin and to the requesting agent; the run receives refs only.
 */
export {
  AGENT_FORM_PURPOSE,
  createAgentForms,
  type AgentFormOutcome,
  type AgentForms,
  type AgentFormsDeps,
} from './agent-forms';
export { originOfHost, requestSecretTool } from './request-secret';
