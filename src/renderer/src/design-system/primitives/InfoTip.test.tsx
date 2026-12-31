import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import { InfoTip } from './InfoTip';
import { TooltipProvider } from './Tooltip';

const show = (text: string) =>
  render(
    <TooltipProvider>
      <InfoTip>{text}</InfoTip>
    </TooltipProvider>,
  );

test('the mark carries its explanation for a screen reader before it is opened', () => {
  show('Runs that wait are queued.');
  expect(screen.getByRole('button')).toHaveAccessibleDescription('Runs that wait are queued.');
  expect(screen.queryByRole('tooltip')).toBeNull();
});

test('a tap opens the explanation, and Escape closes it', async () => {
  const user = userEvent.setup();
  show('Runs that wait are queued.');
  await user.click(screen.getByRole('button'));
  expect(await screen.findByRole('tooltip')).toHaveTextContent('Runs that wait are queued.');
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('tooltip')).toBeNull();
});

test('nothing is drawn without an explanation', () => {
  show('');
  expect(screen.queryByRole('button')).toBeNull();
});
