import { RuleTester } from 'eslint';
import { describe, it } from 'vitest';
import {
  NO_INLINE_OBJECT_KEY_MESSAGE,
  noInlineObjectKey,
} from '../rules/no-inline-object-key';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const ruleTester = new RuleTester({
  languageOptions: {
    ecmaVersion: 2022,
    sourceType: 'module',
    parserOptions: {
      ecmaFeatures: { jsx: true },
    },
  },
});

ruleTester.run('no-inline-object-key', noInlineObjectKey, {
  valid: [
    {
      code: "useSafeQuery({ key: 'users', fn });",
    },
    {
      code: 'useSafeQuery({ key: 123, fn });',
    },
    {
      code: "useSafeQuery({ key: ['user', userId, true, null, undefined], fn });",
    },
    {
      code: 'useSafeQuery({ key: myKey, fn });',
    },
    {
      code: 'otherHook({ key: { id: 1 }, fn });',
    },
  ],
  invalid: [
    {
      code: 'useSafeQuery({ key: { id: 1 }, fn });',
      errors: [{ message: NO_INLINE_OBJECT_KEY_MESSAGE }],
    },
    {
      code: "useSafeQuery({ key: ['users', { page: 1 }], fn });",
      errors: [{ message: NO_INLINE_OBJECT_KEY_MESSAGE }],
    },
    {
      code: "useSafeQuery({ key: ['users', [{ filter: 'active' }]], fn });",
      errors: [{ message: NO_INLINE_OBJECT_KEY_MESSAGE }],
    },
    {
      code: "Guardrails.useSafeQuery({ key: { tab: 'all' }, fn });",
      errors: [{ message: NO_INLINE_OBJECT_KEY_MESSAGE }],
    },
  ],
});
