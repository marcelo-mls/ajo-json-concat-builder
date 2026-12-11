import { property, setProperty, type JsonNode, type JsonObject } from './engine/model';
import { componentType } from './engine/payload';
import { textNode } from './engine/reference';

export function addBody(model: JsonObject): JsonObject {
  const components = property(model, 'components');
  if (components && components.kind !== 'array') return model;
  const items = components?.items.slice() ?? [];
  const firstButton = items.findIndex(component => componentType(component) === 'button');
  const body: JsonObject = {
    kind: 'object',
    entries: [
      { key: 'type', value: textNode('body') },
      { key: 'parameters', value: { kind: 'array', items: [] } },
    ],
  };
  if (items.some(component => componentType(component) === 'body')) return model;
  items.splice(firstButton < 0 ? items.length : firstButton, 0, body);
  return setProperty(model, 'components', { kind: 'array', items });
}

export function setComponent(model: JsonObject, index: number, component: JsonObject): JsonObject {
  const components = property(model, 'components');
  if (components?.kind !== 'array' || !components.items[index]) return model;
  const items = components.items.slice();
  items[index] = component;
  return setProperty(model, 'components', { kind: 'array', items });
}

export function newTextParameter(): JsonObject {
  return {
    kind: 'object',
    entries: [
      { key: 'type', value: textNode('text') },
      { key: 'text', value: textNode('') },
    ],
  };
}

type ParameterAction =
  | { type: 'add'; parameter: JsonObject }
  | { type: 'replace'; index: number; parameter: JsonObject }
  | { type: 'remove' | 'duplicate'; index: number }
  | { type: 'move'; index: number; direction: -1 | 1 };

export function changeParameters(component: JsonObject, action: ParameterAction): JsonObject {
  const parameters = property(component, 'parameters');
  if (parameters && parameters.kind !== 'array') return component;
  const items = parameters?.items.slice() ?? [];

  if (action.type === 'add') {
    items.push(action.parameter);
  } else {
    const item = items[action.index];
    if (!item) return component;
    switch (action.type) {
      case 'replace': items[action.index] = action.parameter; break;
      case 'remove': items.splice(action.index, 1); break;
      case 'duplicate': items.splice(action.index + 1, 0, { ...item }); break;
      case 'move': {
        const target = action.index + action.direction;
        if (!items[target]) return component;
        [items[action.index], items[target]] = [items[target], items[action.index]];
        break;
      }
    }
  }
  return setProperty(component, 'parameters', { kind: 'array', items });
}
