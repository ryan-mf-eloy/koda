import { blockingViolations } from './axe';
import { expect, test } from './fixtures';

for (const [lang, words] of [
  [
    'en',
    {
      tab: 'Models',
      change: 'Change',
      context: 'Context window, in tokens',
      save: 'Save',
      back: 'Use the published facts',
      typed: '150,000',
    },
  ],
  [
    'pt-BR',
    {
      tab: 'Modelos',
      change: 'Mudar',
      context: 'Janela de contexto, em tokens',
      save: 'Salvar',
      back: 'Usar os dados publicados',
      typed: '150.000',
    },
  ],
] as const) {
  test(`L04 §9: correct a fact of a model by keyboard and take it back in ${lang}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`/?lang=${lang}#/providers`);
    await page.getByRole('tab', { name: words.tab }).press('Enter');
    await page
      .getByRole('button', { name: /GPT-6 Astra/ })
      .first()
      .press('Enter');
    const drawer = page.getByRole('dialog');
    await drawer.getByRole('button', { name: words.change, exact: true }).press('Enter');
    await drawer.getByLabel(words.context).fill(words.typed);
    expect(await blockingViolations(page)).toEqual([]);
    await drawer.getByRole('button', { name: words.save, exact: true }).press('Enter');
    const back = drawer.getByRole('button', { name: words.back });
    await expect(back).toBeVisible();
    await expect(drawer.getByText('150k').first()).toBeVisible();
    await back.press('Enter');
    await expect(back).toBeHidden();
  });
}
