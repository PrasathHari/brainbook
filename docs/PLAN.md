# 🧠 BrainBook — Development Plan

> A lightning-fast note capture app that auto-categorises your thoughts so you don't have to.

---

## 1. Product Vision

You open the app → type (or speak) whatever's on your mind → close it. That's it.  
Behind the scenes, AI reads each note and files it into the right category — **wishlist**, **music**, **places**, **to-do**, **ideas**, or anything else that emerges.

### Core Principles
| Principle | What it means |
|---|---|
| **Zero friction** | One text field, one button. No forms, no dropdowns, no folders. |
| **Instant capture** | Note is saved the moment you hit Enter / tap Send. |
| **Smart organisation** | Categorisation happens automatically after save — never blocks the user. |
| **Glanceable review** | A simple feed grouped by category when you want to look back. |

---

## 2. Feature Breakdown

### Phase 1 — MVP (Core Capture + Auto-Categorisation)
| # | Feature | Details |
|---|---------|---------|
| 1.1 | **Quick Capture Input** | Single full-width text input + Send button. Supports multi-line. Keyboard shortcut `Cmd/Ctrl+Enter` to save. |
| 1.2 | **Instant Save** | Note persists to database immediately. No loading spinners blocking input. |
| 1.3 | **AI Auto-Categorisation** | After save, a background job calls Gemini API to classify the note into a category (Wishlist 🛒, Music 🎵, Place 📍, To-Do ✅, Idea 💡, Quote 💬, Misc 📝). |
| 1.4 | **Notes Feed** | Reverse-chronological list of all notes, each showing its auto-assigned category tag. |
| 1.5 | **Filter by Category** | Tap a category chip to filter the feed. |
| 1.6 | **Delete Note** | Swipe or click to delete. |
| 1.7 | **PWA Support** | Installable on phone home screen for instant access — feels like a native app. |

### Phase 2 — Polish & Power Features
| # | Feature | Details |
|---|---------|---------|
| 2.1 | **Search** | Full-text search across all notes. |
| 2.2 | **Edit Note** | Tap a note to edit inline. Re-triggers categorisation if content changes significantly. |
| 2.3 | **Dark Mode** | Auto-detect system preference + manual toggle. |
| 2.4 | **Pinned Notes** | Pin important notes to the top. |
| 2.5 | **Category Override** | User can manually re-assign a category if AI got it wrong. |

### Phase 3 — Future Ideas (Post-Launch)
| # | Feature | Details |
|---|---------|---------|
| 3.1 | **Voice Capture** | Tap mic → speak → auto-transcribe → save + categorise. |
| 3.2 | **Daily Digest** | Morning summary of yesterday's captured notes. |
| 3.3 | **Share / Export** | Share a note or export all notes as JSON/CSV. |
| 3.4 | **Multi-device Sync** | Already handled by cloud DB — just needs auth. |
| 3.5 | **User Authentication** | Google sign-in to make it personal and multi-user ready. |

---

## 3. Tech Stack

```mermaid
flowchart LR
    subgraph Frontend
        A["Next.js 14 (App Router)"]
        B[Tailwind CSS]
        C[PWA - next-pwa]
    end
    subgraph Backend
        D["Next.js API Routes"]
        E["Gemini API (Categorisation)"]
    end
    subgraph Database
        F["Firebase Firestore"]
    end
    subgraph Hosting
        G["Firebase Hosting / Vercel"]
    end

    A --> D
    D --> E
    D --> F
    A --> G
```

| Layer | Choice | Why |
|-------|--------|-----|
| **Framework** | Next.js 14 (App Router) | Full-stack in one project. Server actions for DB writes. Fast. |
| **Styling** | Tailwind CSS | Rapid UI development, no CSS files to manage. |
| **Database** | Firebase Firestore | Serverless, real-time, generous free tier, scales to zero. |
| **AI Categorisation** | Gemini API (gemini-2.0-flash) | Fast, cheap, excellent at classification tasks. |
| **Hosting** | Vercel *or* Firebase Hosting | Both have generous free tiers. Vercel has native Next.js support. |
| **PWA** | next-pwa / Serwist | Makes the app installable on mobile with offline shell. |

> [!TIP]
> **Why Firestore over a traditional DB?**  
> No server to manage, real-time listeners for instant UI updates, excellent free tier (50K reads/day, 20K writes/day), and seamless integration with Firebase Hosting if we go that route.

---

## 4. Architecture & Data Flow

### Capture Flow
```mermaid
sequenceDiagram
    actor User
    participant UI as Next.js Frontend
    participant API as API Route / Server Action
    participant DB as Firestore
    participant AI as Gemini API

    User->>UI: Types note + hits Enter
    UI->>API: POST /api/notes {content}
    API->>DB: Save note (category: "uncategorised")
    DB-->>API: ✅ Saved
    API-->>UI: ✅ Note saved instantly
    UI-->>User: Note appears in feed (with ⏳ tag)
    
    Note over API,AI: Async background job
    API->>AI: Classify this note
    AI-->>API: {category: "wishlist", confidence: 0.95}
    API->>DB: Update note category
    DB-->>UI: Real-time listener fires
    UI-->>User: Category tag updates (⏳ → 🛒 Wishlist)
```

### Data Model (Firestore)

```
notes (collection)
  └── {noteId} (document)
        ├── content: string          // "I should buy AirPods Max"
        ├── category: string         // "wishlist" | "music" | "place" | "todo" | "idea" | "quote" | "misc"
        ├── categoryEmoji: string    // "🛒"
        ├── isPinned: boolean        // false
        ├── createdAt: timestamp     // auto
        └── updatedAt: timestamp     // auto
```

> [!NOTE]
> **No auth in Phase 1.** The MVP is a single-user app. We'll add Firebase Auth in Phase 3 to support multi-user / multi-device.

---

## 5. AI Categorisation Strategy

**Model:** `gemini-2.0-flash` (fast, cheap, great for classification)

**Prompt Design:**
```
You are a note classifier. Given a user's quick note, classify it into 
exactly ONE of these categories:

- wishlist: Things the user wants to buy or acquire
- music: Songs, artists, albums, playlists
- place: Locations, restaurants, travel destinations
- todo: Tasks, reminders, things to do
- idea: Creative ideas, project concepts, shower thoughts
- quote: Memorable quotes, sayings, phrases
- misc: Anything that doesn't fit the above

Respond with JSON: {"category": "...", "emoji": "..."}
```

**Key Decisions:**
- Classification runs **asynchronously** so it never blocks the user
- If AI fails/times out → category defaults to `misc`
- Categories are a fixed set for MVP; user-defined categories can come later
- Confidence threshold: if < 0.5 → fallback to `misc`

---

## 6. UI / UX Wireframe

```
┌─────────────────────────────────────┐
│  🧠 BrainBook              [🌙]    │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │ What's on your mind?     ⏎ │    │
│  └─────────────────────────────┘    │
│                                     │
│  [All] [🛒] [🎵] [📍] [✅] [💡]   │
│                                     │
│  ┌─────────────────────────────┐    │
│  │ 🛒 Buy AirPods Max         │    │
│  │ 2 min ago                   │    │
│  ├─────────────────────────────┤    │
│  │ 🎵 "Bohemian Rhapsody"     │    │
│  │ — Queen                     │    │
│  │ 15 min ago                  │    │
│  ├─────────────────────────────┤    │
│  │ 📍 Check out Pondicherry   │    │
│  │ 1 hour ago                  │    │
│  ├─────────────────────────────┤    │
│  │ ✅ Renew gym membership    │    │
│  │ 3 hours ago                 │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

**UX Priorities:**
- Input field is **always visible at the top** — no navigation needed
- Auto-focus on the input when the app opens
- After saving, input clears and note appears at the top of the feed
- Mobile-first responsive design
- Smooth animations for note appearing and category tag updating

---

## 7. Build Phases & Task Breakdown

### 🔨 Phase 1 — MVP (What we build now)

| Step | Task | Est. |
|------|------|------|
| **1** | **Project Setup** — Init Next.js 14 + Tailwind + TypeScript + ESLint | 10 min |
| **2** | **Firebase Setup** — Create Firebase project, configure Firestore, add SDK | 15 min |
| **3** | **Data Layer** — Firestore CRUD functions (create, read, delete notes) | 20 min |
| **4** | **Capture UI** — Input component with auto-focus, save on Enter/Cmd+Enter | 20 min |
| **5** | **Notes Feed** — Real-time listener, reverse-chronological list with category tags | 25 min |
| **6** | **AI Categorisation** — Gemini API integration, async classification after save | 20 min |
| **7** | **Category Filter** — Chip bar to filter notes by category | 15 min |
| **8** | **Delete Notes** — Swipe/click to delete with confirmation | 10 min |
| **9** | **PWA Setup** — Service worker, manifest, icons, installable | 15 min |
| **10** | **Polish** — Loading states, empty states, error handling, responsive tweaks | 20 min |
| **11** | **Deploy** — Deploy to Vercel (or Firebase Hosting) | 10 min |

> **Total estimated: ~3 hours of build time**

### 🎨 Phase 2 — Polish (Next iteration)
- Search, edit, dark mode, pinned notes, category override

### 🚀 Phase 3 — Power Features (Future)
- Voice capture, daily digest, auth, multi-user, export

---

## 8. Environment & Secrets Needed

| Secret | Purpose | Where to get it |
|--------|---------|-----------------|
| `GOOGLE_AI_API_KEY` | Gemini API for categorisation | [Google AI Studio](https://aistudio.google.com/apikey) |
| `NEXT_PUBLIC_FIREBASE_*` | Firebase config (apiKey, projectId, etc.) | [Firebase Console](https://console.firebase.google.com) |

> [!IMPORTANT]
> Before we start building, you'll need:
> 1. A **Google AI Studio API key** for Gemini
> 2. A **Firebase project** with Firestore enabled
>
> Let me know if you need help setting these up, or if you already have them.

---

## 9. Deployment Strategy

```mermaid
flowchart LR
    A[Local Dev] -->|git push| B[GitHub Repo]
    B -->|auto-deploy| C[Vercel]
    C --> D["brainbook.vercel.app"]
```

- **Vercel** for hosting (free tier, native Next.js support, auto-deploys from GitHub)
- Custom domain can be added later
- Environment variables configured in Vercel dashboard

---

## 10. Open Decisions (Need Your Input)

| # | Question | Options |
|---|----------|---------|
| 1 | **Hosting preference?** | Vercel (recommended, easiest for Next.js) vs Firebase Hosting vs Google Cloud Run |
| 2 | **Do you have a Firebase project already?** | If not, I can guide you through setup |
| 3 | **Do you have a Gemini API key?** | Need one from Google AI Studio |
| 4 | **Any additional categories** you already know you'll want? | Current: Wishlist, Music, Place, To-Do, Idea, Quote, Misc |
| 5 | **Dark mode preference for MVP?** | Include in Phase 1 or defer to Phase 2? |
