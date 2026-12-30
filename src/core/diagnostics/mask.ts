/** Puts `~` in the place of the home folder, in each form that a line of a log can have it. */
export function homeMask(folders: readonly string[]): (text: string) => string {
  const forms = new Set<string>();
  for (const folder of folders) {
    const home = folder.replace(/[\\/]+$/, '');
    // `/` is the home of some services. In its place there would be nothing left to read.
    if (home.length < 3) continue;
    const slashes = home.replaceAll('\\', '/');
    const address = slashes
      .split('/')
      .map(encodeURIComponent)
      .join('/')
      .replace(/^\w%3A/i, (drive) => {
        return `${drive.slice(0, 1)}:`;
      });
    for (const form of [home, slashes, address, encodeURI(slashes)]) {
      forms.add(form);
      // As JSON writes it, and as JSON inside of JSON does.
      forms.add(form.replaceAll('\\', '\\\\'));
      forms.add(form.replaceAll('\\', '\\\\\\\\'));
    }
    const json = JSON.stringify(home).slice(1, -1);
    forms.add(json);
    forms.add(JSON.stringify(json).slice(1, -1));
  }
  if (forms.size === 0) return (text) => text;
  const any = [...forms]
    .sort((a, b) => b.length - a.length)
    .map((form) => form.replace(/[$()*+.?[\\\]^{|}]/g, '\\$&'))
    .join('|');
  // `/home/ana` is not the start of `/home/anabel`. Windows and macOS read no difference of case.
  const found = new RegExp(`(?:${any})(?![\\p{L}\\p{N}_-])`, 'giu');
  return (text) => text.replace(found, '~');
}
