import { z } from 'zod';
import { createCrudRouter, optionalNullableInt, optionalText } from './_crud.js';

const packageSchema = z.object({
  name: z
    .string({ error: 'Nama paket wajib diisi.' })
    .trim()
    .min(1, 'Nama paket wajib diisi.')
    .max(120, 'Nama paket maksimal 120 karakter.'),
  speed_mbps: z.coerce
    .number({ error: 'Kecepatan harus berupa angka.' })
    .int('Kecepatan harus bilangan bulat.')
    .min(1, 'Kecepatan minimal 1 Mbps.')
    .max(10000, 'Kecepatan maksimal 10000 Mbps.'),
  price_monthly: z.coerce
    .number({ error: 'Harga bulanan harus berupa angka.' })
    .int('Harga bulanan harus bilangan bulat.')
    .min(0, 'Harga bulanan tidak boleh negatif.')
    .max(100000000, 'Harga bulanan maksimal 100000000.'),
  install_fee: optionalNullableInt({
    min: 0,
    max: 100000000,
    label: 'Biaya pasang',
  }),
  target: z.enum(['rumah', 'kos'], { error: 'Target paket harus rumah atau kos.' }),
  notes: optionalText(500, 'Catatan paket'),
  active: z.boolean().default(true),
});

export default createCrudRouter({
  table: 'packages',
  tag: 'packages',
  itemLabel: 'Paket',
  schema: packageSchema,
  orderBy: [
    { column: 'active', ascending: false },
    { column: 'price_monthly', ascending: true },
    { column: 'name', ascending: true },
  ],
});
