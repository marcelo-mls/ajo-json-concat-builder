# AJO | API Payload Builder

Editor para converter e revisar payloads JSON e expressões `concat([...])` do Adobe Journey Optimizer. A edição pode começar pelo JSON, pelo CONCAT ou pelo formulário. O outro editor acompanha as alterações válidas.

**[Abrir a aplicação](https://marcelo-mls.github.io/ajo-json-concat-builder/)**

## Uso

1. Cole um payload no editor JSON ou uma expressão no editor CONCAT. **Preencher com exemplo** carrega um payload fictício.
2. Use **Formulário** para editar os campos principais, os parâmetros posicionais do body e o payload de botões quick reply. Os demais campos ficam disponíveis no JSON.
3. Revise o resultado e use **Copiar** no editor desejado. **Prettify** formata o JSON, e o CONCAT pode ser exibido em formato compacto ou multilinha.

O JSON representa uma referência dinâmica como o valor inteiro de uma string. O conversor aceita campos de evento (`@event{…}`), de fonte de dados (`#{…}`) e da resposta de uma ação personalizada (`@action{…}`). A expressão é preservada no CONCAT, incluindo campos entre aspas, acessos a coleções e mapas, valores padrão e parâmetros aninhados. Consulte os guias oficiais pelo botão **Documentação**.

```json
{
  "text": "@event{unitary_event._tenant.object.field}"
}
```

```text
concat(["{\"text\":\"",@event{unitary_event._tenant.object.field},"\"}"])
```

Os editores preservam rascunhos inválidos e exibem a última versão válida no outro painel. Se houver dois rascunhos concorrentes, escolha qual deve atualizar o workspace.

## Validação e armazenamento

- A análise verifica a sintaxe e a conversibilidade entre as representações. Referências dinâmicas são aceitas como valores string completos. A validação de estrutura orienta a edição do payload e independe dos atributos cadastrados no AJO.
- **Simular valores** concatena os fragmentos com entradas de teste. Aspas, barras invertidas e quebras de linha nesses valores podem invalidar o JSON resultante.
- Os editores são processados no navegador e salvos automaticamente no `localStorage` do endereço em uso. Ao reabrir a página, a aplicação restaura o workspace daquele navegador. **Limpar** salva um workspace vazio.

## Desenvolvimento

Use Node.js 22 (a versão do workflow) e npm.

```sh
npm ci
npm run dev
```

O terminal exibe o endereço local. A aplicação usa React, TypeScript, CodeMirror e Vite. O conversor e as regras de validação ficam em `src/engine/`, e a sincronização dos editores fica em `src/workspace.ts`.

```sh
npm test
npm run test:e2e
npm run build
npm run preview
```

Os testes de navegador usam Playwright com o Google Chrome instalado. A compilação estática fica em `dist/`.

## Publicação

O workflow [GitHub Pages](.github/workflows/pages.yml) instala as dependências, executa os testes unitários e publica `dist/` após envios para a branch `main`. Também pode ser executado manualmente na aba **Actions**.

Projeto de [Marcelo Marques](https://github.com/marcelo-mls).
