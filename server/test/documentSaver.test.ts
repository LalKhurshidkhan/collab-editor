import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { DocumentSaver } from '../src/realtime/DocumentSaver.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test('waits for a pause in the typing, then writes once', async () => {
  const write = vi.fn(async () => {});
  const saver = new DocumentSaver({ write, onError: vi.fn() });
  for (let i = 0; i < 5; i += 1) {
    saver.markChanged();
    await vi.advanceTimersByTimeAsync(1000);
  }
  expect(write).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1000);
  expect(write).toHaveBeenCalledOnce();
});

test('writes at least every 10 seconds when the typing never pauses', async () => {
  const write = vi.fn(async () => {});
  const saver = new DocumentSaver({ write, onError: vi.fn() });
  for (let i = 0; i < 25; i += 1) {
    saver.markChanged();
    await vi.advanceTimersByTimeAsync(1000);
  }
  expect(write).toHaveBeenCalledTimes(2);
});

test('tries again after a failed write', async () => {
  const write = vi.fn(async () => {}).mockRejectedValueOnce(new Error('database is away'));
  const onError = vi.fn();
  const saver = new DocumentSaver({ write, onError });
  saver.markChanged();
  const stored = saver.saveUntilStored();
  await vi.advanceTimersByTimeAsync(5000);
  await stored;
  expect(onError).toHaveBeenCalledOnce();
  expect(write).toHaveBeenCalledTimes(2);
});

test('does not write when nothing changed', async () => {
  const write = vi.fn(async () => {});
  await new DocumentSaver({ write, onError: vi.fn() }).save();
  expect(write).not.toHaveBeenCalled();
});
