import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ActionButton } from '../ActionButton';
import type { SafeExecutionContext } from '../types';
import { useSafeAction } from '../useSafeAction';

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
  vi.restoreAllMocks();
});

describe('useSafeAction', () => {
  it('executes fn only once when called 10 times synchronously in ignore mode', async () => {
    const firstDeferred = createDeferred<string>();
    const secondDeferred = createDeferred<string>();
    let callCount = 0;

    const fn = vi.fn(async () => {
      callCount += 1;
      return callCount === 1 ? firstDeferred.promise : secondDeferred.promise;
    });

    const { result } = renderHook(() => useSafeAction({ fn }));

    expect(result.current.status).toBe('idle');
    expect(result.current.isPending).toBe(false);

    let promises: Array<Promise<string | undefined>> = [];
    act(() => {
      promises = Array.from({ length: 10 }, () => result.current.execute());
    });

    expect(fn).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('pending');
    expect(result.current.isPending).toBe(true);

    const ignoredResults = await Promise.all(promises.slice(1));
    expect(ignoredResults).toEqual(Array(9).fill(undefined));

    await act(async () => {
      firstDeferred.resolve('first-result');
      await promises[0];
    });

    expect(result.current.status).toBe('success');
    expect(result.current.data).toBe('first-result');
    expect(result.current.isPending).toBe(false);

    // Subsequent call after completion should execute normally.
    let nextPromise!: Promise<string | undefined>;
    act(() => {
      nextPromise = result.current.execute();
    });
    expect(fn).toHaveBeenCalledTimes(2);

    await act(async () => {
      secondDeferred.resolve('second-result');
      await nextPromise;
    });

    expect(result.current.status).toBe('success');
    expect(result.current.data).toBe('second-result');
  });

  it('aborts the previous execution and keeps only the latest result in restart mode', async () => {
    const firstDeferred = createDeferred<string>();
    const secondDeferred = createDeferred<string>();
    const signals: AbortSignal[] = [];

    const fn = vi.fn(
      async (input: string, context: SafeExecutionContext): Promise<string> => {
        signals.push(context.signal);
        return input === 'first'
          ? firstDeferred.promise
          : secondDeferred.promise;
      },
    );
    const onSuccess = vi.fn();
    const onError = vi.fn();

    const { result } = renderHook(() =>
      useSafeAction<string, string>({
        fn,
        concurrency: 'restart',
        onSuccess,
        onError,
      }),
    );

    let firstPromise!: Promise<string | undefined>;
    let secondPromise!: Promise<string | undefined>;

    act(() => {
      firstPromise = result.current.execute('first');
    });

    expect(signals[0]?.aborted).toBe(false);

    act(() => {
      secondPromise = result.current.execute('second');
    });

    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);

    await act(async () => {
      secondDeferred.resolve('result-2');
      await secondPromise;
    });

    expect(result.current.status).toBe('success');
    expect(result.current.data).toBe('result-2');
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledWith('result-2', 'second');

    // Late resolution of the aborted first call must be ignored.
    await act(async () => {
      firstDeferred.resolve('stale-1');
      await firstPromise;
    });

    expect(result.current.status).toBe('success');
    expect(result.current.data).toBe('result-2');
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it('ignores late rejection from an aborted execution in restart mode', async () => {
    const firstDeferred = createDeferred<string>();
    const secondDeferred = createDeferred<string>();
    const signals: AbortSignal[] = [];
    const onError = vi.fn();

    const { result } = renderHook(() =>
      useSafeAction<string, number>({
        fn: async (id, { signal }) => {
          signals.push(signal);
          return id === 1 ? firstDeferred.promise : secondDeferred.promise;
        },
        concurrency: 'restart',
        onError,
      }),
    );

    let firstPromise!: Promise<string | undefined>;
    let secondPromise!: Promise<string | undefined>;

    act(() => {
      firstPromise = result.current.execute(1);
      secondPromise = result.current.execute(2);
    });

    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);

    await act(async () => {
      secondDeferred.resolve('ok-2');
      await secondPromise;
    });

    await act(async () => {
      firstDeferred.reject(new DOMException('Aborted', 'AbortError'));
      await firstPromise;
    });

    expect(result.current.status).toBe('success');
    expect(result.current.data).toBe('ok-2');
    expect(onError).not.toHaveBeenCalled();
  });

  it('does not update state or emit warnings when unmounted mid-flight (resolve)', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const deferred = createDeferred<string>();
    const onSuccess = vi.fn();
    const onSettled = vi.fn();

    const { result, unmount } = renderHook(() =>
      useSafeAction({
        fn: async () => deferred.promise,
        onSuccess,
        onSettled,
      }),
    );

    let pendingPromise!: Promise<string | undefined>;
    act(() => {
      pendingPromise = result.current.execute();
    });

    unmount();

    await act(async () => {
      deferred.resolve('after-unmount');
      const resolved = await pendingPromise;
      expect(resolved).toBeUndefined();
    });

    expect(onSuccess).not.toHaveBeenCalled();
    expect(onSettled).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('does not update state or emit warnings when unmounted mid-flight (reject)', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const deferred = createDeferred<string>();
    const onError = vi.fn();
    const onSettled = vi.fn();

    const { result, unmount } = renderHook(() =>
      useSafeAction({
        fn: async () => deferred.promise,
        onError,
        onSettled,
      }),
    );

    let pendingPromise!: Promise<string | undefined>;
    act(() => {
      pendingPromise = result.current.execute();
    });

    unmount();

    await act(async () => {
      deferred.reject(new Error('network fail'));
      const resolved = await pendingPromise;
      expect(resolved).toBeUndefined();
    });

    expect(onError).not.toHaveBeenCalled();
    expect(onSettled).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('captures errors internally without throwing UnhandledPromiseRejection', async () => {
    const boom = new Error('request failed');
    const onError = vi.fn();
    const onSettled = vi.fn();

    const { result } = renderHook(() =>
      useSafeAction<string, { id: number }, Error>({
        fn: async () => {
          throw boom;
        },
        onError,
        onSettled,
      }),
    );

    let returned: string | undefined = 'initial';
    await act(async () => {
      returned = await result.current.execute({ id: 7 });
    });

    expect(returned).toBeUndefined();
    expect(result.current.status).toBe('error');
    expect(result.current.error).toBe(boom);
    expect(result.current.isPending).toBe(false);
    expect(onError).toHaveBeenCalledWith(boom, { id: 7 });
    expect(onSettled).toHaveBeenCalledWith(undefined, boom, { id: 7 });
  });

  it('reads latest fn closure via useRef while keeping execute reference stable', async () => {
    const { result, rerender } = renderHook(
      ({ label }: { label: string }) =>
        useSafeAction({
          fn: async () => `value:${label}`,
        }),
      { initialProps: { label: 'v1' } },
    );

    const initialExecute = result.current.execute;
    rerender({ label: 'v2' });

    expect(result.current.execute).toBe(initialExecute);

    await act(async () => {
      const value = await result.current.execute();
      expect(value).toBe('value:v2');
    });

    expect(result.current.status).toBe('success');
    expect(result.current.data).toBe('value:v2');
  });

  it('supports manual abort() while pending and reset() after completion', async () => {
    const deferred = createDeferred<string>();
    let capturedSignal: AbortSignal | undefined;

    const { result } = renderHook(() =>
      useSafeAction({
        fn: async (_input, { signal }) => {
          capturedSignal = signal;
          return deferred.promise;
        },
      }),
    );

    let pendingPromise!: Promise<string | undefined>;
    act(() => {
      pendingPromise = result.current.execute();
    });

    expect(result.current.status).toBe('pending');
    expect(capturedSignal?.aborted).toBe(false);

    act(() => {
      result.current.abort();
    });

    expect(capturedSignal?.aborted).toBe(true);
    expect(result.current.status).toBe('idle');
    expect(result.current.isPending).toBe(false);

    await act(async () => {
      deferred.resolve('ignored-after-abort');
      await pendingPromise;
    });

    expect(result.current.status).toBe('idle');

    // Run a successful execution then reset().
    const secondDeferred = createDeferred<string>();
    let secondPromise!: Promise<string | undefined>;

    const { result: resettable, rerender } = renderHook(
      ({ fn }: { fn: () => Promise<string> }) => useSafeAction({ fn }),
      { initialProps: { fn: () => secondDeferred.promise } },
    );

    act(() => {
      secondPromise = resettable.current.execute();
    });

    await act(async () => {
      secondDeferred.resolve('done');
      await secondPromise;
    });

    expect(resettable.current.status).toBe('success');
    rerender({ fn: () => Promise.resolve('done') });

    act(() => {
      resettable.current.reset();
    });

    expect(resettable.current.status).toBe('idle');
    expect(resettable.current.data).toBeUndefined();
    expect(resettable.current.error).toBeUndefined();
  });
});

describe('ActionButton', () => {
  it('disables itself, renders pendingText, and blocks double clicks while pending', async () => {
    const deferred = createDeferred<string>();
    const onAction = vi.fn(async () => deferred.promise);
    const onSuccess = vi.fn();

    render(
      <ActionButton
        onAction={onAction}
        pendingText="Saving..."
        onSuccess={onSuccess}
      >
        Save
      </ActionButton>,
    );

    const button = screen.getByRole('button') as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe('Save');
    expect(button.getAttribute('aria-busy')).toBeNull();

    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
      fireEvent.click(button);
    });

    expect(onAction).toHaveBeenCalledTimes(1);
    expect(button.disabled).toBe(true);
    expect(button.textContent).toBe('Saving...');
    expect(button.getAttribute('aria-busy')).toBe('true');

    await act(async () => {
      deferred.resolve('saved');
      await deferred.promise;
    });

    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe('Save');
    expect(button.getAttribute('aria-busy')).toBeNull();
    expect(onSuccess).toHaveBeenCalledWith('saved');
  });

  it('respects external disabled prop even when idle', () => {
    const onAction = vi.fn(async () => 'ok');

    render(
      <ActionButton onAction={onAction} disabled>
        Submit
      </ActionButton>,
    );

    const button = screen.getByRole('button') as HTMLButtonElement;
    expect(button.disabled).toBe(true);

    fireEvent.click(button);
    expect(onAction).not.toHaveBeenCalled();
  });
});
