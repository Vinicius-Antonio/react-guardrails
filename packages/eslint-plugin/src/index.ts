import type { ESLint, Linter } from 'eslint';
import {
  NO_FETCH_IN_EFFECT_MESSAGE,
  noFetchInEffect,
} from './rules/no-fetch-in-effect';
import {
  NO_INLINE_OBJECT_KEY_MESSAGE,
  noInlineObjectKey,
} from './rules/no-inline-object-key';

export const rules = {
  'no-fetch-in-effect': noFetchInEffect,
  'no-inline-object-key': noInlineObjectKey,
};

const pluginBase: ESLint.Plugin = {
  meta: {
    name: '@react-guardrails/eslint-plugin',
    version: '0.1.0',
  },
  rules,
};

const recommendedConfig: Linter.Config = {
  name: 'react-guardrails/recommended',
  plugins: {
    'react-guardrails': pluginBase,
  },
  rules: {
    'react-guardrails/no-fetch-in-effect': 'error',
    'react-guardrails/no-inline-object-key': 'error',
  },
};

export interface ReactGuardrailsPlugin extends ESLint.Plugin {
  readonly configs: {
    readonly recommended: Linter.Config;
  };
}

export const plugin: ReactGuardrailsPlugin = {
  ...pluginBase,
  configs: {
    recommended: recommendedConfig,
  },
};

export {
  NO_FETCH_IN_EFFECT_MESSAGE,
  NO_INLINE_OBJECT_KEY_MESSAGE,
  noFetchInEffect,
  noInlineObjectKey,
};

export default plugin;
