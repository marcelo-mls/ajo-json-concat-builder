import { useRef } from 'react';
import { Icon } from './Icons';

const links = [
  ['String Functions do AJO: concat()', 'https://experienceleague.adobe.com/en/docs/journey-optimizer/using/orchestrate-journeys/building-advanced-conditions-journeys/main-functions-journey/string-functions#concat'],
  ['Trabalhar com o Editor de Expressões Avançadas', 'https://experienceleague.adobe.com/pt-br/docs/journey-optimizer/using/orchestrate-journeys/building-advanced-conditions-journeys/expressionadvanced'],
  ['Sintaxe do Editor de Expressões Avançadas', 'https://experienceleague.adobe.com/pt-br/docs/journey-optimizer/using/orchestrate-journeys/building-advanced-conditions-journeys/syntax/generalities'],
  ['Como referenciar campos dinâmicos', 'https://experienceleague.adobe.com/pt-br/docs/journey-optimizer/using/orchestrate-journeys/building-advanced-conditions-journeys/syntax/field-references'],
  ['Usar Custom Actions', 'https://experienceleague.adobe.com/pt-br/docs/journey-optimizer/using/orchestrate-journeys/about-journey-building/using-custom-actions'],
  ['Referenciar respostas de Custom Actions', 'https://experienceleague.adobe.com/en/docs/journey-optimizer/using/configure-journeys/action-journeys/action-response#expression-syntax'],
  ['Noções básicas sobre templates da Meta', 'https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/overview'],
];

export function Documentation() {
  const dialog = useRef<HTMLDialogElement>(null);

  return <>
    <button className="button" type="button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
      <Icon name="book" /> Documentação
    </button>
    <dialog className="documentation-dialog" aria-labelledby="documentation-title" ref={dialog}>
      <div className="dialog-header">
        <h2 id="documentation-title">Documentação</h2>
        <button className="icon-button" type="button" aria-label="Fechar documentação" onClick={() => dialog.current?.close()}>
          <Icon name="close" />
        </button>
      </div>
      <ul className="documentation-links">
        {links.map(([label, href]) => <li key={href}>
          <a href={href} target="_blank" rel="noopener noreferrer">{label} <Icon name="external" size={14} /></a>
        </li>)}
      </ul>
    </dialog>
  </>;
}
