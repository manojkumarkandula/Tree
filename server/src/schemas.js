import { z } from 'zod';

const txt = (max) => z.string().trim().max(max);
// Partial ISO date: YYYY, YYYY-MM, YYYY-MM-DD (unknown dates are allowed: null/empty)
const partialDate = z
  .union([z.string().trim().regex(/^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/, 'Use YYYY, YYYY-MM or YYYY-MM-DD'), z.literal(''), z.null()])
  .transform((v) => (v ? v : null));

export const GENDERS = ['male', 'female', 'other', 'unknown'];
export const PRIVACY = ['public', 'limited', 'private'];
export const PC_TYPES = ['biological', 'adoptive', 'step', 'foster', 'guardian'];
export const UNION_STATUS = ['married', 'divorced', 'separated', 'widowed', 'partnership', 'engaged', 'annulled'];
export const EVENT_TYPES = ['migration', 'milestone', 'education', 'career', 'residence', 'other'];

export const personFields = {
  first_name: txt(100),
  middle_name: txt(100),
  last_name: txt(100),
  legal_name: txt(300),
  nickname: txt(100),
  alt_names: txt(300),
  gender: z.enum(GENDERS),
  birth_date: partialDate,
  death_date: partialDate,
  is_living: z.boolean(),
  birth_place: txt(200),
  current_location: txt(200),
  nationality: txt(100),
  occupation: txt(200),
  biography: txt(20000),
  notes: txt(10000),
  branch: txt(100),
  photo_id: z.union([z.uuid(), z.null()]),
  privacy: z.enum(PRIVACY),
  // child number among their parents' children (1 = eldest); decides elder/younger when birth dates are missing
  birth_order: z.union([z.number().int().min(1).max(30), z.null()]),
};

export const personCreate = z.object({
  id: z.uuid().optional(), // clients may pre-generate ids (needed for offline creation)
  ...Object.fromEntries(Object.entries(personFields).map(([k, v]) => [k, v.optional()])),
  // optional: connect the new person to an existing one in the same atomic request
  link: z
    .object({
      as: z.enum(['parent', 'child', 'spouse']),
      personId: z.uuid(),
      type: z.enum(PC_TYPES).optional(),
      unionStatus: z.enum(UNION_STATUS).optional(),
    })
    .optional(),
}).refine((p) => (p.first_name || p.last_name || p.nickname), { message: 'A first name, last name or nickname is required.' });

export const personUpdate = z.object({
  ...Object.fromEntries(Object.entries(personFields).map(([k, v]) => [k, v.optional()])),
  version: z.number().int().positive().optional(),
  force: z.boolean().optional(),
});

export const parentChildCreate = z.object({
  id: z.uuid().optional(),
  parent_id: z.uuid(),
  child_id: z.uuid(),
  type: z.enum(PC_TYPES).default('biological'),
  notes: txt(2000).optional(),
});
export const parentChildUpdate = z.object({ type: z.enum(PC_TYPES).optional(), notes: txt(2000).optional() });

const unionBase = {
  status: z.enum(UNION_STATUS),
  marriage_date: partialDate,
  marriage_place: txt(200),
  end_date: partialDate,
  notes: txt(5000),
};
export const unionCreate = z.object({
  id: z.uuid().optional(),
  partner1_id: z.uuid(),
  partner2_id: z.uuid(),
  ...Object.fromEntries(Object.entries(unionBase).map(([k, v]) => [k, v.optional()])),
});
export const unionUpdate = z.object({
  ...Object.fromEntries(Object.entries(unionBase).map(([k, v]) => [k, v.optional()])),
  version: z.number().int().positive().optional(),
  force: z.boolean().optional(),
});

export const eventCreate = z.object({
  id: z.uuid().optional(),
  person_id: z.union([z.uuid(), z.null()]).optional(),
  type: z.enum(EVENT_TYPES).default('milestone'),
  title: txt(200).min(1),
  event_date: partialDate.optional(),
  place: txt(200).optional(),
  description: txt(5000).optional(),
});
export const eventUpdate = eventCreate.partial().omit({ id: true });

export const loginSchema = z.object({ email: z.email().max(200), password: z.string().min(1).max(200) });
export const setupSchema = z.object({
  email: z.email().max(200),
  password: z.string().max(200),
  display_name: txt(100).optional(),
  setup_token: z.string().max(500).optional(),
});
export const userCreate = z.object({
  email: z.email().max(200),
  password: z.string().max(200),
  display_name: txt(100).optional(),
  role: z.enum(['viewer', 'editor', 'admin']).default('viewer'),
});
export const userUpdate = z.object({
  display_name: txt(100).optional(),
  role: z.enum(['viewer', 'editor', 'admin']).optional(),
  is_active: z.boolean().optional(),
  password: z.string().max(200).optional(),
  person_id: z.union([z.uuid(), z.null()]).optional(),
});
export const settingsUpdate = z.object({
  siteName: txt(100).optional(),
  tagline: txt(200).optional(),
  hideLivingFromPublic: z.boolean().optional(),
  allowPublicView: z.boolean().optional(),
  // where an administrator dragged people in the tree: person id -> [dx, dy] from the automatic position
  positions: z.record(z.uuid(), z.tuple([z.number().finite().min(-100000).max(100000), z.number().finite().min(-100000).max(100000)]))
    .refine((o) => Object.keys(o).length <= 10000, 'Too many positions').optional(),
});
export const mergeSchema = z.object({ keepId: z.uuid(), removeId: z.uuid() });

/** Express helper: validate body or reply 400 */
export function parse(schema, data, res) {
  const r = schema.safeParse(data ?? {});
  if (!r.success) {
    res.status(400).json({
      error: 'validation',
      message: r.error.issues.map((i) => (i.path.length ? `${i.path.join('.')}: ` : '') + i.message).join('; '),
      issues: r.error.issues,
    });
    return null;
  }
  return r.data;
}
