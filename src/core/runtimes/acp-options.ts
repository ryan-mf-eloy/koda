import * as z from 'zod';

const option = z.object({ value: z.string() });
const options = z.array(option).max(2000);
const groups = z.array(z.object({ group: z.string(), options })).max(2000);

// Discovery and selection must agree on the choices in each ACP select.
export const acpValues = z
  .union([options, groups])
  .transform((items) =>
    items.flatMap((item) =>
      'group' in item ? item.options.map((choice) => choice.value) : [item.value],
    ),
  )
  .pipe(z.array(z.string()).max(2000));
