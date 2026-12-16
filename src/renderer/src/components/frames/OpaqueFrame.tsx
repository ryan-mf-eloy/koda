import { useLayoutEffect, useRef } from 'react';
import { type FrameBridge, receiveMessage } from './messages';

export interface FrameProps {
  title: string;
  className?: string;
  bridge?: FrameBridge;
}

type DocumentSource = { url: string; document?: never } | { document: string; url?: never };

export function OpaqueFrame({
  title,
  url,
  document,
  className,
  bridge,
}: FrameProps & DocumentSource) {
  const ref = useRef<HTMLIFrameElement>(null);
  useLayoutEffect(() => {
    if (!bridge?.enabled) return;
    const listener = (event: MessageEvent<unknown>) => {
      const source = ref.current?.contentWindow;
      if (!source || event.source !== source || event.origin !== 'null') return;
      receiveMessage(bridge, event.data, source);
    };
    window.addEventListener('message', listener);
    return () => window.removeEventListener('message', listener);
  }, [bridge]);
  return (
    <iframe
      ref={ref}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      allow=""
      title={title}
      className={className}
      src={url}
      srcDoc={document}
    />
  );
}
