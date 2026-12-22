# 🧠 BrainBook — Final Technical Specification

> **Version:** 1.0 · **Last Updated:** 2026-11-13

---

## 1. Product Summary

A zero-friction note capture app. You open it, dump whatever's on your mind, and close it. AI auto-categorises every note in the background. Categories grow organically — AI suggests new ones, you confirm or create your own.

---

## 2. Finalized Tech Stack

| Layer | Technology | Notes |
|-------|-----------|-------|
| **Framework** | Next.js 14 (App Router) | TypeScript, React Server Components |
| **Styling** | Tailwind CSS 3 | Dark mode via `class` strategy |
| **ORM** | Drizzle ORM | Edge-compatible, lightweight, SQL-like |
| **Database** | PostgreSQL (Supabase) | Managed, free tier: 500MB, 2 projects |
| **Auth** | Supabase Auth | Google OAuth sign-in |
| **AI** | Gemini API (`gemini-2.0-flash`) | Async note classification |
| **Hosting** | Cloudflare Pages | `@cloudflare/next-on-pages`, edge runtime |
| **PWA** | Serwist (or `@ducanh2912/next-pwa`) | Installable, offline shell |

---

## 3. Architecture

```mermaid
flowchart TD
    subgraph Client["Browser / PWA"]
        UI["Next.js Frontend (RSC + Client Components)"]
    end

    subgraph CF["Cloudflare Pages (Edge)"]
        SA["Server Actions"]
        API["API Route: /api/categorise"]
    end

    subgraph Supabase
        AUTH["Supabase Auth (Google OAuth)"]
        DB["PostgreSQL"]
    end

    subgraph Google
        GEMINI["Gemini 2.0 Flash"]
    end

    UI -->|Server Actions| SA
    SA -->|Drizzle ORM| DB
    SA -->|After save, fire & forget| API
    API -->|Classify note| GEMINI
    GEMINI -->|category + emoji| API
    API -->|Update note| DB
    UI -->|Sign in| AUTH
    AUTH -->|JWT session| UI
```

### Request Flow — Capturing a Note

```mermaid
sequenceDiagram
    actor U as User
    participant UI as Frontend
    participant SA as Server Action
    participant DB as Supabase Postgres
    participant API as /api/categorise
    participant AI as Gemini API

    U->>UI: Types note, hits Enter
    UI->>SA: createNote(content)
    SA->>SA: Validate + get userId from session
    SA->>DB: INSERT note (category = 'uncategorised')
    DB-->>SA: noteId
    SA-->>UI: ✅ Note saved
    UI-->>U: Note appears in feed with ⏳

    SA-)API: POST /api/categorise {noteId, content}
    Note right of SA: Non-blocking (fire & forget)

    API->>AI: Classify: "Buy AirPods Max"
    AI-->>API: {"category": "wishlist", "emoji": "🛒", "suggestNew": false}
    API->>DB: UPDATE note SET category, emoji
    
    Note over UI,DB: Client re-fetches or uses polling/revalidation
    UI-->>U: Tag updates: ⏳ → 🛒 Wishlist
```

---

## 4. Database Schema

### ERD

```mermaid
erDiagram
    users ||--o{ notes : creates
    users ||--o{ categories : creates
    categories ||--o{ notes : tagged_with

    users {
        uuid id PK
        text email
        text display_name
        timestamptz created_at
    }

    categories {
        uuid id PK
        uuid user_id FK
        text name "unique per user"
        text emoji
        boolean is_default "seeded defaults = true"
        int sort_order
        timestamptz created_at
    }

    notes {
        uuid id PK
        uuid user_id FK
        uuid category_id FK "nullable until classified"
        text content
        boolean is_pinned "default false"
        text ai_status "pending | done | failed"
        text suggested_category "AI suggestion before confirm"
        timestamptz created_at
        timestamptz updated_at
    }
```

### Drizzle Schema Definition

```typescript
// src/db/schema.ts
import { pgTable, uuid, text, boolean, integer, timestamp } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const categories = pgTable('categories', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),                // e.g. "wishlist"
  emoji: text('emoji').notNull(),              // e.g. "🛒"
  isDefault: boolean('is_default').default(false).notNull(),
  sortOrder: integer('sort_order').default(0).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
// Add unique constraint on (userId, name) via migration or Drizzle index

export const notes = pgTable('notes', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  categoryId: uuid('category_id').references(() => categories.id, { onDelete: 'set null' }),
  content: text('content').notNull(),
  isPinned: boolean('is_pinned').default(false).notNull(),
  aiStatus: text('ai_status').notNull().default('pending'), // 'pending' | 'done' | 'failed'
  suggestedCategory: text('suggested_category'),            // AI suggestion name (if new)
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
```

### Default Category Seeds

```typescript
const DEFAULT_CATEGORIES = [
  { name: 'wishlist',  emoji: '🛒', sortOrder: 1 },
  { name: 'music',     emoji: '🎵', sortOrder: 2 },
  { name: 'place',     emoji: '📍', sortOrder: 3 },
  { name: 'todo',      emoji: '✅', sortOrder: 4 },
  { name: 'idea',      emoji: '💡', sortOrder: 5 },
  { name: 'quote',     emoji: '💬', sortOrder: 6 },
  { name: 'misc',      emoji: '📝', sortOrder: 99 },
];
```

> [!IMPORTANT]
> Default categories are seeded per-user on first sign-in. Each user has their own category set they can expand.

---

## 5. Authentication Flow

```mermaid
sequenceDiagram
    actor U as User
    participant UI as Frontend
    participant SB as Supabase Auth
    participant DB as Postgres

    U->>UI: Click "Sign in with Google"
    UI->>SB: supabase.auth.signInWithOAuth({ provider: 'google' })
    SB-->>UI: Redirect to Google consent
    U->>SB: Grants consent
    SB-->>UI: Redirect back with session
    UI->>UI: Check if user exists in 'users' table
    alt New user
        UI->>DB: INSERT into users + seed default categories
    end
    UI-->>U: Authenticated, show capture screen
```

**Implementation Details:**
- Use `@supabase/ssr` for cookie-based sessions on edge runtime
- Middleware (`middleware.ts`) protects all routes except `/login`
- Session refresh handled automatically by Supabase client
- Supabase project settings → Auth → Providers → Enable Google

---

## 6. AI Categorisation — Full Spec

### Endpoint

```
POST /api/categorise
Body: { noteId: string, content: string, userId: string }
```

### Gemini Prompt

```typescript
const SYSTEM_PROMPT = `You are a note classifier for a quick-capture app called BrainBook.

Given a user's note and their list of existing categories, classify the note into the BEST matching category.

RULES:
1. If the note clearly fits an existing category, return that category name.
2. If the note does NOT fit any existing category well, suggest a NEW category name + emoji.
3. Always return valid JSON. No markdown, no explanation.
4. Category names must be lowercase, single-word or hyphenated (e.g. "book-recommendation").

EXISTING CATEGORIES (with emoji):
{{CATEGORIES}}

USER NOTE:
"{{NOTE_CONTENT}}"

Respond with exactly this JSON format:
{
  "category": "category-name",
  "emoji": "🔥",
  "isNew": false
}

If suggesting a new category, set "isNew": true.`;
```

### Classification Logic

```mermaid
flowchart TD
    A[Note saved] --> B[Call Gemini API]
    B -->|Success| C{isNew?}
    C -->|No| D[Find category by name]
    D --> E[Update note.categoryId + aiStatus='done']
    C -->|Yes| F[Store in note.suggestedCategory]
    F --> G[Set aiStatus='done']
    G --> H[UI shows suggestion badge]
    H --> I{User action}
    I -->|Accept| J[Create new category + assign to note]
    I -->|Reject| K[User picks existing category manually]
    B -->|Failure/Timeout| L[Set aiStatus='failed', categoryId=misc]
```

### Edge Cases
| Scenario | Handling |
|----------|----------|
| Gemini API down | Set `aiStatus = 'failed'`, assign to `misc` |
| Gemini returns invalid JSON | Retry once, then fallback to `misc` |
| Gemini suggests category that already exists | Match to existing (case-insensitive) |
| Very short note (< 3 chars) | Skip classification, assign to `misc` |
| Note edited by user | Re-trigger classification only if content changed |

---

## 7. Server Actions Contract

```typescript
// src/actions/notes.ts

/** Create a new note and trigger async categorisation */
export async function createNote(content: string): Promise<{ noteId: string }>;

/** Delete a note by ID (must belong to current user) */
export async function deleteNote(noteId: string): Promise<void>;

/** Edit a note's content. Re-triggers categorisation if content changed. */
export async function updateNote(noteId: string, content: string): Promise<void>;

/** Toggle pin status */
export async function togglePin(noteId: string): Promise<void>;

/** Manually assign a category (override AI) */
export async function assignCategory(noteId: string, categoryId: string): Promise<void>;

/** Accept AI-suggested new category: creates category + assigns note */
export async function acceptSuggestedCategory(noteId: string): Promise<void>;

/** Dismiss AI-suggested category: user picks manually or falls back to misc */
export async function dismissSuggestedCategory(noteId: string): Promise<void>;
```

```typescript
// src/actions/categories.ts

/** Get all categories for current user */
export async function getCategories(): Promise<Category[]>;

/** Create a custom category */
export async function createCategory(name: string, emoji: string): Promise<Category>;

/** Delete a custom category (notes reassigned to misc) */
export async function deleteCategory(categoryId: string): Promise<void>;

/** Reorder categories */
export async function reorderCategories(orderedIds: string[]): Promise<void>;
```

---

## 8. UI Component Tree

```
app/
├── layout.tsx                    # Root layout, dark mode provider, font
├── login/
│   └── page.tsx                  # Google sign-in button
├── (authenticated)/
│   ├── layout.tsx                # Auth guard, Supabase session provider
│   └── page.tsx                  # Main app (capture + feed)
│
components/
├── CaptureInput.tsx              # Auto-focused textarea + submit
│   └── Props: onSubmit(content)
├── NotesFeed.tsx                 # List of NoteCards, handles empty state
│   └── Props: notes[], activeFilter
├── NoteCard.tsx                  # Single note display
│   └── Props: note, onDelete, onPin, onAssignCategory
│   └── Shows: content, category tag, timestamp, pin icon, delete btn
│   └── Conditional: suggestion badge if suggestedCategory exists
├── CategoryFilter.tsx            # Horizontal chip bar
│   └── Props: categories[], activeFilter, onFilter
├── SuggestedCategoryBanner.tsx   # "AI suggests 'book-recommendation 📚' — Accept / Dismiss"
├── DarkModeToggle.tsx            # Sun/moon icon toggle
├── UserMenu.tsx                  # Avatar + sign out
└── EmptyState.tsx                # Shown when no notes exist
```

### Page Layout (Visual)

```
┌──────────────────────────────────────────┐
│  🧠 BrainBook        [👤 Menu]  [🌙/☀️] │
├──────────────────────────────────────────┤
│                                          │
│  ┌──────────────────────────────────┐    │
│  │ What's on your mind?          ⏎  │    │
│  │                                  │    │
│  └──────────────────────────────────┘    │
│                                          │
│  [All] [🛒 Wishlist] [🎵 Music] ...     │
│                                          │
│  ┌──────────────────────────────────┐    │
│  │ 💡 NEW CATEGORY SUGGESTED        │    │
│  │ AI thinks "book-rec 📚" fits     │    │
│  │ your note. [Accept] [Dismiss]    │    │
│  └──────────────────────────────────┘    │
│                                          │
│  ┌──────────────────────────────────┐    │
│  │ 📌 🛒 Buy AirPods Max            │    │
│  │    2 min ago                      │    │
│  ├──────────────────────────────────┤    │
│  │ 🎵 "Bohemian Rhapsody" — Queen   │    │
│  │    15 min ago                     │    │
│  ├──────────────────────────────────┤    │
│  │ ⏳ Just typed something new...    │    │
│  │    Just now (classifying...)      │    │
│  └──────────────────────────────────┘    │
│                                          │
└──────────────────────────────────────────┘
```

---

## 9. Dark Mode

- **Strategy:** Tailwind `class` strategy (toggle a `dark` class on `<html>`)
- **Persistence:** `localStorage` key `brainbook-theme`
- **Default:** Follow system preference via `prefers-color-scheme`
- **Toggle:** Sun/moon icon in the header

```typescript
// Simplified logic
const theme = localStorage.getItem('brainbook-theme') 
  ?? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
document.documentElement.classList.toggle('dark', theme === 'dark');
```

---

## 10. PWA Configuration

| Property | Value |
|----------|-------|
| **Name** | BrainBook |
| **Short Name** | BrainBook |
| **Theme Color** | `#1e293b` (slate-800) |
| **Background Color** | `#0f172a` (slate-900) |
| **Display** | `standalone` |
| **Start URL** | `/` |
| **Scope** | `/` |
| **Icons** | 192×192, 512×512 (PNG + maskable) |

**Offline Strategy:**
- Cache the app shell (HTML, JS, CSS) via service worker
- Notes require network — show "You're offline" banner if no connection
- Stretch goal: queue notes in IndexedDB and sync when back online

---

## 11. Environment Variables

```bash
# .env.local

# Supabase
NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SUPABASE_SECRET_KEY=sb_secret_...       # Server-side only, for admin ops

# Database (Supabase Postgres direct connection)
DATABASE_URL=postgresql://postgres:[password]@db.[project-ref].supabase.co:5432/postgres

# Gemini API
GOOGLE_AI_API_KEY=AIza...

# App
NEXT_PUBLIC_APP_URL=https://brainbook.pages.dev
```

> [!CAUTION]
> `SUPABASE_SECRET_KEY` must **never** be exposed to the client. Only use in server actions and API routes. Prefix client-safe vars with `NEXT_PUBLIC_`.

---

## 12. Project Structure

```
brainbook/
├── src/
│   ├── app/
│   │   ├── layout.tsx                # Root layout
│   │   ├── login/
│   │   │   └── page.tsx
│   │   ├── auth/
│   │   │   └── callback/
│   │   │       └── route.ts          # Supabase OAuth callback handler
│   │   ├── (authenticated)/
│   │   │   ├── layout.tsx            # Auth-guarded layout
│   │   │   └── page.tsx              # Main capture + feed page
│   │   └── api/
│   │       └── categorise/
│   │           └── route.ts          # Gemini classification endpoint
│   ├── actions/
│   │   ├── notes.ts
│   │   └── categories.ts
│   ├── components/
│   │   ├── CaptureInput.tsx
│   │   ├── NotesFeed.tsx
│   │   ├── NoteCard.tsx
│   │   ├── CategoryFilter.tsx
│   │   ├── SuggestedCategoryBanner.tsx
│   │   ├── DarkModeToggle.tsx
│   │   ├── UserMenu.tsx
│   │   └── EmptyState.tsx
│   ├── db/
│   │   ├── index.ts                  # Drizzle client init
│   │   ├── schema.ts                 # Table definitions
│   │   └── seed.ts                   # Default category seeder
│   ├── lib/
│   │   ├── supabase/
│   │   │   ├── client.ts             # Browser Supabase client
│   │   │   ├── server.ts             # Server Supabase client (cookies)
│   │   │   └── middleware.ts         # Session refresh helper
│   │   ├── gemini.ts                 # Gemini API wrapper
│   │   └── utils.ts                  # Shared helpers
│   └── middleware.ts                 # Auth redirect middleware
├── drizzle/
│   └── migrations/                   # Generated migration SQL files
├── public/
│   ├── icons/                        # PWA icons
│   └── manifest.json
├── drizzle.config.ts
├── tailwind.config.ts
├── next.config.mjs                   # Cloudflare Pages adapter config
├── wrangler.toml                     # Cloudflare config
├── .env.local
├── package.json
└── tsconfig.json
```

---

## 13. Build Steps (Your Coding Sequence)

### Step 1 — Project Scaffolding
```bash
npx create-next-app@latest brainbook --typescript --tailwind --eslint --app --src-dir --import-alias "@/*"
cd brainbook
npm install drizzle-orm postgres @supabase/ssr @supabase/supabase-js @google/generative-ai
npm install -D drizzle-kit @cloudflare/next-on-pages wrangler
```

### Step 2 — Database & ORM Setup
1. Create Supabase project → get connection string + keys
2. Write `src/db/schema.ts` (schema from §4 above)
3. Configure `drizzle.config.ts` pointing to `DATABASE_URL`
4. Run `npx drizzle-kit generate` → `npx drizzle-kit migrate`
5. Write seed script for default categories

### Step 3 — Authentication
1. Enable Google provider in Supabase dashboard
2. Set up `src/lib/supabase/client.ts` and `server.ts` using `@supabase/ssr`
3. Create `src/middleware.ts` — refresh session, redirect unauthenticated to `/login`
4. Build `/login` page with Google sign-in button
5. Create `/auth/callback/route.ts` for OAuth code exchange
6. On first sign-in: insert user record + seed their default categories

### Step 4 — Core Data Layer (Server Actions)
1. Implement `createNote` — insert note, then fire categorisation (non-blocking)
2. Implement `deleteNote`, `updateNote`, `togglePin`
3. Implement `getCategories`, `createCategory`
4. Implement `assignCategory`, `acceptSuggestedCategory`, `dismissSuggestedCategory`

### Step 5 — AI Categorisation
1. Write `src/lib/gemini.ts` — initialise Gemini client
2. Build `/api/categorise/route.ts`:
   - Receives `{ noteId, content, userId }`
   - Fetches user's categories from DB
   - Builds prompt with category list
   - Calls Gemini, parses JSON response
   - If `isNew` → store in `suggestedCategory` field
   - If existing → update `categoryId`
   - Handle errors → fallback to `misc`

### Step 6 — UI Components
1. `CaptureInput` — auto-focused textarea, Cmd+Enter to submit
2. `NotesFeed` — fetch notes via server component, pass to client list
3. `NoteCard` — display content, category chip, time ago, pin/delete actions
4. `CategoryFilter` — horizontal scroll chips, highlight active
5. `SuggestedCategoryBanner` — accept/dismiss new category suggestions
6. `DarkModeToggle` — theme toggle with localStorage persistence
7. `UserMenu` — avatar dropdown, sign out
8. `EmptyState` — friendly illustration + prompt

### Step 7 — Dark Mode
1. Set Tailwind config: `darkMode: 'class'`
2. Add dark variants to all components
3. Wire `DarkModeToggle` to toggle `dark` class on `<html>`

### Step 8 — PWA
1. Add `public/manifest.json` with app metadata
2. Configure service worker (Serwist or `@ducanh2912/next-pwa`)
3. Generate icons (192×192, 512×512)
4. Test install prompt on mobile

### Step 9 — Cloudflare Deployment
1. Configure `wrangler.toml`
2. Update `next.config.mjs` for `@cloudflare/next-on-pages`
3. Add build command: `npx @cloudflare/next-on-pages`
4. Connect GitHub repo to Cloudflare Pages dashboard
5. Set environment variables in Cloudflare dashboard
6. Deploy and test

### Step 10 — Polish
1. Loading skeletons for notes feed
2. Optimistic UI for note creation (show immediately, update category later)
3. Toast notifications for actions (deleted, pinned, category assigned)
4. Error boundaries and fallback UI
5. Responsive testing (mobile, tablet, desktop)
6. Lighthouse audit (performance, accessibility, PWA score)

---

## 14. Key Dependencies

```json
{
  "dependencies": {
    "next": "^14.x",
    "react": "^18.x",
    "react-dom": "^18.x",
    "drizzle-orm": "^0.35.x",
    "postgres": "^3.x",
    "@supabase/supabase-js": "^2.x",
    "@supabase/ssr": "^0.5.x",
    "@google/generative-ai": "^0.21.x",
    "tailwindcss": "^3.x"
  },
  "devDependencies": {
    "drizzle-kit": "^0.28.x",
    "@cloudflare/next-on-pages": "^1.x",
    "wrangler": "^3.x",
    "typescript": "^5.x",
    "@types/react": "^18.x"
  }
}
```

> [!NOTE]
> Pin exact versions when you install. The versions above are indicative — use the latest stable at the time of coding.

---

## 15. Non-Functional Requirements

| Aspect | Target |
|--------|--------|
| **Time to interactive** | < 2s on 3G |
| **Note save latency** | < 300ms (perceived) |
| **AI classification latency** | < 3s (background, non-blocking) |
| **Lighthouse Performance** | > 90 |
| **Lighthouse Accessibility** | > 95 |
| **Lighthouse PWA** | ✅ Installable |
| **Mobile viewport** | 320px minimum |
| **Browser support** | Chrome, Safari, Firefox (latest 2 versions) |
