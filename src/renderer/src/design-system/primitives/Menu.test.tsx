import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Menu, MenuCheckboxItem, MenuItem } from './Menu';

describe('Menu', () => {
  it('opens from its trigger and selects an item', async () => {
    const user = userEvent.setup();
    const onRename = vi.fn();
    const onChecked = vi.fn();
    render(
      <Menu trigger={<button type="button">More</button>}>
        <MenuItem onSelect={onRename}>Rename</MenuItem>
        <MenuCheckboxItem checked={false} onCheckedChange={onChecked}>
          Show done
        </MenuCheckboxItem>
      </Menu>,
    );
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'More' }));
    expect(await screen.findByRole('menu')).toBeInTheDocument();

    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Show done' }));
    expect(onChecked).toHaveBeenCalledWith(true);
    // Checkbox items keep the menu open.
    expect(screen.getByRole('menu')).toBeInTheDocument();

    await user.click(screen.getByRole('menuitem', { name: 'Rename' }));
    expect(onRename).toHaveBeenCalledTimes(1);
  });
});
