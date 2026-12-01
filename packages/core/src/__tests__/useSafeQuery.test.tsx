import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearQueryCache, serializeKey, useSafeQuery } from '../useSafeQuery';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

afterEach(() => {
  cleanup();
  clearQueryCache();
  vi.restoreAllMocks();
});

describe('serializeKey', () => {
  it('serializes primitive keys deterministically without type collisions', () => {
    expect(serializeKey('user')).toBe(serializeKey(['user']));
    expect(serializeKey([null])).not.toBe(serializeKey([undefined]));
    expect(serializeKey([1])).not.toBe(serializeKey(['1']));
    expect(serializeKey([Number.NaN])).not.toBe(serializeKey([null]));
    expect(serializeKey([true])).not.toBe(serializeKey(['true']));
  });
});

describe('useSafeQuery', () => {
  it('prevents race conditions on rapid key change and discards stale responses', async () => {
    const req1 = createDeferred<string>();
    const req2 = createDeferred<string>();
    const req1Retry = createDeferred<string>();
    const signals: AbortSignal[] = [];
    const onSuccess = vi.fn();

    let callCount = 0;
    const fn = vi.fn(async ({ signal }: { signal: AbortSignal }) => {
      signals.push(signal);
      callCount += 1;
      if (callCount === 1) return req1.promise;
      if (callCount === 2) return req2.promise;
      return req1Retry.promise;
    });

    const { result, rerender } = renderHook(
      ({ userId }: { userId: number }) =>
        useSafeQuery({
          key: ['user', userId],
          fn,
          onSuccess,
        }),
      { initialProps: { userId: 1 } },
    );

    expect(fn).toHaveBeenCalledTimes(1);
    expect(signals[0]?.aborted).toBe(false);
    expect(result.current.isPending).toBe(true);

    rerender({ userId: 2 });

    expect(fn).toHaveBeenCalledTimes(2);
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);

    // Request 2 finishes first.
    await act(async () => {
      req2.resolve('User 2');
      await req2.promise;
    });

    expect(result.current.status).toBe('success');
    expect(result.current.data).toBe('User 2');
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledWith('User 2');

    // Request 1 finishes later and must be discarded (neither state nor cache).
    await act(async () => {
      req1.resolve('Stale User 1');
      await req1.promise;
    });

    expect(result.current.status).toBe('success');
    expect(result.current.data).toBe('User 2');
    expect(onSuccess).toHaveBeenCalledTimes(1);

    // Switching back to ['user', 1] must fetch fresh data instead of serving stale cache.
    rerender({ userId: 1 });
    expect(fn).toHaveBeenCalledTimes(3);
    expect(result.current.isPending).toBe(true);

    await act(async () => {
      req1Retry.resolve('Fresh User 1');
      await req1Retry.promise;
    });

    expect(result.current.status).toBe('success');
    expect(result.current.data).toBe('Fresh User 1');
  });

  it('does not re-fetch on parent re-renders with new inline fn and new array literal key', async () => {
    const deferred = createDeferred<string>();
    const spy = vi.fn(async () => deferred.promise);

    function ParentComponent() {
      const [count, setCount] = useState(0);
      const query = useSafeQuery({
        key: ['profile', 1],
        fn: async () => spy(),
      });

      return (
        <div>
          <span data-testid="count">{count}</span>
          <span data-testid="status">{query.status}</span>
          <span data-testid="data">{query.data ?? ''}</span>
          <button type="button" onClick={() => setCount((c) => c + 1)}>
            Rerender
          </button>
        </div>
      );
    }

    render(<ParentComponent />);
    expect(spy).toHaveBeenCalledTimes(1);

    await act(async () => {
      deferred.resolve('loaded-profile');
      await deferred.promise;
    });

    expect(screen.getByTestId('status').textContent).toBe('success');
    expect(screen.getByTestId('data').textContent).toBe('loaded-profile');

    const button = screen.getByRole('button');
    for (let i = 0; i < 5; i += 1) {
      fireEvent.click(button);
    }

    expect(screen.getByTestId('count').textContent).toBe('5');
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('caches responses in memory and invalidates cache on manual refetch()', async () => {
    let version = 1;
    const fn = vi.fn(async () => `item-1-v${version}`);

    const { result, rerender } = renderHook(
      ({ id }: { id: number }) =>
        useSafeQuery({
          key: ['item', id],
          fn: async () => (id === 1 ? fn() : 'item-2'),
        }),
      { initialProps: { id: 1 } },
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.status).toBe('success');
    expect(result.current.data).toBe('item-1-v1');
    expect(fn).toHaveBeenCalledTimes(1);

    rerender({ id: 2 });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.data).toBe('item-2');

    // Switching back to ['item', 1] hits in-memory cache without calling fn.
    rerender({ id: 1 });
    expect(result.current.status).toBe('success');
    expect(result.current.data).toBe('item-1-v1');
    expect(fn).toHaveBeenCalledTimes(1);

    // Manual refetch invalidates cache and runs fn again.
    version = 2;
    await act(async () => {
      const refetched = await result.current.refetch();
      expect(refetched).toBe('item-1-v2');
    });

    expect(fn).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe('success');
    expect(result.current.data).toBe('item-1-v2');
  });

  it('deduplicates concurrent in-flight queries with the same key across sibling components', async () => {
    const deferred = createDeferred<string>();
    const fn = vi.fn(async () => deferred.promise);

    function Reader({ id }: { id: string }) {
      const query = useSafeQuery({
        key: ['shared', 42],
        fn,
      });

      return (
        <span data-testid={id}>
          {query.status}:{query.data ?? ''}
        </span>
      );
    }

    render(
      <div>
        <Reader id="first" />
        <Reader id="second" />
      </div>,
    );

    expect(fn).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('first').textContent).toBe('pending:');
    expect(screen.getByTestId('second').textContent).toBe('pending:');

    await act(async () => {
      deferred.resolve('shared-value');
      await deferred.promise;
    });

    expect(screen.getByTestId('first').textContent).toBe('success:shared-value');
    expect(screen.getByTestId('second').textContent).toBe(
      'success:shared-value',
    );
  });

  it('respects enabled transitions and aborts when disabled mid-flight', async () => {
    const firstDeferred = createDeferred<string>();
    const secondDeferred = createDeferred<string>();
    const signals: AbortSignal[] = [];
    let call = 0;

    const fn = vi.fn(async ({ signal }: { signal: AbortSignal }) => {
      signals.push(signal);
      call += 1;
      return call === 1 ? firstDeferred.promise : secondDeferred.promise;
    });

    const { result, rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) =>
        useSafeQuery({
          key: ['toggle'],
          fn,
          enabled,
        }),
      { initialProps: { enabled: false } },
    );

    expect(fn).not.toHaveBeenCalled();
    expect(result.current.status).toBe('idle');
    expect(result.current.isPending).toBe(false);

    rerender({ enabled: true });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('pending');
    expect(signals[0]?.aborted).toBe(false);

    // Disabling mid-flight aborts signal and resets pending back to idle.
    rerender({ enabled: false });
    expect(signals[0]?.aborted).toBe(true);
    expect(result.current.status).toBe('idle');
    expect(result.current.isPending).toBe(false);

    await act(async () => {
      firstDeferred.resolve('ignored');
      await firstDeferred.promise;
    });
    expect(result.current.status).toBe('idle');

    // Re-enabling fetches cleanly.
    rerender({ enabled: true });
    expect(fn).toHaveBeenCalledTimes(2);

    await act(async () => {
      secondDeferred.resolve('enabled-data');
      await secondDeferred.promise;
    });

    expect(result.current.status).toBe('success');
    expect(result.current.data).toBe('enabled-data');
  });

  it('handles errors without UnhandledPromiseRejection and allows retry via refetch', async () => {
    const boom = new Error('query failed');
    const onError = vi.fn();
    let shouldFail = true;

    const fn = vi.fn(async () => {
      if (shouldFail) {
        throw boom;
      }
      return 'recovered';
    });

    const { result } = renderHook(() =>
      useSafeQuery({
        key: ['error-case'],
        fn,
        onError,
      }),
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.status).toBe('error');
    expect(result.current.error).toBe(boom);
    expect(result.current.isPending).toBe(false);
    expect(onError).toHaveBeenCalledWith(boom);

    shouldFail = false;
    await act(async () => {
      const retryData = await result.current.refetch();
      expect(retryData).toBe('recovered');
    });

    expect(result.current.status).toBe('success');
    expect(result.current.data).toBe('recovered');
  });

  it('aborts in-flight request on unmount without state update warnings (resolve and reject)', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const resolveDeferred = createDeferred<string>();
    const signals: AbortSignal[] = [];
    const onSuccess = vi.fn();

    const firstMount = renderHook(() =>
      useSafeQuery({
        key: ['unmount-resolve'],
        fn: async ({ signal }) => {
          signals.push(signal);
          return resolveDeferred.promise;
        },
        onSuccess,
      }),
    );

    expect(signals[0]?.aborted).toBe(false);
    firstMount.unmount();
    expect(signals[0]?.aborted).toBe(true);

    await act(async () => {
      resolveDeferred.resolve('late');
      await resolveDeferred.promise;
    });

    expect(onSuccess).not.toHaveBeenCalled();

    const rejectDeferred = createDeferred<string>();
    const onError = vi.fn();

    const secondMount = renderHook(() =>
      useSafeQuery({
        key: ['unmount-reject'],
        fn: async ({ signal }) => {
          signals.push(signal);
          return rejectDeferred.promise;
        },
        onError,
      }),
    );

    expect(signals[1]?.aborted).toBe(false);
    secondMount.unmount();
    expect(signals[1]?.aborted).toBe(true);

    await act(async () => {
      rejectDeferred.reject(new Error('late error'));
      await rejectDeferred.promise.catch(() => undefined);
    });

    expect(onError).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
