import { z } from 'zod';

/** Normalize Kenyan phone numbers to E.164 (+2547XXXXXXXX / +2541XXXXXXXX). */
export function normalizePhone(raw: string): string {
  const cleaned = raw.replace(/[\s\-()]/g, '');
  if (/^\+254[17]\d{8}$/.test(cleaned)) {
    return cleaned;
  }
  if (/^254[17]\d{8}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  if (/^0[17]\d{8}$/.test(cleaned)) {
    return `+254${cleaned.slice(1)}`;
  }
  if (/^\+[1-9]\d{6,14}$/.test(cleaned)) {
    return cleaned;
  }
  return cleaned;
}

export const moneyAmountSchema = z
  .string()
  .trim()
  .regex(/^\d{1,15}(\.\d{1,2})?$/, 'Amount must be a non-negative fixed-precision decimal with up to 2 decimals.')
  .transform((val) => {
    const [whole, frac = ''] = val.split('.');
    return `${whole}.${frac.padEnd(2, '0')}`;
  });

/** Exact integer minor-unit parser to avoid floating-point arithmetic on money. */
export function parseMoneyToMinorUnits(amount: string): bigint {
  const normalized = moneyAmountSchema.parse(amount);
  const [whole, frac = '00'] = normalized.split('.');
  return BigInt(`${whole}${frac}`);
}

export function formatMinorUnitsToMoney(minor: bigint): string {
  const negative = minor < 0n;
  const abs = negative ? -minor : minor;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${whole.toString()}.${frac}`;
}

export const currencyCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'Currency must be a 3-letter ISO-4217 code.');

export const tenantSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(63)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must contain lowercase letters, numbers, and single hyphens.');

export const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a 6-digit hex code.');

export const paginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

export const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters.')
  .max(128)
  .regex(/[A-Z]/, 'Password must include an uppercase letter.')
  .regex(/[a-z]/, 'Password must include a lowercase letter.')
  .regex(/[0-9]/, 'Password must include a number.');

export const registerSchema = z.object({
  email: z.string().trim().email().max(255),
  password: passwordSchema,
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  phone: z.string().trim().min(7).max(20).transform(normalizePhone).optional(),
  tenantSlug: tenantSlugSchema.optional(),
});

export const acceptInviteSchema = z.object({
  token: z.string().trim().min(20).max(200),
  password: passwordSchema,
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  phone: z.string().trim().min(7).max(20).transform(normalizePhone).optional(),
});

export const createMembershipSchema = z.object({
  email: z.string().trim().email().max(255),
  roleSlug: z.string().trim().min(2).max(60),
  branchId: z.string().uuid().nullable().optional(),
  status: z.enum(['active', 'invited']).default('invited'),
});

export const updateMembershipSchema = z.object({
  roleSlug: z.string().trim().min(2).max(60).optional(),
  branchId: z.string().uuid().nullable().optional(),
  status: z.enum(['active', 'invited', 'suspended']).optional(),
});

export const mfaEnrollSchema = z.object({
  password: z.string().min(1),
  totpCode: z.string().regex(/^\d{6}$/).optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
  tenantSlug: tenantSlugSchema.optional(),
  totpCode: z.string().regex(/^\d{6}$/).optional(),
});

export const switchTenantSchema = z.object({
  tenantId: z.string().uuid(),
});

export const createTenantSchema = z.object({
  name: z.string().trim().min(2).max(140),
  slug: tenantSlugSchema,
  timezone: z.string().trim().min(2).max(64).default('Africa/Nairobi'),
  currency: currencyCodeSchema.default('KES'),
  locale: z.string().trim().min(2).max(16).default('en-KE'),
  planCode: z.string().trim().min(2).max(40).default('starter'),
  ownerEmail: z.string().trim().email().optional(),
  primaryColor: hexColorSchema.default('#0B1F3A'),
  accentColor: hexColorSchema.default('#C69C4A'),
});

export const updateBrandingSchema = z.object({
  displayName: z.string().trim().min(2).max(140).optional(),
  shortName: z.string().trim().min(2).max(40).optional(),
  tagline: z.string().trim().max(180).optional(),
  logoUrl: z.string().url().nullable().optional(),
  faviconUrl: z.string().url().nullable().optional(),
  primaryColor: hexColorSchema.optional(),
  secondaryColor: hexColorSchema.optional(),
  accentColor: hexColorSchema.optional(),
  fontFamily: z.string().trim().min(2).max(80).optional(),
});

export const updateTenantStatusSchema = z.object({
  status: z.enum(['pending', 'active', 'suspended', 'offboarding', 'archived']),
  reason: z.string().trim().min(3).max(500).optional(),
});

export const createBranchSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(2).max(24).toUpperCase(),
  city: z.string().trim().max(80).optional(),
  country: z.string().trim().min(2).max(80).default('Kenya'),
  address: z.string().trim().max(240).optional(),
  isHeadquarters: z.boolean().default(false),
});

export const createMemberSchema = z.object({
  branchId: z.string().uuid().nullable().optional(),
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  email: z.string().trim().email().nullable().optional(),
  phone: z.string().trim().min(7).max(20).transform(normalizePhone).nullable().optional(),
  membershipStatus: z.enum(['visitor', 'new_convert', 'active', 'inactive', 'transferred', 'archived']).default('active'),
  joinedAt: z.string().datetime().optional(),
});

export const importMembersSchema = z.object({
  rows: z.array(createMemberSchema).min(1).max(500),
});

export const createVisitorSchema = z.object({
  branchId: z.string().uuid().nullable().optional(),
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  email: z.string().trim().email().nullable().optional(),
  phone: z.string().trim().min(7).max(20).transform(normalizePhone).nullable().optional(),
  visitorSource: z.string().trim().min(2).max(60).default('website'),
  notes: z.string().trim().max(1000).optional(),
  consentContact: z.boolean().default(false),
});

export const createFollowupSchema = z.object({
  activityType: z.enum(['call', 'sms', 'email', 'visit', 'note']),
  notes: z.string().trim().min(2).max(1000),
  followupStatus: z.enum(['new', 'assigned', 'contacted', 'integrated', 'closed']).optional(),
});

export const createServiceSchema = z.object({
  branchId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(2).max(120),
  serviceType: z.string().trim().min(2).max(60).default('sunday_service'),
  dayOfWeek: z.number().int().min(0).max(6),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
});

export const createAttendanceSessionSchema = z.object({
  serviceId: z.string().uuid(),
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  notes: z.string().trim().max(500).optional(),
});

export const checkinSchema = z.object({
  memberId: z.string().uuid(),
  method: z.enum(['manual', 'qr', 'mobile_offline', 'kiosk']).default('manual'),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

export const createMinistrySchema = z.object({
  branchId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().min(2).max(60).default('general'),
  description: z.string().trim().max(1000).optional(),
});

export const createGroupSchema = z.object({
  branchId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(2).max(120),
  location: z.string().trim().max(180).optional(),
  meetingDay: z.string().trim().max(24).optional(),
  meetingTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
});

export const createEventSchema = z.object({
  branchId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000).optional(),
  location: z.string().trim().max(180).optional(),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  capacity: z.number().int().positive().max(100000).nullable().optional(),
  isPublic: z.boolean().default(true),
  status: z.enum(['draft', 'published', 'cancelled', 'completed']).default('published'),
});

export const createEventRegistrationSchema = z.object({
  memberId: z.string().uuid().nullable().optional(),
  guestName: z.string().trim().min(1).max(140).optional(),
  guestEmail: z.string().trim().email().optional(),
}).refine((data) => Boolean(data.memberId || data.guestName), {
  message: 'Either memberId or guestName is required for event registration.',
});

export const createVolunteerSchema = z.object({
  memberId: z.string().uuid(),
  skills: z.array(z.string().trim().min(2).max(60)).max(20).default([]),
});

export const createVolunteerShiftSchema = z.object({
  eventId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(2).max(140),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
}).refine((s) => new Date(s.endsAt).getTime() > new Date(s.startsAt).getTime(), {
  message: 'Shift end time must be after start time.',
});

export const assignVolunteerSchema = z.object({
  volunteerId: z.string().uuid(),
});

export const createFundSchema = z.object({
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().min(2).max(32).toUpperCase(),
  restricted: z.boolean().default(false),
  currency: currencyCodeSchema.default('KES'),
  description: z.string().trim().max(500).optional(),
});

export const createAccountSchema = z.object({
  accountCode: z.string().trim().min(2).max(24),
  name: z.string().trim().min(2).max(120),
  accountType: z.enum(['asset', 'liability', 'equity', 'income', 'expense']),
  currency: currencyCodeSchema.default('KES'),
});

export const journalLineSchema = z.object({
  accountId: z.string().uuid(),
  debit: moneyAmountSchema,
  credit: moneyAmountSchema,
  memo: z.string().trim().max(240).optional(),
});

export const createJournalEntrySchema = z
  .object({
    reference: z.string().trim().min(2).max(64),
    description: z.string().trim().min(2).max(300),
    currency: currencyCodeSchema.default('KES'),
    entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    postImmediately: z.boolean().default(false),
    lines: z.array(journalLineSchema).min(2),
  })
  .superRefine((entry, ctx) => {
    let totalDebit = 0n;
    let totalCredit = 0n;
    for (let i = 0; i < entry.lines.length; i += 1) {
      const line = entry.lines[i]!;
      const debit = parseMoneyToMinorUnits(line.debit);
      const credit = parseMoneyToMinorUnits(line.credit);
      if ((debit > 0n && credit > 0n) || (debit === 0n && credit === 0n)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['lines', i],
          message: 'Each journal line must have either a positive debit or a positive credit, not both or neither.',
        });
      }
      totalDebit += debit;
      totalCredit += credit;
    }
    if (entry.postImmediately && (totalDebit === 0n || totalDebit !== totalCredit)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['lines'],
        message: 'Posted journal entries must balance (total debit must equal total credit and exceed zero).',
      });
    }
  });

export const reverseJournalEntrySchema = z.object({
  reason: z.string().trim().min(3).max(300),
  entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export const createExpenseRequestSchema = z.object({
  accountId: z.string().uuid().nullable().optional(),
  description: z.string().trim().min(3).max(300),
  amount: moneyAmountSchema.refine((v) => parseMoneyToMinorUnits(v) > 0n, 'Expense amount must exceed zero.'),
  currency: currencyCodeSchema.default('KES'),
});

export const decideExpenseSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  comment: z.string().trim().max(500).optional(),
});

export const createDonationSchema = z.object({
  fundId: z.string().uuid(),
  memberId: z.string().uuid().nullable().optional(),
  amount: moneyAmountSchema.refine((v) => parseMoneyToMinorUnits(v) > 0n, 'Donation amount must be greater than zero.'),
  currency: currencyCodeSchema.default('KES'),
  channel: z.enum(['cash', 'bank_transfer', 'mpesa_stk', 'mpesa_c2b', 'cheque', 'other']),
  reference: z.string().trim().min(3).max(100),
});

export const mpesaStkRequestSchema = z.object({
  fundId: z.string().uuid(),
  amount: moneyAmountSchema.refine((v) => parseMoneyToMinorUnits(v) > 0n, 'Amount must be greater than zero.'),
  currency: currencyCodeSchema.default('KES'),
  phone: z.string().trim().transform(normalizePhone).refine((v) => /^\+254[17]\d{8}$/.test(v), 'Valid Kenyan M-Pesa phone number required.'),
  accountReference: z.string().trim().min(2).max(32),
});

export const createPrayerRequestSchema = z.object({
  title: z.string().trim().min(3).max(140),
  body: z.string().trim().min(5).max(2000),
  visibility: z.enum(['public_wall', 'prayer_team', 'pastors_only', 'private']).default('prayer_team'),
  isAnonymous: z.boolean().default(false),
});

export const updatePrayerStatusSchema = z.object({
  status: z.enum(['open', 'assigned', 'praying', 'answered', 'archived']),
});

export const createPastoralCaseSchema = z.object({
  memberId: z.string().uuid().nullable().optional(),
  caseType: z.enum(['counselling', 'visitation', 'bereavement', 'hospital', 'family', 'discipleship', 'other']),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
  summary: z.string().trim().min(3).max(240),
  confidentialNote: z.string().trim().min(1).max(4000),
});

export const createChildSchema = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  allergiesNote: z.string().trim().max(500).optional(),
  guardianMemberId: z.string().uuid(),
  relationship: z.string().trim().min(2).max(60).default('parent'),
});

export const createChildCheckinSchema = z.object({
  childId: z.string().uuid(),
  sessionId: z.string().uuid(),
});

export const createChildCheckoutSchema = z.object({
  pickedUpByMemberId: z.string().uuid(),
  pickupCode: z.string().trim().min(4).max(16),
});

export const createAnnouncementSchema = z.object({
  title: z.string().trim().min(3).max(160),
  content: z.string().trim().min(5).max(4000),
  publishNow: z.boolean().default(true),
});

export const createSermonSchema = z.object({
  title: z.string().trim().min(3).max(180),
  speakerName: z.string().trim().max(120).optional(),
  scriptureReference: z.string().trim().max(120).optional(),
  summary: z.string().trim().max(2000).optional(),
  publishNow: z.boolean().default(true),
});

export const accountDeletionRequestSchema = z.object({
  email: z.string().trim().email(),
  phone: z.string().trim().transform(normalizePhone).optional(),
  reason: z.string().trim().max(1000).optional(),
  confirmDeletion: z.literal(true),
});

export const updateDsrStatusSchema = z.object({
  status: z.enum(['pending', 'verifying', 'in_progress', 'completed', 'rejected']),
});

export const createReadingPlanSchema = z.object({
  title: z.string().trim().min(3).max(160),
  source: z.string().trim().min(2).max(120).default('church_curated'),
  durationDays: z.number().int().min(1).max(366),
});

export const updateReadingProgressSchema = z.object({
  memberId: z.string().uuid(),
  currentDay: z.number().int().min(1).max(366),
});

export const createCourseSchema = z.object({
  title: z.string().trim().min(3).max(160),
  status: z.enum(['draft', 'published', 'archived']).default('published'),
});

export const createCourseModuleSchema = z.object({
  title: z.string().trim().min(2).max(140),
  position: z.number().int().min(1).default(1),
});

export const createLessonSchema = z.object({
  title: z.string().trim().min(2).max(160),
  content: z.string().trim().min(1).max(10000),
});

export const enrollCourseSchema = z.object({
  memberId: z.string().uuid(),
});

export const createWorshipPlanSchema = z.object({
  branchId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(3).max(160),
  serviceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  leaderMemberId: z.string().uuid().nullable().optional(),
  notes: z.string().trim().max(2000).optional(),
  status: z.enum(['draft', 'ready', 'completed']).default('draft'),
});

export const createWorshipPlanItemSchema = z.object({
  position: z.number().int().min(1).default(1),
  itemType: z.enum(['song', 'scripture', 'prayer', 'sermon', 'announcement', 'offering', 'other']),
  title: z.string().trim().min(2).max(160),
  durationMinutes: z.number().int().min(1).max(240).nullable().optional(),
  musicalKey: z.string().trim().max(12).nullable().optional(),
  assignedMemberId: z.string().uuid().nullable().optional(),
});

export const createSermonSeriesSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).optional(),
});

export const createMediaUploadPlanSchema = z.object({
  fileName: z.string().trim().min(1).max(180),
  mediaType: z.enum(['audio', 'video', 'image', 'document']),
  sizeBytes: z.number().int().positive().max(524_288_000),
});

export const createCampaignSchema = z.object({
  channel: z.enum(['email', 'sms', 'push', 'whatsapp', 'in_app']),
  subject: z.string().trim().max(180).optional(),
  body: z.string().trim().min(5).max(4000),
});

export const createAutomationRuleSchema = z.object({
  name: z.string().trim().min(3).max(140),
  triggerEvent: z.enum([
    'visitor.created',
    'member.created',
    'event.published',
    'volunteer.assigned',
    'donation.confirmed',
    'prayer.created',
    'member.birthday',
  ]),
  conditions: z.record(z.unknown()).default({}),
  actions: z.array(z.record(z.unknown())).min(1).max(10),
  isActive: z.boolean().default(false),
});

export const aiAssistRequestSchema = z.object({
  task: z.enum([
    'announcement_draft',
    'report_summary',
    'sermon_outline',
    'bible_study_questions',
    'meeting_agenda',
  ]),
  prompt: z.string().trim().min(5).max(2000),
});

export const createWelfareCaseSchema = z.object({
  memberId: z.string().uuid().nullable().optional(),
  caseType: z.string().trim().min(2).max(80),
  assessmentNote: z.string().trim().min(3).max(4000),
});

export const createWelfareDisbursementSchema = z.object({
  amount: moneyAmountSchema.refine((v) => parseMoneyToMinorUnits(v) > 0n, 'Disbursement amount must exceed zero.'),
  currency: currencyCodeSchema.default('KES'),
});

export const createSafeguardingIncidentSchema = z.object({
  reportText: z.string().trim().min(10).max(5000),
});

export const createPlatformInvoiceSchema = z.object({
  tenantId: z.string().uuid(),
  planCode: z.string().trim().min(2).max(40),
  amount: moneyAmountSchema,
  currency: currencyCodeSchema.default('KES'),
  periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const updatePlatformInvoiceStatusSchema = z.object({
  status: z.enum(['draft', 'issued', 'paid', 'overdue', 'void']),
});
