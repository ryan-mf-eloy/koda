import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Dialog } from '@/design-system/primitives';
import { linkTarget } from '../links/link-target';

const appearance =
  'rounded-xs text-info underline decoration-info/30 underline-offset-2 transition-colors duration-(--duration-fast) hover:decoration-info';

function displayedHost(label: string) {
  const text = label.trim();
  const value = /^(www\.|\/\/)/i.test(text) ? 'https://' + text.replace(/^\/\//, '') : text;
  if (!URL.canParse(value)) return undefined;
  return new URL(value).host || undefined;
}

interface Props {
  href: string | undefined;
  label: string;
  children: ReactNode;
}

export function MarkdownLink({ href, label, children }: Props) {
  if (!href) return <>{children}</>;
  const target = linkTarget(href);
  if (!target.href) return <>{children}</>;
  const shown = displayedHost(label);
  if (shown && (!URL.canParse(href) || shown !== new URL(href).host)) {
    return (
      <ReviewLink key={href} href={href}>
        {children}
      </ReviewLink>
    );
  }
  return (
    <a {...target} className={appearance}>
      {children}
    </a>
  );
}

/** The first activation cannot navigate, including a middle click or "open in new tab". */
function ReviewLink({ href, children }: { href: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { t } = useTranslation('chat');
  const destination = URL.canParse(href) ? new URL(href).href : href;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={appearance}>
        {children}
      </button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t('link_mismatch')}
        description={
          <bdi dir="ltr" className="[overflow-wrap:anywhere]">
            {destination}
          </bdi>
        }
        size="sm"
        hideClose
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t('cancelLink')}
            </Button>
            <Button asChild onClick={() => setOpen(false)}>
              <a {...linkTarget(href)}>{t('openLink')}</a>
            </Button>
          </>
        }
      />
    </>
  );
}
