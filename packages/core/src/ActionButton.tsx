import type { ReactElement } from 'react';
import type { ActionButtonProps } from './types';
import { useSafeAction } from './useSafeAction';

/**
 * Button component backed by `useSafeAction` that prevents double-submits
 * by automatically disabling itself while pending and optionally swapping text.
 */
export function ActionButton<TData = unknown, TError = Error>(
  props: ActionButtonProps<TData, TError>,
): ReactElement {
  const {
    onAction,
    concurrency,
    pendingText,
    onSuccess,
    onError,
    onSettled,
    disabled,
    children,
    type = 'button',
    ...buttonProps
  } = props;

  const action = useSafeAction<TData, void, TError>({
    fn: (_input, context) => onAction(context),
    concurrency,
    onSuccess: onSuccess ? (data) => onSuccess(data) : undefined,
    onError: onError ? (error) => onError(error) : undefined,
    onSettled: onSettled ? (data, error) => onSettled(data, error) : undefined,
  });

  return (
    <button
      {...buttonProps}
      type={type}
      disabled={action.isPending || disabled}
      aria-busy={action.isPending || undefined}
      onClick={() => {
        void action.execute();
      }}
    >
      {action.isPending && pendingText !== undefined ? pendingText : children}
    </button>
  );
}
