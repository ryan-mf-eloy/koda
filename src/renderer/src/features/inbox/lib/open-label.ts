/** i18n key (inbox namespace) for the "Open …" button of an item, from where it links. */
export function openLabelKey(href: string): string {
  if (/^\/agents\/[^/?#]+\?dialog=audience$/.test(href)) return 'open.review';
  if (href.startsWith('/chat/')) return 'open.conversation';
  if (href.startsWith('/tasks/')) return 'open.task';
  if (/^\/code\/[^/]+\/pulls\//.test(href)) return 'open.pullRequest';
  if (/^\/code\/[^/]+\/pipelines\//.test(href)) return 'open.pipeline';
  if (href.startsWith('/automations/')) return 'open.automation';
  return 'open.item';
}
