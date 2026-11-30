import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import type { SafeActionOptions, SafeActionResult, SafeState } from './types';

const IDLE_STATE = {
  status: 'idle',
  data: undefined,
  error: undefined,
  isPending: false,
} as const;

const PENDING_STATE = {
  status: 'pending',
  data: undefined,
  error: undefined,
  isPending: true,
} as const;

const getMountSnapshot = (): boolean => true;

/**
 * Executes an async mutation safely with synchronous concurrency control,
 * automatic AbortController management, and unmount protection without `useEffect`.
 */
export function useSafeAction<
  TData = unknown,
  TInput = void,
  TError = Error,
>(
  options: SafeActionOptions<TData, TInput, TError>,
): SafeActionResult<TData, TInput, TError> {
  const [state, setState] = useState<SafeState<TData, TError>>(IDLE_STATE);
  const isRunningRef = useRef<boolean>(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef<boolean>(true);
  const optionsRef = useRef(options);

  // Keep latest options and callbacks synchronously without stale closures.
  optionsRef.current = options;

  const subscribeMount = useCallback(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useSyncExternalStore(subscribeMount, getMountSnapshot, getMountSnapshot);

  const abort = useCallback(() => {
    if (abortControllerRef.current !== null) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    isRunningRef.current = false;

    if (isMountedRef.current) {
      setState((prev) => (prev.status === 'pending' ? IDLE_STATE : prev));
    }
  }, []);

  const reset = useCallback(() => {
    if (abortControllerRef.current !== null) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    isRunningRef.current = false;

    if (isMountedRef.current) {
      setState(IDLE_STATE);
    }
  }, []);

  const execute = useCallback(
    async (
      ...args: [TInput] extends [void] ? [] : [input: TInput]
    ): Promise<TData | undefined> => {
      const strategy = optionsRef.current.concurrency ?? 'ignore';

      if (strategy === 'ignore') {
        if (isRunningRef.current) {
          return undefined;
        }
      } else if (abortControllerRef.current !== null) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;
      isRunningRef.current = true;

      if (isMountedRef.current) {
        setState(PENDING_STATE);
      }

      const input = args[0] as TInput;

      try {
        const data = await optionsRef.current.fn(input, {
          signal: controller.signal,
        });

        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
          isRunningRef.current = false;
        }

        if (controller.signal.aborted || !isMountedRef.current) {
          return undefined;
        }

        setState({
          status: 'success',
          data,
          error: undefined,
          isPending: false,
        });
        optionsRef.current.onSuccess?.(data, input);
        optionsRef.current.onSettled?.(data, undefined, input);
        return data;
      } catch (caughtError) {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
          isRunningRef.current = false;
        }

        if (controller.signal.aborted || !isMountedRef.current) {
          return undefined;
        }

        const error = caughtError as TError;
        setState({
          status: 'error',
          data: undefined,
          error,
          isPending: false,
        });
        optionsRef.current.onError?.(error, input);
        optionsRef.current.onSettled?.(undefined, error, input);
        return undefined;
      }
    },
    [],
  );

  return {
    ...state,
    execute,
    abort,
    reset,
  };
}
