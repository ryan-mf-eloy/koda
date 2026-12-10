/**
 * Simulated "Improve with AI": restructures instructions into clear sections and adds the
 * guardrails every agent should have. Deterministic, so Undo always restores the same text.
 */
export function improveInstructions(text: string): string {
  const body = text.trim();
  const has = (heading: string) => new RegExp(`^#\\s+${heading}`, 'im').test(body);
  const parts = [body || '# Role\nDescribe who this agent is in one sentence.'];
  if (!has('How you work')) {
    parts.push(
      '# How you work\n- Restate the goal in one line before starting anything longer than a few minutes.\n- Prefer the smallest change that fully solves the problem.\n- When something is ambiguous, ask one focused question instead of guessing.',
    );
  }
  if (!has('Boundaries')) {
    const rules = [
      '- Ask before anything that sends, spends, deletes or publishes.',
      '- Never share credentials or personal data outside the workspace.',
    ].filter((rule) => !body.toLowerCase().includes(rule.slice(2).toLowerCase()));
    if (rules.length > 0) parts.push(['# Boundaries', ...rules].join('\n'));
  }
  if (!has('Output')) {
    parts.push(
      '# Output\nLead with the outcome. Follow with at most three bullets of detail and link every source or file you used.',
    );
  }
  return parts.join('\n\n');
}
