import type { Provider } from '@/domain';
import { applyLive, initialLive, tick } from './live';
import { planStatusBar, planWidth, type StatusMeasurements } from './overflow';
import { byTightest, displayRatio, usageProviders, usageTone, worstTone } from './usage';

const measurements: StatusMeasurements = {
  usage: {
    a: { full: 200, 'no-bar': 170, 'no-label': 90 },
    b: { full: 180, 'no-bar': 150, 'no-label': 80 },
  },
  overflow: 30,
  items: {
    agents: 80,
    needsYou: 40,
    today: 120,
    branch: 160,
    terminals: 40,
    ports: 40,
    memory: 60,
    hosts: 70,
    sync: 30,
    notifications: 30,
  },
  gap: 4,
  spacer: 16,
};

const full = planWidth(
  { level: 'full', visibleProviders: ['a', 'b'], collapsedProviders: [], hidden: new Set() },
  measurements,
);

describe('usage tone', () => {
  it('turns warning at 80% and danger at 95%', () => {
    expect(usageTone(0.79)).toBe('neutral');
    expect(usageTone(0.8)).toBe('warning');
    expect(usageTone(0.949)).toBe('warning');
    expect(usageTone(0.95)).toBe('danger');
    expect(usageTone(1)).toBe('danger');
  });

  it('picks the loudest tone', () => {
    expect(worstTone([])).toBe('neutral');
    expect(worstTone(['neutral', 'danger', 'warning'])).toBe('danger');
  });

  it('shows used or remaining', () => {
    expect(displayRatio(0.42, 'used')).toBe(0.42);
    expect(displayRatio(0.42, 'remaining')).toBeCloseTo(0.58);
    expect(displayRatio(1.2, 'remaining')).toBe(0);
  });

  it('sorts windows and providers tightest first', () => {
    const windows = [
      { id: 'x', label: 'x', used: 0.4, resetsInSeconds: 10, stale: false },
      { id: 'y', label: 'y', used: 0.9, resetsInSeconds: 10, stale: false },
    ];
    expect(byTightest(windows).map((w) => w.id)).toEqual(['y', 'x']);
    const provider = (id: string, used: number, status: Provider['status'] = 'connected') =>
      ({
        id,
        status,
        usage: used ? [{ id, label: id, used, resetsInSeconds: 1, stale: false }] : [],
      }) as Provider;
    expect(
      usageProviders([
        provider('p', 0.2),
        provider('q', 0.7),
        provider('r', 0),
        provider('s', 0.9, 'error'),
      ]).map((p) => p.id),
    ).toEqual(['q', 'p']);
  });
});

describe('status bar overflow plan', () => {
  it('shows everything when there is room', () => {
    const plan = planStatusBar(full, ['a', 'b'], measurements);
    expect(plan.level).toBe('full');
    expect(plan.hidden.size).toBe(0);
    expect(plan.collapsedProviders).toEqual([]);
  });

  it('hides right-side items from right to left first', () => {
    const plan = planStatusBar(full - 30, ['a', 'b'], measurements);
    expect([...plan.hidden]).toEqual(['notifications']);
    const tighter = planStatusBar(full - 100, ['a', 'b'], measurements);
    expect([...tighter.hidden]).toEqual(['notifications', 'sync', 'hosts']);
    expect(tighter.level).toBe('full');
  });

  it('drops usage bars, then labels, before folding providers', () => {
    const noBar = planStatusBar(full - 320, ['a', 'b'], measurements);
    expect(noBar.level).toBe('no-bar');
    expect(noBar.hidden.has('branch')).toBe(false);
    const noLabel = planStatusBar(full - 600, ['a', 'b'], measurements);
    expect(noLabel.level).toBe('no-label');
    expect(noLabel.visibleProviders).toEqual(['a', 'b']);
  });

  it('folds the least constrained provider first and keeps Today and Needs you longest', () => {
    const plan = planStatusBar(330, ['a', 'b'], measurements);
    expect(plan.visibleProviders).toEqual(['a']);
    expect(plan.collapsedProviders).toEqual(['b']);
    expect(plan.hidden.has('today')).toBe(false);
    expect(plan.hidden.has('agents')).toBe(true);
  });

  it('never hides Needs you', () => {
    const plan = planStatusBar(0, ['a', 'b'], measurements);
    expect(plan.hidden.has('needsYou')).toBe(false);
    expect(plan.hidden.has('today')).toBe(true);
    expect(plan.visibleProviders).toEqual([]);
    expect(plan.collapsedProviders).toEqual(['a', 'b']);
  });
});

describe('live numbers', () => {
  it('spends tokens and money on every tick', () => {
    const next = tick(initialLive, 4, ['p/w'], () => 0.5);
    expect(next.elapsedSeconds).toBe(4);
    expect(next.tokens).toBeGreaterThan(0);
    expect(next.costUsd).toBeGreaterThan(0);
    expect(next.bumps['p/w']).toBeGreaterThan(0);
  });

  it('counts reset timers down and applies bumps', () => {
    const providers = [
      {
        id: 'p',
        usage: [
          { id: 'w', label: 'w', used: 0.5, resetsInSeconds: 100, stale: false },
          { id: 'v', label: 'v', used: 0.2, resetsInSeconds: 3, stale: false },
        ],
      },
    ] as Provider[];
    const [next] = applyLive(providers, {
      ...initialLive,
      elapsedSeconds: 4,
      bumps: { 'p/w': 0.01 },
    });
    expect(next!.usage[0]!.used).toBeCloseTo(0.51);
    expect(next!.usage[0]!.resetsInSeconds).toBe(96);
    expect(next!.usage[1]!.used).toBe(0);
    expect(applyLive(providers, initialLive)).toBe(providers);
  });
});
