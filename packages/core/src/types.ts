import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ActionStatus = 'idle' | 'pending' | 'success' | 'error';

export type SafeState<TData, TError = Error> =
  | {
      readonly status: 'idle';
      readonly data: undefined;
      readonly error: undefined;
      readonly isPending: false;
    }
  | {
      readonly status: 'pending';
      readonly data: undefined;
      readonly error: undefined;
      readonly isPending: true;
    }
  | {
      readonly status: 'success';
      readonly data: TData;
      readonly error: undefined;
      readonly isPending: false;
    }
  | {
      readonly status: 'error';
      readonly data: undefined;
      readonly error: TError;
      readonly isPending: false;
    };

export type ConcurrencyStrategy = 'ignore' | 'restart';

export type PrimitiveKeyValue = string | number | boolean | null | undefined;

export type PrimitiveKey = PrimitiveKeyValue | readonly PrimitiveKeyValue[];

export interface SafeExecutionContext {
  readonly signal: AbortSignal;
}

export interface SafeActionOptions<TData = unknown, TInput = void, TError = Error> {
  readonly fn: (input: TInput, context: SafeExecutionContext) => Promise<TData>;
  readonly concurrency?: ConcurrencyStrategy;
  readonly onSuccess?: (data: TData, input: TInput) => void;
  readonly onError?: (error: TError, input: TInput) => void;
  readonly onSettled?: (
    data: TData | undefined,
    error: TError | undefined,
    input: TInput,
  ) => void;
}

export interface SafeActionMethods<TData, TInput = void> {
  readonly execute: (
    ...args: [TInput] extends [void] ? [] : [input: TInput]
  ) => Promise<TData | undefined>;
  readonly abort: () => void;
  readonly reset: () => void;
}

export type SafeActionResult<
  TData = unknown,
  TInput = void,
  TError = Error,
> = SafeState<TData, TError> & SafeActionMethods<TData, TInput>;

export interface SafeQueryOptions<TData = unknown, TError = Error> {
  readonly key: PrimitiveKey;
  readonly fn: (context: SafeExecutionContext) => Promise<TData>;
  readonly enabled?: boolean;
  readonly onSuccess?: (data: TData) => void;
  readonly onError?: (error: TError) => void;
}

export interface SafeQueryMethods<TData> {
  readonly refetch: () => Promise<TData | undefined>;
}

export type SafeQueryResult<TData = unknown, TError = Error> = SafeState<
  TData,
  TError
> &
  SafeQueryMethods<TData>;

export interface ActionButtonProps<TData = unknown, TError = Error>
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'onError'> {
  readonly onAction: (context: SafeExecutionContext) => Promise<TData>;
  readonly concurrency?: ConcurrencyStrategy;
  readonly pendingText?: ReactNode;
  readonly onSuccess?: (data: TData) => void;
  readonly onError?: (error: TError) => void;
  readonly onSettled?: (data: TData | undefined, error: TError | undefined) => void;
}
