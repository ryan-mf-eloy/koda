import { approvalBlock } from './approval-block';
import type { PendingApproval } from './pending';

const t = (key: string, params?: Record<string, unknown>) =>
  `T(${key}${params ? JSON.stringify(params) : ''})`;

const hostName = () => 'mac-mini';

const approval = (extra: Partial<PendingApproval> = {}): PendingApproval => ({
  id: 'apr_1' as PendingApproval['id'],
  kind: 'egress',
  toolName: 'web_fetch',
  target: 'api.example.com',
  reasons: [],
  details: [],
  options: ['allow-once', 'always-allow', 'deny'],
  alwaysOffered: true,
  expiresAt: null,
  pending: true,
  answer: null,
  messageId: null,
  agentId: null,
  ...extra,
});

describe('approvalBlock (follow-up C: the egress card shows its host and options)', () => {
  it('names the host an egress approval asks about, ahead of the reasons', () => {
    const block = approvalBlock(approval({ reasons: ['Not on the allow-list.'] }), t, hostName);
    expect(block.description).toBe(
      'T(pending.target.egress{"target":"api.example.com"}) Not on the allow-list.',
    );
    expect(block.options.map((o) => o.id)).toEqual(['allow-once', 'always-allow', 'deny']);
    expect(block.options.find((o) => o.id === 'deny')?.tone).toBe('danger');
  });

  it('does not repeat a target the Core already put among the detail rows', () => {
    const block = approvalBlock(
      approval({ details: [{ label: 'URL', value: 'api.example.com' }] }),
      t,
      hostName,
    );
    expect(block.description).toBeUndefined();
    expect(block.details).toEqual([{ label: 'URL', value: 'api.example.com' }]);
  });

  it('labels the target of another kind plainly, and says nothing without one', () => {
    expect(approvalBlock(approval({ kind: 'tool' }), t, hostName).description).toBe(
      'T(pending.target.default{"target":"api.example.com"})',
    );
    expect(approvalBlock(approval({ target: null }), t, hostName).description).toBeUndefined();
  });

  it('says that "Always allow" of a host counts for that run there', () => {
    const label = (extra: Partial<PendingApproval>) =>
      approvalBlock(approval(extra), t, hostName).options.find((o) => o.id === 'always-allow')
        ?.label;
    expect(label({})).toBe('T(pending.option.always-allow)');
    expect(label({ hostId: 'hst_1' as NonNullable<PendingApproval['hostId']> })).toBe(
      'T(pending.option.always-allow-host{"host":"mac-mini"})',
    );
  });

  it('L23 §5.11: the card of a fill names what is filled in, and the host that this computer knows', () => {
    const details = [
      { label: 'Host', value: 'mac-mini' },
      { label: 'Site', value: 'https://example.com' },
    ];
    const hostId = 'hst_1' as NonNullable<PendingApproval['hostId']>;
    const fill = { kind: 'tool', about: 'fill', target: 'https://example.com', hostId } as const;
    const block = approvalBlock(approval({ ...fill, details }), t, hostName);
    expect(block.title).toMatch(/^T\(pending\.approval\.fill/);
    expect(block.description).toBeUndefined();
    expect(block.details).toEqual(details);
  });

  it('L24b §5.18: a question that a host asks says whose it is', () => {
    const hostId = 'hst_1' as NonNullable<PendingApproval['hostId']>;
    const block = approvalBlock(
      approval({ kind: 'tool', about: 'screen', target: null, hostId }),
      t,
      hostName,
    );
    expect(block.title).toMatch(/^T\(pending\.approval\.screen/);
    expect(block.description).toBe('T(pending.onHost{"host":"mac-mini"})');
  });
});
