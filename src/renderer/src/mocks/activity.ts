/**
 * What agents appear to be doing while the app runs on mock data: the lines the activity
 * simulator walks through (shape: `AgentActivityScript` in services/types.ts).
 */
export const activityScript = {
  work: {
    nova: [
      'Splitting the launch work across the team',
      'Reading the #launch thread',
      'Updating KODA-44 with the EU owners',
      'Drafting the launch checklist',
      'Checking who is free this afternoon',
    ],
    rune: [
      'Reading src/checkout/validators.ts',
      'Editing src/checkout/validators.ts',
      'Running tests in tests/checkout',
      'Reading the Safari tap bug report',
      'Opening a pull request for KODA-41',
    ],
    echo: [
      'Searching for EU VAT display rules',
      'Reading three competitor pricing pages',
      'Comparing sources on promo banners',
    ],
    pixel: [
      'Exporting banner variants from Figma',
      'Checking contrast on the promo banner',
      'Drafting copy for the empty state',
    ],
  } as Record<string, string[]>,
  fallback: ['Reading the latest messages', 'Searching the workspace', 'Writing notes'],
  thinking: ['Planning the next step', 'Weighing two approaches', 'Thinking it through'],
  replying: ['Posting an update', 'Replying in the thread', 'Writing a summary'],
};
