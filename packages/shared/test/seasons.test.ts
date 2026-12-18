import { describe, expect, it } from 'vitest';
import { seasonStatus } from '../src/seasons.js';

describe('seasonStatus', () => {
  const start = Date.parse('2026-01-01T00:00:00Z');
  const end = Date.parse('2026-04-01T00:00:00Z');

  it('labels the window boundaries', () => {
    expect(seasonStatus(start, end, start - 1)).toBe('UPCOMING');
    expect(seasonStatus(start, end, start)).toBe('ACTIVE');
    expect(seasonStatus(start, end, end - 1)).toBe('ACTIVE');
    expect(seasonStatus(start, end, end)).toBe('ENDED');
  });
});
