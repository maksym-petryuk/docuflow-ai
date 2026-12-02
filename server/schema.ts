import { z } from 'zod';

export const types = ['Invoice', 'Receipt', 'Delivery Note', 'Other Document'] as const;
export const statuses = ['QUEUED', 'PROCESSING', 'NEEDS_REVIEW', 'REVIEWED', 'FAILED'] as const;
export const formats = ['csv', 'xlsx', 'json'] as const;
export const mimeTypes = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export const language = z.enum(['eng', 'ukr', 'eng+ukr']);
export const profile = z.object({
  name: z.string().trim().min(1).max(100),
  language,
  theme: z.enum(['light', 'dark', 'system']),
  export_format: z.enum(formats),
});
export const credentials = z.object({
  email: z
    .email()
    .max(254)
    .transform((value) => value.toLowerCase()),
  password: z.string().min(12).max(128),
});
export const money = z.number().finite().min(-1e12).max(1e12).nullable();
export const fields = z.object({
  number: z.string().max(100).nullable(),
  date: z.iso.date().nullable(),
  supplier: z.string().max(300).nullable(),
  customer: z.string().max(300).nullable(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .nullable(),
  subtotal: money,
  tax: money,
  total: money,
});
export const item = z.object({
  description: z.string().trim().min(1).max(300),
  quantity: money,
  unitPrice: money,
  lineTotal: money,
});
export const extraction = z.object({ type: z.enum(types), fields, items: z.array(item).max(200) });
export type Extraction = z.infer<typeof extraction>;
export type Language = z.infer<typeof language>;
export type Format = (typeof formats)[number];
