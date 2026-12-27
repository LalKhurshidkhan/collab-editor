import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AttemptLimiter } from '../src/auth/attemptLimiter.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test('allows the limit, then blocks until the window is over', () => {
  const limiter = new AttemptLimiter({ limit: 2, windowMs: 1000 });
  expect([limiter.take('ana'), limiter.take('ana'), limiter.take('ana')]).toEqual([
    true,
    true,
    false,
  ]);
  vi.advanceTimersByTime(1000);
  expect(limiter.take('ana')).toBe(true);
});

test('counts each key separately', () => {
  const limiter = new AttemptLimiter({ limit: 1, windowMs: 1000 });
  expect(limiter.take('ana')).toBe(true);
  expect(limiter.take('ben')).toBe(true);
  expect(limiter.take('ana')).toBe(false);
});

test('an attempt that is given back can be used again', () => {
  const limiter = new AttemptLimiter({ limit: 1, windowMs: 1000 });
  limiter.take('ana');
  limiter.giveBack('ana');
  expect(limiter.take('ana')).toBe(true);
});
