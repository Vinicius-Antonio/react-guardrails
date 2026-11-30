# react-guardrails

Agent-first React library designed to prevent common LLM-generated React anti-patterns such as race conditions, double-submits, and infinite `useEffect` fetch loops.

## Workspace Structure

- `packages/core` (`@react-guardrails/core`): Strict TypeScript contracts and safe React async primitives (`useSafeAction`, `useSafeQuery`, `<ActionButton>`).
- `packages/eslint-plugin` *(planned)*: ESLint v9+ flat config rules that catch React anti-patterns and guide AI coding agents.
- `packages/cli` *(planned)*: Setup CLI and compact `AGENTS.md` template generator.
- `examples/demo-app` *(planned)*: Vite + React + TypeScript demo application.

## Development

```bash
pnpm install
pnpm build
pnpm typecheck
pnpm lint
pnpm test
```

## License

MIT
