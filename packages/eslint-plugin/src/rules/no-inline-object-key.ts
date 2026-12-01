import type { Rule } from 'eslint';
import type * as ESTree from 'estree';

export const NO_INLINE_OBJECT_KEY_MESSAGE =
  'ERRO [guardrail]: Não passe objetos inline na prop `key` de useSafeQuery (risco de re-execução infinita e chave não determinística). Use apenas valores primitivos ou arrays de primitivos (string, number, boolean, null, undefined), ex.: key: ["user", userId].';

function isUseSafeQueryCall(node: ESTree.CallExpression): boolean {
  if (node.callee.type === 'Identifier') {
    return node.callee.name === 'useSafeQuery';
  }

  if (
    node.callee.type === 'MemberExpression' &&
    !node.callee.computed &&
    node.callee.property.type === 'Identifier' &&
    node.callee.property.name === 'useSafeQuery'
  ) {
    return true;
  }

  return false;
}

function isKeyProperty(prop: ESTree.Property | ESTree.SpreadElement): prop is ESTree.Property {
  if (prop.type !== 'Property' || prop.computed) {
    return false;
  }

  if (prop.key.type === 'Identifier') {
    return prop.key.name === 'key';
  }

  if (prop.key.type === 'Literal') {
    return prop.key.value === 'key';
  }

  return false;
}

export const noInlineObjectKey: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow inline objects in the key option of useSafeQuery',
      recommended: true,
    },
    schema: [],
    messages: {
      noInlineObjectKey: NO_INLINE_OBJECT_KEY_MESSAGE,
    },
  },
  create(context) {
    const checkKeyExpression = (
      expr: ESTree.Expression | ESTree.Pattern | ESTree.PrivateIdentifier,
    ): void => {
      if (expr.type === 'ObjectExpression') {
        context.report({
          node: expr,
          messageId: 'noInlineObjectKey',
        });
        return;
      }

      if (expr.type === 'ArrayExpression') {
        for (const element of expr.elements) {
          if (element === null) {
            continue;
          }
          if (element.type === 'SpreadElement') {
            checkKeyExpression(element.argument);
          } else {
            checkKeyExpression(element);
          }
        }
      }
    };

    return {
      CallExpression(node) {
        if (!isUseSafeQueryCall(node)) {
          return;
        }

        const optionsArg = node.arguments[0];
        if (!optionsArg || optionsArg.type !== 'ObjectExpression') {
          return;
        }

        const keyProp = optionsArg.properties.find(isKeyProperty);
        if (!keyProp) {
          return;
        }

        checkKeyExpression(keyProp.value);
      },
    };
  },
};
