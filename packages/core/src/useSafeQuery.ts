import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  PrimitiveKey,
  SafeQueryOptions,
  SafeQueryResult,
  SafeState,
} from './types';

interface InFlightEntry {
  promise: Promise<unknown>;
  controller: AbortController;
  subscribers: number;
}

const queryCache = new Map<string, unknown>();
const inFlightQueries = new Map<string, InFlightEntry>();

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

/**
 * Serializes a PrimitiveKey deterministically without collisions between
 * null, undefined, NaN, numbers, booleans, and strings.
 */
export function serializeKey(key: PrimitiveKey): string {
  const items = Array.isArray(key) ? key : [key];
  return JSON.stringify(
    items.map((item) => {
      if (item === undefined) return ['u'];
      if (item === null) return ['n'];
      if (typeof item === 'string') return ['s', item];
      if (typeof item === 'boolean') return ['b', item];
      if (Number.isNaN(item) || !Number.isFinite(item)) {
        return ['d', String(item)];
      }
      return ['d', item];
    }),
  );
}

/**
 * Clears either a specific cached query entry or the entire query cache.
 */
export function clearQueryCache(key?: PrimitiveKey): void {
  if (key !== undefined) {
    queryCache.delete(serializeKey(key));
    return;
  }

  queryCache.clear();
  for (const entry of inFlightQueries.values()) {
    entry.controller.abort();
  }
  inFlightQueries.clear();
}

/**
 * Reactive data-fetching hook keyed strictly by serializable primitives.
 * Prevents render loops from unstable function references, deduplicates
 * concurrent requests with the same key, and aborts stale requests on key changes.
 */
export function useSafeQuery<TData = unknown, TError = Error>(
  options: SafeQueryOptions<TData, TError>,
): SafeQueryResult<TData, TError> {
  const serializedKey = serializeKey(options.key);
  const enabled = options.enabled ?? true;

  const optionsRef = useRef(options);
  optionsRef.current = options;

  const serializedKeyRef = useRef(serializedKey);
  serializedKeyRef.current = serializedKey;

  const isMountedRef = useRef(true);
  const requestIdRef = useRef(0);
  const manualAbortControllerRef = useRef<AbortController | null>(null);

  const [state, setState] = useState<SafeState<TData, TError>>(() => {
    if (enabled && queryCache.has(serializedKey)) {
      return {
        status: 'success',
        data: queryCache.get(serializedKey) as TData,
        error: undefined,
        isPending: false,
      };
    }
    return IDLE_STATE;
  });

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      manualAbortControllerRef.current?.abort();
      manualAbortControllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    requestIdRef.current += 1;
    const currentRequestId = requestIdRef.current;

    if (manualAbortControllerRef.current !== null) {
      manualAbortControllerRef.current.abort();
      manualAbortControllerRef.current = null;
    }

    if (!enabled) {
      setState((prev) => (prev.status === 'pending' ? IDLE_STATE : prev));
      return () => {
        requestIdRef.current += 1;
      };
    }

    if (queryCache.has(serializedKey)) {
      const cachedData = queryCache.get(serializedKey) as TData;
      setState({
        status: 'success',
        data: cachedData,
        error: undefined,
        isPending: false,
      });
      return () => {
        requestIdRef.current += 1;
      };
    }

    setState(PENDING_STATE);

    let entry = inFlightQueries.get(serializedKey);
    if (entry !== undefined) {
      entry.subscribers += 1;
    } else {
      const controller = new AbortController();
      const run = async (): Promise<unknown> =>
        optionsRef.current.fn({ signal: controller.signal });
      const promise = run();

      entry = {
        promise,
        controller,
        subscribers: 1,
      };
      inFlightQueries.set(serializedKey, entry);
    }

    const activeEntry = entry;
    let unsubscribed = false;

    void activeEntry.promise.then(
      (data) => {
        if (inFlightQueries.get(serializedKey) === activeEntry) {
          inFlightQueries.delete(serializedKey);
        }

        if (!activeEntry.controller.signal.aborted) {
          queryCache.set(serializedKey, data);
        }

        if (
          unsubscribed ||
          !isMountedRef.current ||
          requestIdRef.current !== currentRequestId ||
          activeEntry.controller.signal.aborted
        ) {
          return;
        }

        const typedData = data as TData;
        setState({
          status: 'success',
          data: typedData,
          error: undefined,
          isPending: false,
        });
        optionsRef.current.onSuccess?.(typedData);
      },
      (caughtError) => {
        if (inFlightQueries.get(serializedKey) === activeEntry) {
          inFlightQueries.delete(serializedKey);
        }

        if (
          unsubscribed ||
          !isMountedRef.current ||
          requestIdRef.current !== currentRequestId ||
          activeEntry.controller.signal.aborted
        ) {
          return;
        }

        const error = caughtError as TError;
        setState({
          status: 'error',
          data: undefined,
          error,
          isPending: false,
        });
        optionsRef.current.onError?.(error);
      },
    );

    return () => {
      unsubscribed = true;
      requestIdRef.current += 1;
      activeEntry.subscribers -= 1;

      if (activeEntry.subscribers <= 0) {
        activeEntry.controller.abort();
        if (inFlightQueries.get(serializedKey) === activeEntry) {
          inFlightQueries.delete(serializedKey);
        }
      }
    };
  }, [serializedKey, enabled]);

  const refetch = useCallback(async (): Promise<TData | undefined> => {
    const currentKey = serializedKeyRef.current;
    queryCache.delete(currentKey);

    manualAbortControllerRef.current?.abort();
    const controller = new AbortController();
    manualAbortControllerRef.current = controller;

    requestIdRef.current += 1;
    const currentRequestId = requestIdRef.current;

    if (isMountedRef.current) {
      setState(PENDING_STATE);
    }

    try {
      const data = await optionsRef.current.fn({ signal: controller.signal });

      if (manualAbortControllerRef.current === controller) {
        manualAbortControllerRef.current = null;
      }

      if (
        controller.signal.aborted ||
        !isMountedRef.current ||
        requestIdRef.current !== currentRequestId
      ) {
        return undefined;
      }

      queryCache.set(currentKey, data);
      setState({
        status: 'success',
        data,
        error: undefined,
        isPending: false,
      });
      optionsRef.current.onSuccess?.(data);
      return data;
    } catch (caughtError) {
      if (manualAbortControllerRef.current === controller) {
        manualAbortControllerRef.current = null;
      }

      if (
        controller.signal.aborted ||
        !isMountedRef.current ||
        requestIdRef.current !== currentRequestId
      ) {
        return undefined;
      }

      const error = caughtError as TError;
      setState({
        status: 'error',
        data: undefined,
        error,
        isPending: false,
      });
      optionsRef.current.onError?.(error);
      return undefined;
    }
  }, []);

  return {
    ...state,
    refetch,
  };
}
