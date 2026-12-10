import { formatBytes, formatDuration, formatRelative, formatTokens } from './format';

describe('format', () => {
  it('compacts token counts', () => {
    expect(formatTokens(950)).toBe('950');
    expect(formatTokens(1799)).toBe('1.8k');
    expect(formatTokens(2_400_000)).toBe('2.4M');
    expect(formatTokens(200_000)).toBe('200k');
    expect(formatTokens(1_000_000)).toBe('1M');
  });

  it('uses the locale decimal separator for token counts', () => {
    expect(formatTokens(15_600, 'pt-BR')).toBe('15,6k');
    expect(formatTokens(2_400_000, 'pt-BR')).toBe('2,4M');
    expect(formatTokens(128_000, 'pt-BR')).toBe('128k');
    expect(formatTokens(1_240_000, 'en')).toBe('1.2M');
  });

  it('formats durations with at most two units', () => {
    expect(formatDuration(38)).toBe('38s');
    expect(formatDuration(95)).toBe('1m 35s');
    expect(formatDuration(2 * 3600 + 48 * 60)).toBe('2h 48m');
    expect(formatDuration(4 * 86_400 + 6 * 3600)).toBe('4d 6h');
  });

  it('formats relative time compactly', () => {
    const now = new Date('2026-12-10T12:00:00Z');
    expect(formatRelative('2026-12-10T11:59:50Z', now)).toBe('now');
    expect(formatRelative('2026-12-10T11:54:00Z', now)).toBe('6m');
    expect(formatRelative('2026-12-10T09:00:00Z', now)).toBe('3h');
    expect(formatRelative('2026-12-08T12:00:00Z', now)).toBe('2d');
  });

  it('formats bytes', () => {
    expect(formatBytes(1.2 * 1024 ** 3)).toBe('1.2 GB');
  });
});
