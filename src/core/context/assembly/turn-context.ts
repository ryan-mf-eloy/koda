import type { ContextRun, Envelope, MessagesRead } from '../ports';

/**
 * Sections 11 and 13 of L07 §5.1 at M3. Section 13 holds the date and time (to the minute), the
 * reply-to quote and the trigger payload (wrapped untrusted); recalled memory (L11) and knowledge
 * snippets (L13) arrive at M4 and take their slots here then. Section 11 holds the handoff summary
 * (L06 §5.8); compaction summaries are M4.
 */

const QUOTE_MAX_CHARS = 2_000;

export function formatTurnTime(at: number, timeZone: string): string {
  const zone = resolveZone(timeZone);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(at);
  return `${parts} (${zone})`;
}

/** `auto` (L26 §5.5) is the machine's zone; an unknown zone falls back to UTC. */
function resolveZone(setting: string): string {
  const zone =
    setting === 'auto' ? Intl.DateTimeFormat().resolvedOptions().timeZone : setting.trim();
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: zone });
    return zone;
  } catch {
    return 'UTC';
  }
}

export interface TurnInput {
  run: ContextRun;
  now: number;
  timeZone: string;
  messages: MessagesRead;
  envelope: Envelope;
}

/** Section 13 text: one delimited block appended to the run's triggering user message. */
export function buildTurnContext(input: TurnInput): string {
  const { run, messages, envelope } = input;
  const lines = [`Date and time: ${formatTurnTime(input.now, input.timeZone)}`];
  const replyTo = run.inputMessageId === null ? null : messages.replyToOf(run.inputMessageId);
  if (replyTo !== null) {
    const quoted = messages.text(replyTo);
    if (quoted !== undefined) {
      const text =
        quoted.length > QUOTE_MAX_CHARS ? `${quoted.slice(0, QUOTE_MAX_CHARS)}…` : quoted;
      lines.push(`Replying to:\n${text.replace(/^/gm, '> ')}`);
    }
  }
  const payload = messages.triggerPayload(run.runId);
  if (payload !== null) {
    lines.push(`Trigger payload:\n${envelope.wrap(`run:${run.runId}`, payload)}`);
  }
  return `<turn_context>\n${lines.join('\n\n')}\n</turn_context>`;
}

/** Section 11: the handoff summary, wrapped when the source session was tainted (R56). */
export function buildPreamble(input: {
  run: ContextRun;
  messages: MessagesRead;
  envelope: Envelope;
}): string | null {
  const summary = input.messages.handoffSummary(input.run.sessionId);
  if (summary === null || summary.trim() === '') return null;
  const body = input.run.sessionTainted
    ? input.envelope.wrap(`session:${input.run.sessionId}`, summary)
    : summary;
  return `<handoff_summary>\n${body}\n</handoff_summary>`;
}
