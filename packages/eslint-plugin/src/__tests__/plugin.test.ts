import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import plugin, {
  NO_FETCH_IN_EFFECT_MESSAGE,
  NO_INLINE_OBJECT_KEY_MESSAGE,
} from '../index';

describe('react-guardrails ESLint flat config plugin', () => {
  it('flags both anti-patterns when using configs.recommended in ESLint v9 Linter', () => {
    const linter = new Linter({ configType: 'flat' });

    const code = `
      useEffect(() => {
        fetch('/api/items');
      }, []);

      useSafeQuery({
        key: ['items', { page: 1 }],
        fn: async () => [],
      });
    `;

    const messages = linter.verify(code, [plugin.configs.recommended]);

    expect(messages).toHaveLength(2);
    expect(messages[0]?.ruleId).toBe('react-guardrails/no-fetch-in-effect');
    expect(messages[0]?.message).toBe(NO_FETCH_IN_EFFECT_MESSAGE);
    expect(messages[1]?.ruleId).toBe('react-guardrails/no-inline-object-key');
    expect(messages[1]?.message).toBe(NO_INLINE_OBJECT_KEY_MESSAGE);
  });

  it('allows valid useSafeQuery and useSafeAction usage', () => {
    const linter = new Linter({ configType: 'flat' });

    const code = `
      const query = useSafeQuery({
        key: ['items', 1],
        fn: async ({ signal }) => fetch('/api/items', { signal }),
      });

      const action = useSafeAction({
        fn: async () => axios.post('/api/items'),
      });
    `;

    const messages = linter.verify(code, [plugin.configs.recommended]);
    expect(messages).toHaveLength(0);
  });
});
