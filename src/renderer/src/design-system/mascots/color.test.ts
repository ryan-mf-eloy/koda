import { hueColor, hueSoft, mascotPalette } from './color';

const oklch = /^oklch\(\d(\.\d+)? \d(\.\d+)? \d+(\.\d+)?( \/ \d(\.\d+)?)?\)$/;

describe('mascotPalette', () => {
  it.each([0, 55, 85, 155, 245, 300, 359.9, 400, -20])('returns oklch colors for hue %s', (hue) => {
    for (const value of Object.values(mascotPalette(hue))) expect(value).toMatch(oklch);
  });

  it('keeps hues in 0–360', () => {
    expect(hueColor(400)).toContain(' 40)');
    expect(hueColor(-20)).toContain(' 340)');
  });

  it('supports overrides and alpha', () => {
    expect(hueColor(245, { l: 0.5, c: 0.1 })).toBe('oklch(0.5 0.1 245)');
    expect(hueSoft(155)).toMatch(/\/ 0\.16\)$/);
  });
});
