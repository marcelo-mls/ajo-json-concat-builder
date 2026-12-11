import { expect, test, type Locator, type Page } from '@playwright/test';
import { generateConcat } from '../src/engine/concat';
import { parseJson } from '../src/engine/json';
import { exampleJson } from '../src/example';

const fixture = parseJson(exampleJson);
if (!fixture.ok) throw new Error('Fixture inválida');
const exampleConcat = generateConcat(fixture.value);

async function paste(page: Page, editor: Locator, text: string) {
  await page.evaluate(value => navigator.clipboard.writeText(value), text);
  await editor.focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+v');
}

async function editorText(editor: Locator) {
  return (await editor.locator('.cm-line').allTextContents()).join('\n');
}

test('cola CONCAT, edita o formulário, formata, copia e retorna ao JSON', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const origin = page.context();
  const external: string[] = [];
  origin.on('request', request => {
    if (!request.url().startsWith('http://127.0.0.1:5176/')) external.push(request.url());
  });

  await page.goto('/');
  await expect(page).toHaveTitle('AJO | API Payload Builder');
  await expect(page.getByRole('heading', { name: 'AJO | API Payload Builder', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Limpar workspace' }).click();
  await expect(page.getByText('Workspace vazio')).toBeVisible();
  const json = page.getByRole('textbox', { name: 'Editor JSON' });
  const concat = page.getByRole('textbox', { name: 'Editor CONCAT' });
  await paste(page, concat, exampleConcat);
  await expect(page.getByText('Sincronizado', { exact: true })).toBeVisible();
  expect(await editorText(json)).toBe(exampleJson);
  expect(await editorText(concat)).toBe(exampleConcat);

  await page.getByRole('button', { name: 'Formulário', exact: true }).click();
  await page.getByRole('button', { name: 'Adicionar parâmetro' }).click();
  const newParameter = page.getByRole('textbox', { name: 'Parâmetro {{3}}' });
  const reference = '#{ExperiencePlatform.Perfil.nome, defaultValue: "Contato"}';
  await expect(newParameter).toBeFocused();
  await newParameter.fill(reference);
  await expect(concat).toContainText(',' + reference + ',');
  await page.getByRole('button', { name: 'Subir {{3}}' }).click();
  await expect(page.getByRole('textbox', { name: 'Parâmetro {{2}}' })).toHaveValue(reference);
  await page.getByRole('button', { name: 'Duplicar {{2}}' }).click();
  await expect(page.getByRole('textbox', { name: 'Parâmetro {{3}}' })).toHaveValue(reference);
  await page.getByRole('button', { name: 'Excluir {{3}}' }).click();
  await expect(page.getByRole('textbox', { name: 'Payload', exact: true })).toHaveValue('Resposta de exemplo');

  await page.getByRole('button', { name: 'JSON', exact: true }).click();
  const changed = JSON.parse(await editorText(json));
  expect(changed.components[0].parameters[1].text).toBe(reference);
  expect(changed.components[1].buttonIndex).toBe(0);
  await paste(page, json, JSON.stringify({ ...changed, extra: 'Preservado' }));
  await expect(concat).toContainText('Preservado');
  const lastValidConcat = await editorText(concat);
  await paste(page, json, '{"temporario":');
  await expect(page.getByText(/JSON inválido/)).toBeVisible();
  expect(await editorText(concat)).toBe(lastValidConcat);
  await expect(page.getByText('Exibindo última versão válida.')).toBeVisible();
  await page.getByRole('button', { name: 'Copiar CONCAT' }).click();
  await expect(page.getByText('Corrija o rascunho para copiar a versão sincronizada.')).toBeVisible();

  await paste(page, json, JSON.stringify({ ...changed, extra: 'Corrigido' }));
  await page.getByRole('button', { name: 'Prettify' }).click();
  const formatted = JSON.stringify({ ...changed, extra: 'Corrigido' }, null, 2);
  await expect.poll(() => editorText(json)).toBe(formatted);
  await page.getByRole('button', { name: 'Copiar JSON' }).click();
  await expect(page.getByRole('button', { name: 'JSON copiado' })).toBeVisible();
  expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n')).toBe(formatted);

  await page.getByRole('button', { name: 'Multilinha' }).click();
  await expect(concat.locator('.cm-line')).toHaveCount(11);
  await page.getByRole('button', { name: 'Compacto' }).click();
  await expect(concat.locator('.cm-line')).toHaveCount(1);
  await page.getByRole('button', { name: 'Copiar CONCAT' }).click();
  const output = await page.evaluate(() => navigator.clipboard.readText());
  expect(output).toBe(await editorText(concat));
  await page.getByRole('button', { name: 'Limpar workspace' }).click();
  await paste(page, concat, output);
  await expect.poll(() => editorText(json)).toBe(formatted);
  expect(external).toEqual([]);
});

test('abre a documentação oficial sem sair do workspace', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const controls = page.locator('.header-actions > button');
  await expect(controls.nth(1)).toHaveAccessibleName('Limpar workspace');
  const button = controls.nth(2);
  await expect(button).toHaveAccessibleName('Documentação');
  await expect(controls.nth(3)).toHaveAccessibleName(/Usar tema/);

  await button.press('Enter');
  const modal = page.getByRole('dialog', { name: 'Documentação' });
  await expect(modal).toBeVisible();
  await expect(modal.getByRole('link')).toHaveCount(7);
  await expect(modal.getByRole('link', { name: 'String Functions do AJO: concat()', exact: true })).toHaveAttribute('href', /string-functions#concat$/);
  await expect(modal.getByRole('link', { name: 'Como referenciar campos dinâmicos', exact: true })).toHaveAttribute('href', /experienceleague\.adobe\.com\/.*\/field-references$/);
  await expect(modal.getByRole('link', { name: /templates da Meta/ })).toHaveAttribute('target', '_blank');
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  await expect(button).toBeFocused();
});

test('preserva cursor, histórico e rascunhos concorrentes', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  const json = page.getByRole('textbox', { name: 'Editor JSON' });
  const concat = page.getByRole('textbox', { name: 'Editor CONCAT' });

  await paste(page, json, '{"n":7}');
  await expect(concat).toContainText('\\"n\\":7');
  await json.press('ControlOrMeta+Home');
  await json.press('ArrowRight');
  await page.keyboard.insertText(' ');
  await expect(page.getByText('Sincronizado', { exact: true })).toBeVisible();
  await page.keyboard.insertText(' ');
  expect(await editorText(json)).toBe('{  "n":7}');
  await page.keyboard.press('ControlOrMeta+z');
  expect(await editorText(json)).not.toBe('{  "n":7}');
  await page.keyboard.press('ControlOrMeta+y');
  expect(await editorText(json)).toBe('{  "n":7}');

  await paste(page, json, '{');
  await expect(page.getByText(/JSON inválido/)).toBeVisible();
  await page.getByRole('button', { name: 'Formulário', exact: true }).click();
  await expect(page.getByText('Resolva o rascunho atual para abrir o formulário.')).toBeVisible();
  expect(await editorText(json)).toBe('{');
  await paste(page, concat, 'concat(["[false]"])');
  await expect(page.getByText('Rascunhos em conflito')).toBeVisible();
  expect(await editorText(json)).toBe('{');
  expect(await editorText(concat)).toBe('concat(["[false]"])');
  await page.getByRole('button', { name: 'Usar CONCAT' }).click();
  await expect.poll(() => editorText(json)).toBe('[\n  false\n]');
});

test('simula valores sem escaping e adapta o layout, o tema e o divisor', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const header = page.getByRole('banner');
  const headerBox = (await header.locator('.topbar-inner').boundingBox())!;
  for (const selector of ['.brand', '.global-status', '.header-actions']) {
    const item = (await header.locator(selector).boundingBox())!;
    expect(Math.abs(item.y + item.height / 2 - headerBox.y - headerBox.height / 2)).toBeLessThanOrEqual(1);
  }
  await expect(page.getByRole('contentinfo')).toHaveCount(0);
  const separator = page.getByRole('separator', { name: 'Redimensionar painéis' });
  await expect(separator).toBeVisible();
  await expect(separator).toHaveAttribute('aria-valuenow', '50');
  const box = (await separator.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 130, box.y + box.height / 2);
  await page.mouse.up();
  await expect(separator).not.toHaveAttribute('aria-valuenow', '50');
  const movedBox = (await separator.boundingBox())!;
  await page.mouse.move(movedBox.x + movedBox.width / 2, movedBox.y + movedBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.up();
  await expect(separator).toHaveAttribute('aria-valuenow', '50');

  await page.getByRole('button', { name: 'Simular valores' }).click();
  const simulator = page.getByRole('dialog');
  await expect(simulator).toBeVisible();
  await simulator.getByRole('textbox').first().fill('Residencial "Bela Vista"');
  await simulator.getByRole('button', { name: 'Concatenar' }).click();
  await expect(simulator.getByRole('status')).toContainText('JSON inválido');
  await simulator.getByRole('textbox').first().fill('553199999999');
  await simulator.getByRole('button', { name: 'Concatenar' }).click();
  await expect(simulator.getByRole('status')).toContainText('JSON válido');
  await simulator.getByRole('button', { name: 'Fechar simulador' }).click();

  await page.getByRole('button', { name: 'Usar tema escuro' }).click();
  await expect(page.locator('.app')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Usar tema claro' }).click();
  await page.screenshot({ path: 'test-results/workspace-desktop.png' });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(separator).toBeHidden();
  const left = (await page.getByRole('region', { name: 'JSON e formulário' }).boundingBox())!;
  const right = (await page.getByRole('region', { name: 'Expressão CONCAT' }).boundingBox())!;
  expect(right.y).toBeGreaterThanOrEqual(left.y + left.height);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
  await page.getByRole('button', { name: 'Formulário', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'templateName' })).toHaveValue('example_template');
  await page.screenshot({ path: 'test-results/workspace-mobile.png', fullPage: true });
});

test('abre com o exemplo e restaura automaticamente as edições do navegador', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  const json = page.getByRole('textbox', { name: 'Editor JSON' });
  const concat = page.getByRole('textbox', { name: 'Editor CONCAT' });
  const synchronized = page.getByText('Sincronizado', { exact: true });
  const edited = 'concat ( ["{\\"nota\\":\\"rascunho de teste\\"}"] )';
  await expect(json).toContainText('unitary_event._tenant.object.field');

  await paste(page, concat, edited);
  await expect(json).toContainText('rascunho de teste');
  await expect(synchronized).toBeVisible();
  const validJson = await editorText(json);
  await page.reload();
  await expect(synchronized).toBeVisible();
  await expect.poll(() => editorText(json)).toBe(validJson);
  expect(await editorText(concat)).toBe(edited);

  await paste(page, json, '{"nota":');
  await page.reload();
  await expect(page.getByText(/JSON inválido/)).toBeVisible();
  expect(await editorText(json)).toBe('{"nota":');
  expect(await editorText(concat)).toBe(edited);

  await page.getByRole('button', { name: 'Limpar workspace' }).click();
  await page.reload();
  await expect(page.getByText('Workspace vazio')).toBeVisible();
  await page.getByRole('button', { name: 'Preencher com exemplo', exact: true }).click();
  await page.reload();
  await expect(json).toContainText('unitary_event._tenant.object.field');
});
