import { describe, expect, expectTypeOf, it } from 'vitest';
import type {
  ActionButtonProps,
  ActionStatus,
  ConcurrencyStrategy,
  PrimitiveKey,
  SafeActionResult,
  SafeQueryResult,
  SafeState,
} from '../types';

function acceptPrimitiveKey(_key: PrimitiveKey): void {}

describe('Core type contracts', () => {
  it('narrows SafeState strictly by status', () => {
    const idleState: SafeState<string> = {
      status: 'idle',
      data: undefined,
      error: undefined,
      isPending: false,
    };
    const pendingState: SafeState<string> = {
      status: 'pending',
      data: undefined,
      error: undefined,
      isPending: true,
    };
    const successState: SafeState<string> = {
      status: 'success',
      data: 'ok',
      error: undefined,
      isPending: false,
    };
    const errorState: SafeState<string, TypeError> = {
      status: 'error',
      data: undefined,
      error: new TypeError('boom'),
      isPending: false,
    };

    expect(idleState.status).toBe('idle');
    expect(pendingState.isPending).toBe(true);

    if (successState.status === 'success') {
      expectTypeOf(successState.data).toEqualTypeOf<string>();
      expectTypeOf(successState.error).toEqualTypeOf<undefined>();
      expectTypeOf(successState.isPending).toEqualTypeOf<false>();
      expect(successState.data).toBe('ok');
    }

    if (errorState.status === 'error') {
      expectTypeOf(errorState.error).toEqualTypeOf<TypeError>();
      expectTypeOf(errorState.data).toEqualTypeOf<undefined>();
      expectTypeOf(errorState.isPending).toEqualTypeOf<false>();
      expect(errorState.error).toBeInstanceOf(TypeError);
    }

    expectTypeOf<ActionStatus>().toEqualTypeOf<
      'idle' | 'pending' | 'success' | 'error'
    >();
    expectTypeOf<ConcurrencyStrategy>().toEqualTypeOf<'ignore' | 'restart'>();
  });

  it('restricts PrimitiveKey to primitives and primitive arrays', () => {
    acceptPrimitiveKey('users');
    acceptPrimitiveKey(42);
    acceptPrimitiveKey(true);
    acceptPrimitiveKey(null);
    acceptPrimitiveKey(undefined);
    acceptPrimitiveKey(['user', 1, false, null, undefined] as const);

    // @ts-expect-error objects are forbidden as PrimitiveKey
    acceptPrimitiveKey({ id: 1 });

    // @ts-expect-error functions are forbidden as PrimitiveKey
    acceptPrimitiveKey(() => 'key');

    // @ts-expect-error arrays containing objects are forbidden as PrimitiveKey
    acceptPrimitiveKey(['user', { id: 1 }]);

    expect(true).toBe(true);
  });

  it('preserves discriminated union narrowing on SafeActionResult and SafeQueryResult', () => {
    const checkActionResult = (result: SafeActionResult<{ id: number }, { name: string }>) => {
      expectTypeOf(result.execute).toEqualTypeOf<
        (input: { name: string }) => Promise<{ id: number } | undefined>
      >();

      if (result.status === 'success') {
        expectTypeOf(result.data).toEqualTypeOf<{ id: number }>();
      }
      if (result.status === 'error') {
        expectTypeOf(result.error).toEqualTypeOf<Error>();
      }
    };

    const checkVoidActionResult = (result: SafeActionResult<number>) => {
      expectTypeOf(result.execute).toEqualTypeOf<() => Promise<number | undefined>>();
    };

    const checkQueryResult = (result: SafeQueryResult<string[], Error>) => {
      expectTypeOf(result.refetch).toEqualTypeOf<() => Promise<string[] | undefined>>();

      if (result.status === 'success') {
        expectTypeOf(result.data).toEqualTypeOf<string[]>();
      }
    };

    expect(checkActionResult).toBeTypeOf('function');
    expect(checkVoidActionResult).toBeTypeOf('function');
    expect(checkQueryResult).toBeTypeOf('function');
  });

  it('omits native onClick and onError from ActionButtonProps', () => {
    const validProps: ActionButtonProps<string> = {
      onAction: async () => 'done',
      concurrency: 'ignore',
      pendingText: 'Saving...',
      disabled: false,
    };

    const invalidProps: ActionButtonProps<string> = {
      onAction: async () => 'done',
      // @ts-expect-error native onClick must not be passed alongside onAction
      onClick: () => {},
    };

    expect(validProps.concurrency).toBe('ignore');
    expect(invalidProps.onAction).toBeTypeOf('function');
  });
});
