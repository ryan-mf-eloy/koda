# M9 adversarial review

A reader examined the managed browser at `b6ae867d` and confirmed **6 findings**: 5 blockers and 1
major. All are corrected. Each correction began with a failing test in real Chromium, and the proofs
of the reader became a part of the suites. The decision numbers refer to the
[decision log](../spec/logic/RECONCILIATION.md), and the rules are in
[L23](../spec/logic/L23-computer-use.md) §5.1 and §5.9.

## Managed browser

| ID             | Finding                                                                                               | Cause                                                                                                    | Correction                                                                                                                               | Test                                                                                                                                                                                                                                                                                         |
| -------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 9A-1 · blocker | One key press in a filled field, or a page that prints a card in groups, gave the value to the model. | Texts were compared with the exact value, and some were cut before that.                                 | `e46f55cf` · R5183 to R5186. The document hides its fields by element. Other texts are compared by letters and digits and are cut later. | [`hiding.chromium.test.ts`](../../src/core/computer/tools/hiding.chromium.test.ts), [`value-text.test.ts`](../../src/core/computer/tools/value-text.test.ts)                                                                                                                                 |
| 9A-2 · blocker | A click on a frame element acted in the other site under the name and the grant of this one.          | A frame element belongs to the outer document, and nobody looked at what lies at the point of the click. | `1a6b768d` · R5187 to R5189. A frame is no target, the point is looked at last, and the other documents refuse the press.                | [`landing.chromium.test.ts`](../../src/core/computer/tools/landing.chromium.test.ts)                                                                                                                                                                                                         |
| 9A-3 · major   | With a window, a press of copy or paste used the clipboard of the person, and two agents shared it.   | `browser_press` took these chords, and no permission was denied.                                         | `f1f5e300` · R5191, R5192. No tool presses such a chord, and every browser denies both permissions.                                      | [`clipboard.chromium.test.ts`](../../src/core/computer/browser/clipboard.chromium.test.ts) (permissions, also with a window), [`clipboard.chromium.test.ts`](../../src/core/computer/tools/clipboard.chromium.test.ts) (tools), [`keys.test.ts`](../../src/core/computer/tools/keys.test.ts) |
| 9A-4 · blocker | A download that was declared `write` alone ended in a real click.                                     | Whether to follow or to click was decided again at the act.                                              | `77e70153` · R5190. The plan keeps the judged address, the binding holds it, and the act follows it or stops.                            | [`following.chromium.test.ts`](../../src/core/computer/tools/following.chromium.test.ts)                                                                                                                                                                                                     |
| 9A-5 · blocker | A page named another element as the one with the focus, and Enter paid in a frame of a bank.          | The focus was read in the world of the page, which can change its own prototypes.                        | `8c00f954` · R5180. Every reading that decides runs in the isolated world of the document.                                               | [`isolated.chromium.test.ts`](../../src/core/computer/tools/isolated.chromium.test.ts)                                                                                                                                                                                                       |
| 9A-6 · blocker | A fill typed the password into whatever had the focus, such as a frame of an advertisement.           | The library gives the field the focus and then types with the keyboard.                                  | `4825199d` · R5181, R5182. The value is set on the field, and keys reach the judged element or nobody.                                   | [`writing.chromium.test.ts`](../../src/core/computer/tools/writing.chromium.test.ts)                                                                                                                                                                                                         |

## What came up while correcting

- Another tab of the site showed a filled value in groups, and the browser put it back into its field
  after a visit to another site. Both are in `e46f55cf` (R5185).
- The name of a downloaded file and the address on the card of `browser_back` could hold a filled
  value. Both are in `e46f55cf` (L23 §5.9).
- The options of a `browser_select` could change between the question and the choice, and the choice
  of a file could belong to another site. Both are in `1a6b768d` (R5189).

## Limits that stay

They are written in L23 §5.1 and §5.9. A frame that a page makes in the few milliseconds of an action
is not told in time. A page can show a value in a form that no comparison finds. After a click a page
can replace the clipboard, as in any browser.
