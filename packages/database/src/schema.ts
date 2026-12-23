import { boolean, char, date, integer, jsonb, numeric, pgTable, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const subscriptionPlans = pgTable('subscription_plans', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  monthlyPrice: numeric('monthly_price', { precision: 18, scale: 2 }).notNull().default('0.00'),
  currency: char('currency', { length: 3 }).notNull().default('KES'),
  limitsJson: jsonb('limits_json').notNull().default({}),
  featuresJson: jsonb('features_json').notNull().default([]),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const tenants = pgTable('tenants', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  status: text('status').notNull().default('active'),
  timezone: text('timezone').notNull().default('Africa/Nairobi'),
  currency: char('currency', { length: 3 }).notNull().default('KES'),
  locale: text('locale').notNull().default('en-KE'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const tenantBranding = pgTable('tenant_branding', {
  tenantId: uuid('tenant_id').primaryKey().references(() => tenants.id, { onDelete: 'cascade' }),
  displayName: text('display_name').notNull(),
  shortName: text('short_name').notNull(),
  tagline: text('tagline').notNull().default(''),
  logoUrl: text('logo_url'),
  faviconUrl: text('favicon_url'),
  primaryColor: char('primary_color', { length: 7 }).notNull().default('#0B1F3A'),
  secondaryColor: char('secondary_color', { length: 7 }).notNull().default('#1E3A5F'),
  accentColor: char('accent_color', { length: 7 }).notNull().default('#C69C4A'),
  fontFamily: text('font_family').notNull().default('Inter'),
  themeMode: text('theme_mode').notNull().default('light'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const branches = pgTable('branches', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  code: text('code').notNull(),
  city: text('city'),
  country: text('country').notNull().default('Kenya'),
  address: text('address'),
  isHeadquarters: boolean('is_headquarters').notNull().default(false),
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const members = pgTable('members', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  branchId: uuid('branch_id'),
  userId: uuid('user_id'),
  membershipNumber: text('membership_number').notNull(),
  firstName: text('first_name').notNull(),
  lastName: text('last_name').notNull(),
  email: text('email'),
  phone: text('phone'),
  membershipStatus: text('membership_status').notNull().default('active'),
  joinedAt: timestamp('joined_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const services = pgTable('services', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  branchId: uuid('branch_id'),
  name: text('name').notNull(),
  serviceType: text('service_type').notNull().default('sunday_service'),
  dayOfWeek: smallint('day_of_week').notNull(),
  startTime: text('start_time').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const events = pgTable('events', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  branchId: uuid('branch_id'),
  title: text('title').notNull(),
  description: text('description'),
  location: text('location'),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  capacity: integer('capacity'),
  isPublic: boolean('is_public').notNull().default(true),
  status: text('status').notNull().default('published'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const funds = pgTable('funds', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  code: text('code').notNull(),
  restricted: boolean('restricted').notNull().default(false),
  currency: char('currency', { length: 3 }).notNull().default('KES'),
  isActive: boolean('is_active').notNull().default(true),
});

export const journalEntries = pgTable('journal_entries', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  reference: text('reference').notNull(),
  description: text('description').notNull(),
  currency: char('currency', { length: 3 }).notNull().default('KES'),
  entryDate: date('entry_date').notNull(),
  status: text('status').notNull().default('draft'),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const donations = pgTable('donations', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  fundId: uuid('fund_id').notNull(),
  memberId: uuid('member_id'),
  amount: numeric('amount', { precision: 18, scale: 2 }).notNull(),
  currency: char('currency', { length: 3 }).notNull().default('KES'),
  channel: text('channel').notNull(),
  reference: text('reference').notNull(),
  status: text('status').notNull().default('confirmed'),
  donatedAt: timestamp('donated_at', { withTimezone: true }).notNull().defaultNow(),
});
