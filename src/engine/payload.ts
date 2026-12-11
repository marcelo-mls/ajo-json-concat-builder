import { property, textValue, type Diagnostic, type JsonNode } from './model';
import { classifyReference, incompleteReference } from './reference';

export const mainFields = ['templateName', 'namespaceId', 'attachedBot', 'botNumber', 'userNumber'] as const;

export function componentType(node: JsonNode): string | undefined {
  const type = property(node, 'type');
  return type?.kind === 'string' ? type.value : undefined;
}

export function validatePayload(model: JsonNode): Diagnostic[] {
  if (model.kind !== 'object') return [];
  const components = property(model, 'components');
  if (!components && !mainFields.some(key => property(model, key))) return [];

  const warnings: Diagnostic[] = [];
  const warn = (path: string, message: string) => warnings.push({ category: 'structure', path, message });

  function checkText(node: JsonNode | undefined, path: string): void {
    const value = textValue(node);
    if (!node) warn(path, 'Campo esperado ausente.');
    else if (value === undefined) warn(path, 'Esperado um valor string.');
    else if (!value.trim()) warn(path, 'Valor vazio.');
  }

  mainFields.forEach(key => checkText(property(model, key), key));
  if (!components) warn('components', 'Campo esperado ausente.');
  else if (components.kind !== 'array') warn('components', 'Esperado um array.');

  if (components?.kind !== 'array') return warnings;
  components.items.forEach((component, index) => {
    const path = 'components[' + index + ']';
    const type = componentType(component);
    if (component.kind !== 'object') {
      warn(path, 'Esperado um objeto.');
      return;
    }
    if (!type) warn(path + '.type', 'Informe o tipo do componente no JSON.');
    const parameters = property(component, 'parameters');
    if (parameters && parameters.kind !== 'array') warn(path + '.parameters', 'Esperado um array.');
    if (!parameters && (type === 'body' || type === 'button')) warn(path + '.parameters', 'Campo esperado ausente.');

    if (type === 'button') {
      const buttonIndex = property(component, 'buttonIndex');
      if (!buttonIndex) warn(path + '.buttonIndex', 'Campo esperado ausente.');
      else if (buttonIndex.kind !== 'number' || !isButtonIndex(buttonIndex.raw)) {
        warn(path + '.buttonIndex', 'Esperado um inteiro não negativo.');
      }
      checkText(property(component, 'buttonSubtype'), path + '.buttonSubtype');
    }

    if (parameters?.kind !== 'array') return;
    parameters.items.forEach((parameter, position) => {
      const parameterPath = path + '.parameters[' + position + ']';
      if (parameter.kind !== 'object') warn(parameterPath, 'Esperado um objeto.');
      else if (!componentType(parameter)) warn(parameterPath + '.type', 'Informe o tipo do parâmetro no JSON.');
      else if (type === 'body' && componentType(parameter) === 'text') {
        checkText(property(parameter, 'text'), parameterPath + '.text');
      } else if (type === 'button' && componentType(parameter) === 'payload') {
        checkText(property(parameter, 'payload'), parameterPath + '.payload');
      }
    });
  });

  return warnings;
}

function isButtonIndex(raw: string): boolean {
  const parts = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(raw);
  if (!parts) return false;
  const [, sign, integer, fraction = '', exponent = '0'] = parts;
  const digits = integer + fraction;
  if (!/[1-9]/.test(digits)) return true;
  if (sign === '-') return false;
  const trailingZeros = digits.length - digits.replace(/0+$/, '').length;
  return Number(exponent) >= fraction.length - trailingZeros;
}

export function validateFormDraft(model: JsonNode, path = '$'): Diagnostic | undefined {
  if (model.kind === 'string' && classifyReference(model.value) === 'incomplete') {
    return { category: 'syntax', message: incompleteReference, path };
  }
  if (model.kind === 'number' && !/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$(?![\s\S])/.test(model.raw)) {
    return { category: 'syntax', message: 'Informe um número JSON no campo Index.', path };
  }
  if (model.kind === 'object') {
    for (const { key, value } of model.entries) {
      const invalid = validateFormDraft(value, path + '[' + JSON.stringify(key) + ']');
      if (invalid) return invalid;
    }
  }
  if (model.kind === 'array') {
    for (const [index, value] of model.items.entries()) {
      const invalid = validateFormDraft(value, path + '[' + index + ']');
      if (invalid) return invalid;
    }
  }
}

export function bodyParameterCount(model: JsonNode): number {
  const components = property(model, 'components');
  if (components?.kind !== 'array') return 0;
  return components.items.reduce((count, component) => {
    const parameters = property(component, 'parameters');
    return componentType(component) === 'body' && parameters?.kind === 'array'
      ? count + parameters.items.length
      : count;
  }, 0);
}
