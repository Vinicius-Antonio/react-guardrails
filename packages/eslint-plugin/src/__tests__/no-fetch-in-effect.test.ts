import { RuleTester } from 'eslint';
import { describe, it } from 'vitest';
import {
  NO_FETCH_IN_EFFECT_MESSAGE,
  noFetchInEffect,
} from '../rules/no-fetch-in-effect';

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

ruleTester.run('no-fetch-in-effect', noFetchInEffect, {
  valid: [
    {
      code: 'useEffect(() => { document.title = title; }, [title]);',
    },
    {
      code: `
        useEffect(() => {
          const onResize = () => setWidth(window.innerWidth);
          window.addEventListener('resize', onResize);
          return () => window.removeEventListener('resize', onResize);
        }, []);
      `,
    },
    {
      code: "useSafeQuery({ key: ['user', id], fn: () => fetch('/api/user') });",
    },
    {
      code: "useSafeAction({ fn: async () => axios.post('/api/save') });",
    },
    {
      code: `
        async function load() {
          return fetch('/api/data');
        }
        useEffect(() => {
          function load() {
            return 'sync-shadow';
          }
          load();
        }, []);
      `,
    },
  ],
  invalid: [
    {
      code: "useEffect(() => { fetch('/api/users'); }, []);",
      errors: [{ message: NO_FETCH_IN_EFFECT_MESSAGE }],
    },
    {
      code: "React.useEffect(() => { window.fetch('/api/users'); }, []);",
      errors: [{ message: NO_FETCH_IN_EFFECT_MESSAGE }],
    },
    {
      code: "useEffect(() => { axios.get('/api/users'); }, []);",
      errors: [{ message: NO_FETCH_IN_EFFECT_MESSAGE }],
    },
    {
      code: "useEffect(() => { axios('/api/users'); }, []);",
      errors: [{ message: NO_FETCH_IN_EFFECT_MESSAGE }],
    },
    {
      code: 'useEffect(async () => { await load(); }, []);',
      errors: [{ message: NO_FETCH_IN_EFFECT_MESSAGE }],
    },
    {
      code: `
        useEffect(() => {
          async function load() {
            await fetch('/api');
          }
          load();
        }, []);
      `,
      errors: [{ message: NO_FETCH_IN_EFFECT_MESSAGE }],
    },
    {
      code: `
        useEffect(() => {
          (async () => {
            await doWork();
          })();
        }, []);
      `,
      errors: [{ message: NO_FETCH_IN_EFFECT_MESSAGE }],
    },
    {
      code: `
        async function loadUser() {
          return 1;
        }
        useEffect(() => {
          loadUser();
        }, []);
      `,
      errors: [{ message: NO_FETCH_IN_EFFECT_MESSAGE }],
    },
    {
      code: `
        const loadProfile = async () => {};
        useEffect(() => {
          void loadProfile();
        }, []);
      `,
      errors: [{ message: NO_FETCH_IN_EFFECT_MESSAGE }],
    },
    {
      code: `
        useEffect(() => {
          loadLater();
        }, []);
        async function loadLater() {}
      `,
      errors: [{ message: NO_FETCH_IN_EFFECT_MESSAGE }],
    },
  ],
});
