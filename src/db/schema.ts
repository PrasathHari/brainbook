import { pgTable, uuid, text, boolean, integer, timestamp, index, uniqueIndex, primaryKey } from 'drizzle-orm/pg-core';
import type { InferSelectModel, InferInsertModel } from 'drizzle-orm';

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const categories = pgTable(
  'categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    emoji: text('emoji').notNull(),
    isDefault: boolean('is_default').default(false).notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('user_category_name_idx').on(table.userId, table.name),
  ]
);

export const notes = pgTable(
  'notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    categoryId: uuid('category_id').references(() => categories.id, { onDelete: 'set null' }),
    content: text('content').notNull(),
    isPinned: boolean('is_pinned').default(false).notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    isCompleted: boolean('is_completed').default(false).notNull(),
    isArchived: boolean('is_archived').default(false).notNull(),
    dueDate: timestamp('due_date', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('notes_user_archived_sort_idx').on(table.userId, table.isArchived, table.sortOrder),
  ]
);

// User-defined context labels (e.g. "weekly-shop", "project-alpha")
export const labels = pgTable(
  'labels',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(), // e.g. "weekly-shop"
    color: text('color').notNull().default('#6366f1'), // hex color for chip
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('user_label_name_idx').on(table.userId, table.name),
  ]
);

// Many-to-many: notes ↔ labels
export const noteLabels = pgTable(
  'note_labels',
  {
    noteId: uuid('note_id')
      .references(() => notes.id, { onDelete: 'cascade' })
      .notNull(),
    labelId: uuid('label_id')
      .references(() => labels.id, { onDelete: 'cascade' })
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.noteId, table.labelId] }),
  ]
);

// Item sharing: owner grants read or edit access to other users
export const noteShares = pgTable(
  'note_shares',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    noteId: uuid('note_id')
      .references(() => notes.id, { onDelete: 'cascade' })
      .notNull(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    sharedByUserId: uuid('shared_by_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    accessLevel: text('access_level').notNull().default('read'), // 'read' | 'edit'
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('note_shares_note_user_idx').on(table.noteId, table.userId),
    index('note_shares_user_id_idx').on(table.userId),
  ]
);

// ─── Types ───────────────────────────────────────────────────────────────────

export type User = InferSelectModel<typeof users>;
export type NewUser = InferInsertModel<typeof users>;

export type Category = InferSelectModel<typeof categories>;
export type NewCategory = InferInsertModel<typeof categories>;

export type Note = InferSelectModel<typeof notes>;
export type NewNote = InferInsertModel<typeof notes>;

export type Label = InferSelectModel<typeof labels>;
export type NewLabel = InferInsertModel<typeof labels>;

export type NoteLabel = InferSelectModel<typeof noteLabels>;

export type NoteShare = InferSelectModel<typeof noteShares>;
export type NewNoteShare = InferInsertModel<typeof noteShares>;
export type ShareAccessLevel = 'read' | 'edit';

export const DEFAULT_CATEGORIES = [
  { name: 'wishlist', emoji: '🛒', sortOrder: 1 },
  { name: 'music', emoji: '🎵', sortOrder: 2 },
  { name: 'place', emoji: '📍', sortOrder: 3 },
  { name: 'todo', emoji: '✅', sortOrder: 4 },
  { name: 'idea', emoji: '💡', sortOrder: 5 },
  { name: 'quote', emoji: '💬', sortOrder: 6 },
  { name: 'misc', emoji: '📝', sortOrder: 99 },
] as const;

// Preset colors for label creation
export const LABEL_COLORS = [
  '#6366f1', // indigo
  '#8b5cf6', // violet
  '#ec4899', // pink
  '#f59e0b', // amber
  '#10b981', // emerald
  '#3b82f6', // blue
  '#ef4444', // red
  '#06b6d4', // cyan
  '#84cc16', // lime
  '#f97316', // orange
] as const;
