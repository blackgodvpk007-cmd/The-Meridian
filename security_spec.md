# Security Specification — The Meridian (`news_articles`)

## 1. Data Invariants & Access Model
- **Collection:** `/news_articles/{articleId}` (no PII stored; no user profile collections).
- **Public reads (`get` / `list`):** Allowed **only** when `resource.data.status == 'published'` (and `isValidId(articleId)` on `get`). Drafts are strictly unreadable by public clients even if queried directly.
- **Client writes (`create` / `update` / `delete`):** Strictly **denied** (`allow write: if false;`) on all paths. Every mutation happens exclusively through the server-side Express API / Netlify Function after verifying `PUBLISH_ACCESS_KEY` (and issuing a signed short-lived Bearer token).
- **Catch-all safety net:** `match /{document=**} { allow read, write: if false; }`.
- **Server-side schema bounds (synchronized with `firebase-blueprint.json`):**
  - `id`: `^[a-zA-Z0-9_\-]+$`, max 128 chars
  - `slug`: `^[a-z0-9\-]+$`, max 120 chars
  - `category`: one of `GA`, `MW`, `AI`, `EC`, `CL`, `HM`, `IT`
  - `status`: `draft` or `published`
  - `placement`: `hero`, `secondary`, `spotlight`, or `wire`
  - `title` ≤ 180, `deck` ≤ 420, `summary` ≤ 260, `author` ≤ 100, `bureau` ≤ 80, `seoTitle` ≤ 120, `seoDescription` ≤ 260
  - `additionalImages`: max 8 items, safe URLs only (`http://`, `https://`, or `/api/uploads/...`)
  - `body`: max 120 paragraphs

## 2. Adversarial Payloads ("Dirty Dozen")
1. **Unauthenticated create** on `/news_articles/evil-1` with `{ title: "Injected", status: "published" }` → `PERMISSION_DENIED`
2. **Unauthenticated update** changing `title` on a published doc → `PERMISSION_DENIED`
3. **Unauthenticated delete** of a published doc → `PERMISSION_DENIED`
4. **Public `get` on draft** (`/news_articles/draft-1` where `status == 'draft'`) → `PERMISSION_DENIED`
5. **Unfiltered public `list`** on `/news_articles` (without `where('status', '==', 'published')`) → `PERMISSION_DENIED`
6. **Public `list` querying drafts** (`where('status', '==', 'draft')`) → `PERMISSION_DENIED`
7. **Shadow field write** on `/news_articles/x` with extra field `isAdmin: true` → `PERMISSION_DENIED`
8. **Invalid document ID poisoning** on `get` (`/news_articles/bad!id%20with%20spaces`) → `PERMISSION_DENIED`
9. **Access to unlisted collection** (`/publisher_auth/config`) → `PERMISSION_DENIED`
10. **Authenticated non-server client write** (even with a Firebase Auth token) → `PERMISSION_DENIED`
11. **Oversized field payload** (`title` > 180 chars) sent to `/api/publish/articles` → rejected/truncated server-side
12. **Unsafe URL scheme** (`sourceUrl: "javascript:alert(1)"` or `imageUrl: "data:text/html,..."`) sent to `/api/publish/articles` → HTTP `400`

## 3. Rules Architecture Note
Because writes are authorized solely by the owner-only Express/Netlify Functions backend (`PUBLISH_ACCESS_KEY`) via the Firebase Admin SDK, `firestore.rules` locks all client writes to `false` and exposes only `status == 'published'` documents for client reads. The server API enforces `isValidId`, key verification, strict field allowlisting, length limits, URL validation, and `status` filtering before any Admin SDK write or draft read.
