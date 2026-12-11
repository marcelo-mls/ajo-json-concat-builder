import { expect, it } from 'vitest';
import { tokenizeConcat } from '../src/engine/concat';
import { simulateConcat } from '../src/engine/simulation';

it('concatena pelo conteúdo literal e aplica o mesmo valor a referências repetidas', () => {
  const source = 'concat(["[ \\"",@event{E.x},"\\" , \\"",@event{E.x},"\\"]"])';
  const tokens = tokenizeConcat(source);
  if (!tokens.ok) throw new Error('Fixture inválida');
  expect(simulateConcat(tokens.value, { '@event{E.x}': 'Olá' })).toEqual({ text: '[ "Olá" , "Olá"]' });
  expect(simulateConcat(tokens.value, { '@event{E.x}': '"Olá"' })).toMatchObject({
    text: '[ ""Olá"" , ""Olá""]', diagnostic: { category: 'syntax' },
  });
  expect(simulateConcat(tokens.value, { '@event{E.x}': '@event{' })).toEqual({ text: '[ "@event{" , "@event{"]' });
});
