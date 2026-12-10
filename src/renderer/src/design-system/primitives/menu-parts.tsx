import { Check, ChevronRight } from 'lucide-react';
import { ContextMenu as RContextMenu, DropdownMenu as RDropdownMenu } from 'radix-ui';
import { createContext, use, type ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { floatingMotion, floatingSurface, menuContent } from './floating';
import { Kbd } from './Kbd';

/**
 * Item components shared by `Menu` (dropdown) and `ContextMenu`. Both Radix menus expose the same
 * parts but scope them to their own context, so items pick the right set from `MenuKindContext`.
 */
export type MenuKind = 'dropdown' | 'context';

export const MenuKindContext = createContext<MenuKind>('dropdown');

function useParts(): typeof RDropdownMenu {
  return use(MenuKindContext) === 'context'
    ? (RContextMenu as unknown as typeof RDropdownMenu)
    : RDropdownMenu;
}

const itemBase = cn(
  'relative flex min-h-control-sm cursor-default items-center gap-2 rounded-sm px-2 text-sm text-fg outline-none select-none',
  'data-[disabled]:pointer-events-none data-[disabled]:text-fg-faint data-[highlighted]:bg-hover',
  "[&_svg]:shrink-0 [&_svg:not([class*='size-']):not(.km)]:size-4",
);

// At least an icon wide; an avatar (`sm`, 24px) keeps its own size and the row grows to fit.
const iconSlot = 'flex min-h-4 min-w-4 shrink-0 items-center justify-center text-fg-muted';

export interface MenuItemProps {
  children: ReactNode;
  icon?: ReactNode;
  /** Shortcut hint shown at the end. */
  kbd?: string[];
  /** `danger` for destructive actions. */
  tone?: 'default' | 'danger';
  disabled?: boolean;
  onSelect?: (event: Event) => void;
  className?: string;
}

/** A regular menu action. */
export function MenuItem({
  children,
  icon,
  kbd,
  tone = 'default',
  disabled,
  onSelect,
  className,
}: MenuItemProps) {
  const P = useParts();
  return (
    <P.Item
      disabled={disabled}
      onSelect={onSelect}
      className={cn(
        itemBase,
        tone === 'danger' && 'text-danger data-[highlighted]:bg-danger-soft',
        className,
      )}
    >
      {icon ? (
        <span className={cn(iconSlot, tone === 'danger' && 'text-danger')}>{icon}</span>
      ) : null}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {kbd ? <Kbd keys={kbd} bare className="ml-4 text-fg-muted" /> : null}
    </P.Item>
  );
}

export interface MenuCheckboxItemProps {
  children: ReactNode;
  checked: boolean;
  onCheckedChange?: (checked: boolean) => void;
  kbd?: string[];
  disabled?: boolean;
  className?: string;
}

/** Toggle item with a check mark. Keeps the menu open on select. */
export function MenuCheckboxItem({
  children,
  checked,
  onCheckedChange,
  kbd,
  disabled,
  className,
}: MenuCheckboxItemProps) {
  const P = useParts();
  return (
    <P.CheckboxItem
      checked={checked}
      onCheckedChange={onCheckedChange}
      onSelect={(event) => event.preventDefault()}
      disabled={disabled}
      className={cn(itemBase, className)}
    >
      <span className={iconSlot}>
        <P.ItemIndicator>
          <Check strokeWidth={2} className="size-3.5 text-fg" />
        </P.ItemIndicator>
      </span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {kbd ? <Kbd keys={kbd} bare className="ml-4" /> : null}
    </P.CheckboxItem>
  );
}

export interface MenuRadioGroupProps {
  value: string;
  onValueChange?: (value: string) => void;
  children: ReactNode;
}

/** Group of mutually exclusive `MenuRadioItem`s. */
export function MenuRadioGroup({ value, onValueChange, children }: MenuRadioGroupProps) {
  const P = useParts();
  return (
    <P.RadioGroup value={value} onValueChange={onValueChange}>
      {children}
    </P.RadioGroup>
  );
}

export interface MenuRadioItemProps {
  value: string;
  children: ReactNode;
  /** Second line in muted text. */
  description?: ReactNode;
  disabled?: boolean;
  className?: string;
}

/** One option of a `MenuRadioGroup`. */
export function MenuRadioItem({
  value,
  children,
  description,
  disabled,
  className,
}: MenuRadioItemProps) {
  const P = useParts();
  return (
    <P.RadioItem
      value={value}
      disabled={disabled}
      className={cn(itemBase, description && 'items-start py-1.5', className)}
    >
      <span className={cn(iconSlot, description && 'h-5')}>
        <P.ItemIndicator>
          <Check strokeWidth={2} className="size-3.5 text-fg" />
        </P.ItemIndicator>
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{children}</span>
        {description ? <span className="text-xs text-fg-muted">{description}</span> : null}
      </span>
    </P.RadioItem>
  );
}

export interface MenuLabelProps {
  children: ReactNode;
  className?: string;
}

/** Small muted heading above a group of items. */
export function MenuLabel({ children, className }: MenuLabelProps) {
  const P = useParts();
  return (
    <P.Label className={cn('px-2 pt-1.5 pb-1 text-2xs font-medium text-fg-muted', className)}>
      {children}
    </P.Label>
  );
}

/** Hairline between groups of items. */
export function MenuSeparator({ className }: { className?: string }) {
  const P = useParts();
  return <P.Separator className={cn('-mx-1 my-1 h-px bg-line', className)} />;
}

export interface MenuSubProps {
  label: ReactNode;
  icon?: ReactNode;
  children: ReactNode;
  disabled?: boolean;
}

/** Nested menu opened from a row with a chevron. */
export function MenuSub({ label, icon, children, disabled }: MenuSubProps) {
  const P = useParts();
  return (
    <P.Sub>
      <P.SubTrigger disabled={disabled} className={cn(itemBase, 'data-[state=open]:bg-hover')}>
        {icon ? <span className={iconSlot}>{icon}</span> : null}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <ChevronRight strokeWidth={1.75} className="ml-4 size-3.5 text-fg-muted" />
      </P.SubTrigger>
      <P.Portal>
        <P.SubContent
          sideOffset={6}
          alignOffset={-4}
          collisionPadding={8}
          className={cn(
            floatingSurface,
            floatingMotion,
            menuContent,
            'origin-(--radix-popper-transform-origin)',
          )}
        >
          {children}
        </P.SubContent>
      </P.Portal>
    </P.Sub>
  );
}
