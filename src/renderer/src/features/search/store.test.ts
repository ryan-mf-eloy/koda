import { describe, expect, it } from 'vitest';
import { pushRecent } from './store';

describe('pushRecent', () => {
  it('moves a path to the front without duplicates', () => {
    expect(pushRecent(['/a', '/b', '/c'], '/b')).toEqual(['/b', '/a', '/c']);
  });

  it('caps the list', () => {
    expect(pushRecent(['/a', '/b', '/c'], '/d', 3)).toEqual(['/d', '/a', '/b']);
  });
});
