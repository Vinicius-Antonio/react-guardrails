import type { Rule } from 'eslint';
import type * as ESTree from 'estree';

export const NO_FETCH_IN_EFFECT_MESSAGE =
  'ERRO [guardrail]: Não execute requisições dentro de useEffect (risco de loop infinito e race condition). Use useSafeQuery({ key, fn }) para leituras ou useSafeAction({ fn }) para ações.';

type EffectCallback =
  | ESTree.ArrowFunctionExpression
  | ESTree.FunctionExpression;

const FETCH_GLOBALS = new Set(['window', 'globalThis', 'self']);

function isAstNode(value: unknown): value is ESTree.Node {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    typeof (value as { type: unknown }).type === 'string'
  );
}

function isFunctionNode(
  node: ESTree.Node,
): node is
  | ESTree.FunctionDeclaration
  | ESTree.FunctionExpression
  | ESTree.ArrowFunctionExpression {
  return (
    node.type === 'FunctionDeclaration' ||
    node.type === 'FunctionExpression' ||
    node.type === 'ArrowFunctionExpression'
  );
}

function isUseEffectCall(node: ESTree.CallExpression): boolean {
  if (node.callee.type === 'Identifier') {
    return node.callee.name === 'useEffect';
  }

  if (
    node.callee.type === 'MemberExpression' &&
    !node.callee.computed &&
    node.callee.object.type === 'Identifier' &&
    node.callee.object.name === 'React' &&
    node.callee.property.type === 'Identifier' &&
    node.callee.property.name === 'useEffect'
  ) {
    return true;
  }

  return false;
}

function isFetchCall(node: ESTree.CallExpression): boolean {
  if (node.callee.type === 'Identifier') {
    return node.callee.name === 'fetch';
  }

  if (
    node.callee.type === 'MemberExpression' &&
    !node.callee.computed &&
    node.callee.object.type === 'Identifier' &&
    FETCH_GLOBALS.has(node.callee.object.name) &&
    node.callee.property.type === 'Identifier' &&
    node.callee.property.name === 'fetch'
  ) {
    return true;
  }

  return false;
}

function getRootIdentifierName(expr: ESTree.Expression | ESTree.Super): string | null {
  let current: ESTree.Expression | ESTree.Super = expr;
  while (current.type === 'MemberExpression') {
    current = current.object;
  }
  return current.type === 'Identifier' ? current.name : null;
}

function isAxiosCall(node: ESTree.CallExpression): boolean {
  if (node.callee.type === 'Identifier') {
    return node.callee.name === 'axios';
  }

  if (node.callee.type === 'MemberExpression') {
    return getRootIdentifierName(node.callee.object) === 'axios';
  }

  return false;
}

function walkChildren(
  node: ESTree.Node,
  visit: (child: ESTree.Node) => void,
): void {
  const record = node as unknown as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key === 'parent') {
      continue;
    }

    const value = record[key];
    if (Array.isArray(value)) {
      for (const item of value) {
        if (isAstNode(item)) {
          visit(item);
        }
      }
    } else if (isAstNode(value)) {
      visit(value);
    }
  }
}

function collectLocalDeclarations(
  root: ESTree.Node,
  localAsyncNames: Set<string>,
  localNonAsyncNames: Set<string>,
): void {
  const scan = (node: ESTree.Node): void => {
    if (node.type === 'FunctionDeclaration') {
      if (node.id?.name) {
        if (node.async) {
          localAsyncNames.add(node.id.name);
        } else {
          localNonAsyncNames.add(node.id.name);
        }
      }
      return;
    }

    if (
      node.type === 'FunctionExpression' ||
      node.type === 'ArrowFunctionExpression'
    ) {
      return;
    }

    if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier') {
      const init = node.init;
      if (
        init &&
        (init.type === 'ArrowFunctionExpression' ||
          init.type === 'FunctionExpression') &&
        init.async
      ) {
        localAsyncNames.add(node.id.name);
      } else {
        localNonAsyncNames.add(node.id.name);
      }
    }

    walkChildren(node, scan);
  };

  scan(root);
}

export const noFetchInEffect: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow data fetching and async execution inside useEffect callbacks',
      recommended: true,
    },
    schema: [],
    messages: {
      noFetchInEffect: NO_FETCH_IN_EFFECT_MESSAGE,
    },
  },
  create(context) {
    const outerAsyncNames = new Set<string>();
    const effectCallbacks: EffectCallback[] = [];
    let effectDepth = 0;

    return {
      FunctionDeclaration(node) {
        if (effectDepth === 0 && node.async && node.id?.name) {
          outerAsyncNames.add(node.id.name);
        }
      },
      VariableDeclarator(node) {
        if (
          effectDepth === 0 &&
          node.id.type === 'Identifier' &&
          node.init &&
          (node.init.type === 'ArrowFunctionExpression' ||
            node.init.type === 'FunctionExpression') &&
          node.init.async
        ) {
          outerAsyncNames.add(node.id.name);
        }
      },
      CallExpression(node) {
        if (!isUseEffectCall(node)) {
          return;
        }

        effectDepth += 1;
        const firstArg = node.arguments[0];
        if (
          firstArg &&
          (firstArg.type === 'ArrowFunctionExpression' ||
            firstArg.type === 'FunctionExpression')
        ) {
          effectCallbacks.push(firstArg);
        }
      },
      'CallExpression:exit'(node) {
        if (isUseEffectCall(node)) {
          effectDepth = Math.max(0, effectDepth - 1);
        }
      },
      'Program:exit'() {
        for (const callback of effectCallbacks) {
          if (callback.async) {
            context.report({
              node: callback,
              messageId: 'noFetchInEffect',
            });
            continue;
          }

          const localAsyncNames = new Set<string>();
          const localNonAsyncNames = new Set<string>();
          collectLocalDeclarations(
            callback.body,
            localAsyncNames,
            localNonAsyncNames,
          );

          const inspect = (node: ESTree.Node): void => {
            if (isFunctionNode(node)) {
              if (node.async) {
                context.report({
                  node,
                  messageId: 'noFetchInEffect',
                });
                return;
              }

              walkChildren(node.body, inspect);
              return;
            }

            if (node.type === 'CallExpression') {
              if (isFetchCall(node) || isAxiosCall(node)) {
                context.report({
                  node,
                  messageId: 'noFetchInEffect',
                });
              } else if (
                node.callee.type === 'Identifier' &&
                outerAsyncNames.has(node.callee.name) &&
                !localAsyncNames.has(node.callee.name) &&
                !localNonAsyncNames.has(node.callee.name)
              ) {
                context.report({
                  node,
                  messageId: 'noFetchInEffect',
                });
              }
            }

            walkChildren(node, inspect);
          };

          inspect(callback.body);
        }
      },
    };
  },
};
