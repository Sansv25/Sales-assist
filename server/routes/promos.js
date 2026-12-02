import { z } from 'zod';
import { createCrudRouter, createHttpError } from './_crud.js';

function isValidIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() + 1 === m &&
    dt.getUTCDate() === d
  );
}

function optionalDate(label) {
  return z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === null || val === undefined) return null;
      const trimmed = val.trim();
      return trimmed.length ? trimmed : null;
    })
    .refine((val) => val === null || isValidIsoDate(val), {
      message: `${label} harus berformat tanggal YYYY-MM-DD yang valid.`,
    });
}

const promoSchema = z.object({
  text: z
    .string({ error: 'Teks promo wajib diisi.' })
    .trim()
    .min(1, 'Teks promo wajib diisi.')
    .max(300, 'Teks promo maksimal 300 karakter.'),
  valid_from: optionalDate('Tanggal mulai promo'),
  valid_to: optionalDate('Tanggal selesai promo'),
  active: z.boolean().default(true),
});

function validatePromoDates(promo) {
  if (promo.valid_from && promo.valid_to && promo.valid_to < promo.valid_from) {
    throw createHttpError(
      400,
      'Tanggal selesai promo harus sama dengan atau setelah tanggal mulai.'
    );
  }
}

export default createCrudRouter({
  table: 'promos',
  tag: 'promos',
  itemLabel: 'Promo',
  schema: promoSchema,
  validateCrossField: validatePromoDates,
  orderBy: [
    { column: 'active', ascending: false },
    { column: 'valid_to', ascending: true },
    { column: 'text', ascending: true },
  ],
});
