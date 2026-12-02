import { z } from 'zod';
import { createCrudRouter, optionalText } from './_crud.js';

const areaSchema = z.object({
  name: z
    .string({ error: 'Nama area wajib diisi.' })
    .trim()
    .min(1, 'Nama area wajib diisi.')
    .max(120, 'Nama area maksimal 120 karakter.'),
  notes: optionalText(500, 'Catatan area'),
  active: z.boolean().default(true),
});

export default createCrudRouter({
  table: 'areas',
  tag: 'areas',
  itemLabel: 'Area',
  schema: areaSchema,
  orderBy: [
    { column: 'active', ascending: false },
    { column: 'name', ascending: true },
  ],
});
