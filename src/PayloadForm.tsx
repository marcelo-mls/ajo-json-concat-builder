import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { property, setProperty, textValue, type Diagnostic, type JsonNode, type JsonObject } from './engine/model';
import { componentType, mainFields } from './engine/payload';
import { classifyReference, textNode } from './engine/reference';
import { addBody, changeParameters, newTextParameter, setComponent } from './formModel';
import { Icon } from './Icons';

type Props = {
  model: JsonNode;
  onChange: (model: JsonNode) => void;
  onShowJson: () => void;
  disabled: boolean;
  error: Diagnostic | null;
};

function canEditText(node?: JsonNode): boolean {
  return !node || textValue(node) !== undefined;
}

function ValueInput({ node, name, onChange, focusId }: {
  node?: JsonNode; name: string; onChange: (value: string) => void; focusId?: string;
}) {
  const value = textValue(node) ?? '';
  const type = classifyReference(value);
  return (
    <span className={'value-input' + (type === 'dynamic' ? ' dynamic' : '')}>
      <input aria-label={name} aria-invalid={type === 'incomplete' || undefined}
        value={value} data-field={focusId}
        onChange={event => onChange(event.currentTarget.value)}
        spellCheck={false} autoComplete="off" />
      {type === 'dynamic' && <span className="reference-mark" title="Referência dinâmica"><Icon name="link" size={14} /></span>}
    </span>
  );
}

export function PayloadForm({ model, onChange, onShowJson, disabled, error }: Props) {
  const ids = useRef(new WeakMap<JsonNode, string>());
  const nextId = useRef(0);
  const panel = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState<string | null>(null);

  function id(node: JsonNode): string {
    const saved = ids.current.get(node);
    if (saved) return saved;
    const generated = String(++nextId.current);
    ids.current.set(node, generated);
    return generated;
  }

  function preserveId(before: JsonObject, after: JsonObject): JsonObject {
    ids.current.set(after, id(before));
    return after;
  }

  useLayoutEffect(() => {
    if (!focus) return;
    panel.current?.querySelector<HTMLInputElement>('[data-field="' + focus + '"]')?.focus();
    setFocus(null);
  }, [focus, model]);

  const editJson = <button className="text-button" type="button" onClick={onShowJson}>Abrir JSON <Icon name="arrow" size={14} /></button>;

  if (model.kind !== 'object') return (
    <div className="form-scroll">
      <div className="form-empty">
        <Icon name="info" size={20} />
        <p>Use o editor JSON para editar este tipo de conteúdo.</p>
        {editJson}
      </div>
    </div>
  );

  const root = model;
  const components = property(root, 'components');
  const items = components?.kind === 'array' ? components.items : [];
  const missing = mainFields.filter(field => !property(root, field));

  const updateComponent = (index: number, before: JsonObject, after: JsonObject) => {
    onChange(setComponent(root, index, preserveId(before, after)));
  };

  function field(container: JsonObject, key: string, label: string, update: (node: JsonObject) => void): ReactNode {
    const node = property(container, key);
    return (
      <label className="property-row" key={key}>
        <span>{label}</span>
        {canEditText(node)
          ? <ValueInput node={node} name={label} focusId={key}
              onChange={value => update(setProperty(container, key, textNode(value)))} />
          : <span className="json-only">Editar no JSON</span>}
      </label>
    );
  }

  function renderBody(body: JsonObject, index: number) {
    const parameters = property(body, 'parameters');
    const entries = parameters?.kind === 'array' ? parameters.items : [];
    const update = (action: Parameters<typeof changeParameters>[1]) => updateComponent(index, body, changeParameters(body, action));
    const canAdd = !parameters || parameters.kind === 'array';

    return (
      <section className="form-section" key={id(body)} aria-label="Body">
        <h2>Body</h2>
        {!canAdd && <p className="form-note">Edite a estrutura de parameters no JSON.</p>}
        {entries.map((parameter, position) => {
          const number = position + 1;
          const label = '{{' + number + '}}';
          if (parameter.kind !== 'object' || componentType(parameter) !== 'text' || !canEditText(property(parameter, 'text'))) {
            return <div className="parameter-row" key={id(parameter)}><span className="position">{label}</span><span className="json-only">Editar no JSON</span></div>;
          }
          const replace = (value: string) => update({
            type: 'replace', index: position, parameter: preserveId(parameter, setProperty(parameter, 'text', textNode(value))),
          });

          return (
            <div className="parameter-row" key={id(parameter)}>
              <span className="position">{label}</span>
              <ValueInput node={property(parameter, 'text')} name={'Parâmetro ' + label} onChange={replace} focusId={id(parameter)} />
              <div className="parameter-actions">
                <button type="button" className="icon-button tiny" title={'Subir ' + label} aria-label={'Subir ' + label} disabled={!position}
                  onClick={() => update({ type: 'move', index: position, direction: -1 })}><Icon name="up" size={15} /></button>
                <button type="button" className="icon-button tiny" title={'Descer ' + label} aria-label={'Descer ' + label} disabled={position === entries.length - 1}
                  onClick={() => update({ type: 'move', index: position, direction: 1 })}><Icon name="down" size={15} /></button>
                <button type="button" className="icon-button tiny" title={'Duplicar ' + label} aria-label={'Duplicar ' + label}
                  onClick={() => update({ type: 'duplicate', index: position })}><Icon name="duplicate" size={15} /></button>
                <button type="button" className="icon-button tiny remove" title={'Excluir ' + label} aria-label={'Excluir ' + label}
                  onClick={() => update({ type: 'remove', index: position })}><Icon name="close" size={15} /></button>
              </div>
            </div>
          );
        })}
        {canAdd && <button type="button" className="text-button add-field" onClick={() => {
          const parameter = newTextParameter();
          setFocus(id(parameter));
          update({ type: 'add', parameter });
        }}><Icon name="plus" size={15} /> Adicionar parâmetro</button>}
      </section>
    );
  }

  function renderButton(button: JsonObject, index: number) {
    const buttonIndex = property(button, 'buttonIndex');
    const parameters = property(button, 'parameters');
    const subtype = textValue(property(button, 'buttonSubtype'));
    const update = (node: JsonObject) => updateComponent(index, button, node);
    return (
      <section className="form-section" key={id(button)} aria-label="Button">
        <h2>Button</h2>
        <label className="property-row">
          <span>Index</span>
          {(!buttonIndex || buttonIndex.kind === 'number')
            ? <span className="value-input"><input aria-label="Index" inputMode="decimal" value={buttonIndex?.raw ?? ''}
                onChange={event => update(setProperty(button, 'buttonIndex', { kind: 'number', raw: event.currentTarget.value }))} /></span>
            : <span className="json-only">Editar no JSON</span>}
        </label>
        {field(button, 'buttonSubtype', 'Subtype', update)}
        {subtype === 'quick_reply' && parameters?.kind === 'array'
          ? parameters.items.map((parameter, position) => {
              if (parameter.kind !== 'object' || componentType(parameter) !== 'payload') {
                return <p key={id(parameter)} className="form-note">Parâmetro {position + 1} disponível no JSON.</p>;
              }
              return <div key={id(parameter)}>{field(parameter, 'payload', 'Payload', replacement => {
                update(changeParameters(button, { type: 'replace', index: position, parameter: preserveId(parameter, replacement) }));
              })}</div>;
            })
          : <p className="form-note">Parâmetros disponíveis no JSON.</p>}
      </section>
    );
  }

  return (
    <div className="form-scroll" ref={panel}>
      {error && <div className="form-error" role="alert"><Icon name="warning" /> {error.message}</div>}
      <fieldset disabled={disabled} className="payload-fields" aria-label="Campos do payload">
        <section className="form-section">
          <h2>Propriedades</h2>
          {mainFields.filter(name => property(root, name)).map(name => field(root, name, name, onChange))}
          {missing.length > 0 && <select className="add-selector" aria-label="Adicionar propriedade" value="" onChange={event => {
            const key = event.currentTarget.value;
            if (!key) return;
            setFocus(key);
            onChange(setProperty(root, key, textNode('')));
          }}>
            <option value="">+ Adicionar propriedade</option>
            {missing.map(name => <option key={name} value={name}>{name}</option>)}
          </select>}
        </section>
        {items.map((component, index) => {
          const type = componentType(component);
          if (component.kind === 'object' && type === 'body') return renderBody(component, index);
          if (component.kind === 'object' && type === 'button') return renderButton(component, index);
          return <p key={id(component)} className="form-note">Componente {type ?? String(index + 1)} disponível no JSON.</p>;
        })}
        {components && components.kind !== 'array' && <p className="form-note">Edite a estrutura de components no JSON.</p>}
        {(!components || components.kind === 'array') && !items.some(component => componentType(component) === 'body') &&
          <button type="button" className="text-button add-field" onClick={() => onChange(addBody(root))}>
            <Icon name="plus" size={15} /> Adicionar body
          </button>}
      </fieldset>
      <div className="form-footer">
        {root.entries.some(({ key }) => key !== 'components' && !mainFields.some(field => field === key)) &&
          <span className="form-note">Campos adicionais disponíveis no JSON.</span>}
        {editJson}
      </div>
    </div>
  );
}
