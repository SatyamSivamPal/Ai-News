# AI News Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A local, futuristic 3D dashboard showing the latest AI and tech news ranked by the user's taste, in seven categories: the last 48 hours, or 7 days for DSA & System Design.

**Architecture:** One Node process fetches sources, stores raw stories in SQLite and serves an API and a React page on `127.0.0.1:4310`. The pipeline is a pure function run when the page asks for news, so taste changes apply at once.

**Tech Stack:** Node 26 (runs `.ts` directly, built-in `node:sqlite`), TypeScript 7, Fastify 5, fast-xml-parser 5, React 19, Vite 8, Three.js with React Three Fiber 9 and drei 10, Vitest 5, Playwright 1.66 using installed Edge (`channel: 'msedge'`).

**Spec:** `docs/superpowers/specs/2026-12-19-ai-news-dashboard-design.md`

## Global Constraints

- Server listens on `127.0.0.1` only, port `4310`.
- Only stories published in the last 48 hours appear, except category `systems`, which shows the last 7 days. Saved stories are exempt.
- At most 8 stories per category. Raw stories older than 14 days are deleted; saves and hides are kept.
- Refresh on startup, then every 3 hours. One refresh at a time.
- Requests to sources carry `User-Agent: news-dashboard/0.1` and no personal details.
- Feed text is untrusted: render as text, never as HTML. Accept only `http:` and `https:` links.
- No AI calls, no Twitter/X source and no Reddit source.
- TypeScript uses erasable syntax only (no enums or parameter properties), and imports include `.ts`.
- Time always comes from an injected `now`, never from `Date.now()` inside logic.
- Automated tests never use the internet.

## Review Focus

1. Stories that differ only by a version ("GPT-5.1 released", "GPT-5.2 released") must stay separate. Task 3.
2. Blocking "crypto" must not block "cryptography". Task 4.
3. A hidden story must stay hidden when another source republishes it. Task 5.
4. The PC waking after a long sleep, or with no internet, must refresh soon, not 3 hours later. Task 7.
5. Opening the same story many times must not keep raising its taste score. Task 6.

## File Structure

```
shared/types.ts            types used by server and page
server/config.ts           categories, keywords, source list, constants
server/sources/            http, rss, hackernews, github, anthropic, index
server/pipeline/           clean, dedupe, classify, rank, index
server/store.ts            SQLite
server/refresh.ts          refresher and scheduler
server/api.ts, main.ts     HTTP routes, startup
web/src/                   page
scripts/                   source check, Windows startup
tests/                     mirrors the above, plus fixtures/ and e2e/
```

---

## Phase 1: News with a list view

### Task 1: Project setup and shared types

**Files:** Create `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `.gitattributes`, `shared/types.ts`, `server/config.ts`. Test: `tests/config.test.ts`

**Interfaces:** Produces:

```ts
type CategoryId = 'models' | 'coding' | 'research' | 'robotics' | 'hardware' | 'startups' | 'systems'
interface RawStory { sourceId: string; title: string; url: string; publishedAt: number; description?: string; popularity?: number }
interface StoredStory extends RawStory { id: string }
interface Story { id: string; memberIds: string[]; title: string; url: string; sourceId: string; sourceName: string; publishedAt: number; description: string | null; category: CategoryId; keywords: string[]; otherSources: number; score: number }
type Taste = Record<string, number>   // keys: 'source:x', 'category:x', 'keyword:x'
interface Settings { favourites: string[]; blocked: string[]; disabledSources: string[]; reducedEffects: boolean | null }
interface SourceConfig { id: string; name: string; home: CategoryId | null; bonus: 0 | 2 | 3 }
// server/config.ts: CATEGORIES: {id, name, keywords: string[], windowMs: number}[], SOURCES: SourceConfig[], DEFAULT_SETTINGS, PRACTICAL_KEYWORDS, WINDOW_MS, MAX_WINDOW_MS, RETENTION_MS, REFRESH_MS
```

Values to pin:
- Category names and order: AI Models, Coding Tools & Agents, Research, Robotics, Chips & Hardware, Startups & Funding, DSA & System Design (`systems`).
- Favourites: OpenAI, Anthropic, Google DeepMind, Meta AI, NVIDIA, Hugging Face.
- Blocked: crypto, cryptocurrency, bitcoin, ethereum, blockchain, nft, memecoin, web3, election, midterms, senate, congress, republican, democrat, white house, celebrity, gossip, red carpet.
- Practical: release, launch, open source, open-source, weights, sdk, api, github, code, tool, framework.

| Source id | Home | Bonus |
|---|---|---|
| hackernews, ars, tomshardware | none | 0 |
| openai, deepmind, googleai, anthropic | models | 3 |
| huggingface, github | coding | 3 |
| meta-engineering | coding | 2 |
| nvidia | hardware | 3 |
| arxiv-ai | research | 3 |
| arxiv-ro, ieee-robotics, robot-report | robotics | 3 |
| techcrunch-ai, verge-ai | models | 2 |
| techcrunch-venture | startups | 3 |
| infoq, bytebytego | systems | 3 |
| cloudflare, netflix, github-engineering, aws-architecture, lobsters-distributed, lobsters-compsci, devto-dsa, devto-systemdesign, arxiv-ds | systems | 2 |
| quanta | none | 0 |

`systems` keywords must include: algorithm, data structure, leetcode, dynamic programming, hash table, binary tree, coding interview, system design, distributed system, scalability, architecture, load balancing, caching, sharding, database, consensus, microservice.

- [ ] **Step 1:** Add scripts: `dev`, `build` (Vite to `dist/`), `start` (`node server/main.ts`), `test` (`vitest run`), `typecheck` (`tsc --noEmit`), `test:e2e`, `check:sources`. Install the stack above. Add `test-results/` and `playwright-report/` to `.gitignore`.
- [ ] **Step 2:** Write failing tests: seven categories in the order above, each with at least 10 lowercase keywords; source ids are unique; `WINDOW_MS === 172_800_000`; `MAX_WINDOW_MS === 604_800_000`; `windowMs` is `MAX_WINDOW_MS` for `systems` and `WINDOW_MS` for every other category.
- [ ] **Step 3:** Write the config and types. Run `npm test` and `npm run typecheck`. Expected: both pass.
- [ ] **Step 4:** Commit: `set up project, shared types and news config`

### Task 2: Sources

**Files:** Create `server/sources/{http,rss,hackernews,github,anthropic,index}.ts`, `scripts/check-sources.ts`, `tests/fixtures/*`. Test: `tests/sources/*.test.ts`

**Interfaces:** Produces:

```ts
interface Source { id: string; fetch(ctx: { since: number; now: number; http: Http }): Promise<RawStory[]> }
type Http = (url: string) => Promise<string>
function createHttp(opts?: { fetchImpl?: typeof fetch; timeoutMs?: number; maxBytes?: number }): Http
function rssSource(id: string, url: string): Source
const ALL_SOURCES: Source[]   // ids match config SOURCES
```

Feed addresses (tested 2026-12-19):

| id | URL |
|---|---|
| openai | `https://openai.com/news/rss.xml` |
| deepmind | `https://deepmind.google/blog/rss.xml` |
| googleai | `https://blog.google/technology/ai/rss/` |
| huggingface | `https://huggingface.co/blog/feed.xml` |
| nvidia | `https://blogs.nvidia.com/feed/` |
| meta-engineering | `https://engineering.fb.com/feed/` |
| arxiv-ai / arxiv-ro | `https://rss.arxiv.org/rss/cs.AI` / `cs.RO` |
| techcrunch-ai | `https://techcrunch.com/category/artificial-intelligence/feed/` |
| techcrunch-venture | `https://techcrunch.com/category/venture/feed/` |
| verge-ai | `https://www.theverge.com/rss/ai-artificial-intelligence/index.xml` |
| ars | `https://feeds.arstechnica.com/arstechnica/technology-lab` |
| tomshardware | `https://www.tomshardware.com/feeds/all` |
| ieee-robotics | `https://spectrum.ieee.org/feeds/topic/robotics.rss` |
| robot-report | `https://www.therobotreport.com/feed/` |
| infoq | `https://feed.infoq.com/architecture-design/` |
| bytebytego | `https://blog.bytebytego.com/feed` |
| cloudflare | `https://blog.cloudflare.com/rss/` |
| netflix | `https://netflixtechblog.com/feed` |
| github-engineering | `https://github.blog/engineering/feed/` |
| aws-architecture | `https://aws.amazon.com/blogs/architecture/feed/` |
| lobsters-distributed / lobsters-compsci | `https://lobste.rs/t/distributed.rss` / `https://lobste.rs/t/compsci.rss` |
| devto-dsa / devto-systemdesign | `https://dev.to/feed/tag/dsa` / `https://dev.to/feed/tag/systemdesign` |
| arxiv-ds | `https://rss.arxiv.org/rss/cs.DS` |
| quanta | `https://www.quantamagazine.org/feed/` |

- [ ] **Step 1:** Save small trimmed fixtures: RSS, Atom, empty RSS, Hacker News JSON, GitHub JSON, Anthropic news HTML.
- [ ] **Step 2:** Write failing tests:
  - RSS and Atom both give title, absolute link, date in ms and description; a feed with one item works; an empty feed gives `[]`.
  - Items with a missing or unreadable date are dropped.
  - A date up to 24 hours ahead becomes `now`; further ahead is dropped.
  - Non-`http(s)` links are dropped. Malformed XML rejects.
  - Hacker News: `points` becomes popularity; a post without a link uses `https://news.ycombinator.com/item?id=<objectID>`; a title containing `(2019)` is dropped when the current year is 2026. The same title rule applies to Lobsters.
  - GitHub: `created_at` is the date, stars are popularity, title is `owner/name`.
  - Anthropic: "Dec 10, 2026" becomes 12:00 UTC that day; relative links become absolute; each article appears once.
  - `createHttp`: sends the User-Agent, retries once on a network error or 5xx, does not retry 4xx, and rejects after 15 seconds or over 10 MB.
- [ ] **Step 3:** Implement.
  - Hacker News: `https://hn.algolia.com/api/v1/search_by_date?tags=story&hitsPerPage=200&numericFilters=created_at_i>{since},points>=20`
  - GitHub: one search each for `topic:llm` and `topic:ai-agents`, with `created:>={date} stars:>=5`, sorted by stars, 20 results. `{date}` is always `now - WINDOW_MS`, even when `since` is earlier; otherwise week-old repositories would crowd out new ones.
  - Anthropic: use `fast-xml-parser`'s HTML options or a small tolerant matcher keyed on `<article>`, `<time>`, `/news/` links and `<h3>`, never on generated class names.
- [ ] **Step 4:** `check:sources` fetches all sources, 4 at a time, and prints id, count, newest date or error. Run it. Expected: every source reports a count without an error; arXiv may report 0 at weekends.
- [ ] **Step 5:** Run tests. Commit: `add news sources`

### Task 3: Clean and merge

**Files:** Create `server/pipeline/{clean,dedupe}.ts`. Test: `tests/pipeline/{clean,dedupe}.test.ts`

**Interfaces:** Produces:

```ts
function plainText(html: string | undefined, maxLength?: number): string | null   // default 220
function canonicalUrl(url: string): string
function storyId(url: string): string        // first 16 hex characters of SHA-256 of canonicalUrl
interface StoryGroup { lead: StoredStory; members: StoredStory[] }
function groupStories(stories: StoredStory[]): StoryGroup[]
```

- [ ] **Step 1:** Write failing tests:

```ts
expect(plainText('<p>A &amp; B</p><script>x()</script>')).toBe('A & B')
expect(plainText('  ')).toBeNull()
expect(canonicalUrl('https://www.x.com/a/?utm_source=t&id=2#top')).toBe('https://x.com/a?id=2')
// grouping by title
same('OpenAI releases new coding model', 'OpenAI releases a new coding model')     // 1 group
separate('GPT-5.1 released by OpenAI', 'GPT-5.2 released by OpenAI')               // 2 groups
separate('Robot learns to walk', 'Chip maker raises funding')                      // 2 groups
```

  Also: long text is cut at a word boundary and ends with `…`; the earliest member leads; the lead uses its own description, or else the first one available in the group.
- [ ] **Step 2:** Implement. Titles match when the Jaccard similarity of their lowercase word sets, without common stop words, is at least 0.6 **and** their sets of words containing digits are equal **and** they were published within 48 hours of each other. Stories with the same link always merge. Compare each story with group leads only. Test the 48-hour rule too.
- [ ] **Step 3:** Run tests. Commit: `clean and merge stories`

### Task 4: Block and categorise

**Files:** Create `server/pipeline/classify.ts`. Test: `tests/pipeline/classify.test.ts`

**Interfaces:** Produces:

```ts
function hasKeyword(text: string, keyword: string): boolean   // whole word, case-insensitive, optional plural s
function isBlocked(story: StoredStory, blocked: string[]): boolean
function classify(story: StoredStory, source: SourceConfig): { category: CategoryId; keywords: string[] } | null
```

Scoring: 3 per keyword in the title, 1 per keyword only in the description, plus the source's bonus for its home category. Below 3 returns `null`. Ties go to the home category, then config order.

- [ ] **Step 1:** Write failing tests:

```ts
expect(hasKeyword('Advances in cryptography', 'crypto')).toBe(false)
expect(hasKeyword('Crypto prices fall', 'crypto')).toBe(true)
expect(hasKeyword('Two new GPUs', 'gpu')).toBe(true)
classify(hn('New humanoid robot folds laundry'))            // robotics
classify(hn('Show HN: an open source coding agent'))        // coding
classify(hn('Startup raises $40M Series B'))                // startups
classify(hn('NVIDIA unveils new GPU'))                      // hardware
classify(hn('How we scaled our distributed database'))      // systems
classify(hn('A faster shortest path algorithm'))            // systems
classify(hn('A history of medieval bread'))                 // null
classify(arxivAi('On convergence of something obscure'))    // research
```

- [ ] **Step 2:** Implement, adjusting keyword lists in config until the examples pass. Escape keywords before using them in a regular expression, because users can add their own.
- [ ] **Step 3:** Run tests. Commit: `block and categorise stories`

### Task 5: Rank and assemble

**Files:** Create `server/pipeline/{rank,index}.ts`. Test: `tests/pipeline/{rank,index}.test.ts`

**Interfaces:** Produces:

```ts
function scoreStory(s: Omit<Story, 'score'>, ctx: { popularity: number; taste: Taste; favourites: string[]; now: number }): number
function buildNews(input: { stories: StoredStory[]; hiddenIds: Set<string>; taste: Taste; settings: Settings; now: number }): { categories: { id: CategoryId; name: string; total: number; stories: Story[] }[]; top: Story[] }
```

Score:
- recency: `40 * (1 - age / windowMs)`, using the story's category
- popularity: `20 * min(1, log10(1 + p) / 3)`
- practical keyword present: `+15`
- favourite named in the title, or is the source: `+15`
- taste: sum of matching keys, limited to ±20

- [ ] **Step 1:** Write failing tests:
  - Each score part changes the result by the amount above.
  - In `coding`, a story exactly 48 hours old is included; 1 ms older is not.
  - In `systems`, a story exactly 7 days old is included; 1 ms older is not.
  - A 3-day-old `systems` story appears in its category but never in `top`, even with the highest score.
  - Ten stories in a category gives 8 shown with `total: 10`.
  - All seven categories are returned, even when empty.
  - Stories from disabled sources are left out.
  - Hiding story A also hides it when an earlier copy from another source later becomes the lead.
  - `top` holds the 3 highest scores across categories among stories at most `WINDOW_MS` old.
- [ ] **Step 2:** Implement in this order: drop stories outside `MAX_WINDOW_MS` or from disabled sources **unless their id is hidden**, group, hidden (any member hidden hides the group), blocked, classify, the category's `windowMs` by the lead's age, score, take `top` from the full lists, cut to 8.
- [ ] **Step 3:** Run tests. Commit: `rank and assemble news`

### Task 6: Store

**Files:** Create `server/store.ts`. Test: `tests/store.test.ts`

**Interfaces:** Produces:

```ts
function openStore(path: string): Store   // ':memory:' in tests
interface Store {
  upsertStories(stories: RawStory[]): void
  storiesSince(since: number): StoredStory[]
  prune(now: number): void
  recordAction(story: Story, action: 'open' | 'save' | 'hide', now: number): void
  unsave(id: string): void
  saved(): Story[]            // newest save first
  hiddenIds(): Set<string>
  taste(): Taste
  resetTaste(): void
  settings(): Settings
  updateSettings(patch: Partial<Settings>): Settings
  getMeta(key: string): string | null
  setMeta(key: string, value: string): void
  close(): void
}
```

- [ ] **Step 1:** Write failing tests:
  - Storing the same link twice keeps one row, the earliest date and the latest popularity.
  - Taste changes per key: open +1, save +3, hide −3; each key stays within ±6.
  - Opening the same story five times changes taste once. Save after open still adds 3.
  - Unsave removes it from Saved and leaves taste unchanged.
  - A saved story survives `prune` after 15 days; an ordinary one does not. Hidden ids survive.
  - Resetting taste keeps saves and hides.
  - Data remains after closing and reopening a file.
- [ ] **Step 2:** Implement with `node:sqlite`, write-ahead logging on, and all SQL values passed as parameters. Saved stories are stored as full snapshots.
- [ ] **Step 3:** Run tests. Commit: `store stories, taste and settings`

### Task 7: Refresh and schedule

**Files:** Create `server/refresh.ts`. Test: `tests/refresh.test.ts`

**Interfaces:** Produces:

```ts
interface Refresher { run(): Promise<void>; status(): { refreshing: boolean; lastRefreshAt: number | null; failedSources: string[] } }
function createRefresher(deps: { sources: Source[]; store: Store; http: Http; now: () => number }): Refresher
function startScheduler(refresher: Refresher, now: () => number): () => void   // returns stop
```

- [ ] **Step 1:** Write failing tests, using fake timers:
  - Two `run()` calls at once fetch each source once.
  - One failing source is listed by name; the others are stored.
  - Sources receive `since = now - MAX_WINDOW_MS`.
  - At most 4 sources are fetched at the same time. Disabled sources are not fetched.
  - The scheduler runs at start, then after 3 hours.
  - If the clock jumps 8 hours, it runs within 1 minute.
  - If every source fails, `lastRefreshAt` does not change and it tries again after 10 minutes.
- [ ] **Step 2:** Implement. The scheduler checks every 60 seconds whether a refresh is due. Status is kept in the store so it survives a restart. Prune after each successful run.
- [ ] **Step 3:** Run tests. Commit: `refresh news on a schedule`

### Task 8: API and startup

**Files:** Create `server/api.ts`, `server/main.ts`. Test: `tests/api.test.ts`

**Interfaces:** Produces `createApi(deps: { store: Store; refresher: Refresher; now: () => number; webRoot?: string }): FastifyInstance` and:

| Route | Result |
|---|---|
| `GET /api/news` | `buildNews` output plus `lastRefreshAt`, `refreshing`, `failedSources` |
| `POST /api/refresh` | 202; does not wait for completion |
| `POST /api/stories/:id/open`, `save`, `hide`, `unsave` | 204, or 404 for an unknown story |
| `GET /api/saved` | `Story[]` |
| `GET /api/settings`, `PUT /api/settings` | `Settings` plus the list of sources |
| `POST /api/taste/reset` | 204 |

- [ ] **Step 1:** Write failing tests with `app.inject`:
  - Each route above works, including 404 for an unknown story.
  - A request whose `Host` is not `127.0.0.1:4310` or `localhost:4310` gets 403.
  - A change without the header `X-Dashboard: 1`, or with a foreign `Origin`, gets 403.
  - Invalid settings get 400, including a blocked keyword that is blank or over 60 characters.
- [ ] **Step 2:** Implement. `main.ts` opens `data/news.db`, starts the scheduler and serves `dist/`. If the port is taken, it prints `Dashboard is already running at http://127.0.0.1:4310` and exits with code 0.
- [ ] **Step 3:** Run tests, then `npm start`. Expected: `/api/news` returns real stories within a minute. Read through them and correct obviously wrong keywords, adding a test for each correction.
- [ ] **Step 4:** Commit: `serve news over a local API`

### Task 9: List view

**Files:** Create `web/index.html`, `web/src/{main,App,api}.tsx`, `web/src/components/{TopBar,StoryCard,ListView,SavedView,SettingsPanel}.tsx`, `web/src/styles.css`, `playwright.config.ts`, `tests/e2e/server.ts`. Test: `tests/e2e/news.spec.ts`

**Interfaces:**
- Consumes: the Task 8 routes.
- Produces: `useNews()` returning `{ news, error, refresh, act(story, action) }`; `<StoryCard story onAction />`; `<ListView news onAction />`.

- [ ] **Step 1:** Use the frontend-design skill for type, colour and spacing. Fixed by the spec: dark background, cyan and violet glow.
- [ ] **Step 2:** Make `tests/e2e/server.ts` run the real API with an in-memory store, fixture sources and a temporary port. The allowed `Host` port comes from configuration.
- [ ] **Step 3:** Write failing browser tests: stories appear under their categories; an empty category says "Quiet right now"; Save puts a story in Saved; Hide removes it and it stays gone after reload; Refresh updates the time; a failed source is named; a title containing `<img onerror>` shows as text; blocking a keyword in settings removes matching stories.
- [ ] **Step 4:** Implement. The page asks for news every 60 seconds, and every 2 seconds while refreshing. Story links use `target="_blank" rel="noopener noreferrer"`. If the server cannot be reached, keep the current stories and show "Dashboard is not running".
- [ ] **Step 5:** Run `npm run build` and `npm run test:e2e`. Expected: pass. Commit: `add list view`

**Checkpoint:** the dashboard is usable. Show it to the user before Phase 2.

---

## Phase 2: Minimal redesign and globe

Replaces the original Tasks 10 and 11. Reference: `docs/superpowers/mockups/2026-12-20-dark-with-globe.png` and spec section 5.

### Task 10: Minimal redesign

**Files:** Modify `web/src/App.tsx`, `web/src/components/*`, `web/src/logic.ts`, `web/src/styles.css`, `package.json`. Create `web/src/components/TopicNav.tsx`, `web/src/components/TopicView.tsx`. Remove `CategoryNav.tsx`, `ListView.tsx` and the second font. Test: `tests/web/logic.test.ts`, `tests/e2e/news.spec.ts`

**Interfaces:** Produces:

```ts
type TopicId = 'top' | CategoryId
function topicFromHash(hash: string): TopicId            // unknown or empty gives 'top'
<TopicView topic news onAction onActiveStory />          // onActiveStory(id: string | null) on hover or focus
// App leaves an empty left column, <div class="globe-slot">, for Task 11
```

Values: background `#111a2b`, text `#eef2f8`, quiet text `#9ba9bf`, accent `#9cc4ff`. Schibsted Grotesk only. Headlines 19px, topic title 30px. Below 1000px wide there is one centred column and no globe slot.

- [ ] **Step 1:** Write failing tests: `topicFromHash`; the page opens on Top stories; choosing Robotics shows only its stories and survives a reload; Save and Hide appear on hover and on focus; a saved story is marked without hover; "8 of 29" style counts appear by the topic title; all earlier behaviours (failed request, server not running, failed sources, cards staying put, blocked words, empty states) still pass against the new layout.
- [ ] **Step 2:** Rebuild the page to match the reference. Keep `api.tsx`. Delete styles and components that are no longer used.
- [ ] **Step 3:** If settings fail to load at page start, load them again after the next successful news load. Test it.
- [ ] **Step 4:** Take screenshots at 1920x1080, 1366x768 and 800x900 and compare with the reference. Run all tests. Commit: `redesign page in a minimal style`

### Task 11: Globe

**Files:** Create `web/src/globe/{points,Globe}.ts(x)`, `web/src/effects.ts`. Modify `App.tsx`. Test: `tests/web/{points,effects}.test.ts`, `tests/e2e/globe.spec.ts`, `tests/e2e/performance.spec.ts`

**Interfaces:** Produces:

```ts
function spherePoints(count: number): Float32Array                       // even spread, unit sphere
function storyPoint(storyId: string, taken: Set<number>, count: number): number   // steady index per story, no clashes
function chooseEffects(i: { setting: boolean | null; systemReduced: boolean; slow: boolean }): 'full' | 'reduced'
<Globe storyIds activeStoryId effects />
```

- [ ] **Step 1:** Write failing unit tests: 900 points lie on the unit sphere and are evenly spread; the same story always gets the same point; two stories never share one; a saved setting wins over the system setting; with no setting, `systemReduced` or `slow` gives `reduced`.
- [ ] **Step 2:** Write failing browser tests: the globe appears beside the list; it is hidden from screen readers; with WebGL disabled or the window under 1000px, the list is centred and everything works; with reduced effects nothing moves.
- [ ] **Step 3:** Implement with React Three Fiber, loaded separately from the main page code. One point cloud plus bright dots. No post-processing, and pixel ratio at most 1.5. A full turn takes about 48 seconds. An active story's dot turns to the front within 600 ms, then the globe resumes. `slow` becomes true after 3 seconds under 30 frames a second. Rendering stops when the tab is hidden.
- [ ] **Step 4:** Check performance on the production build in a visible Edge window: list usable within 3 seconds, and at least 30 frames a second over 10 seconds. If it fails, reduce points first.
- [ ] **Step 5:** Compare screenshots with the reference. Run all tests. Commit: `add globe`

**Checkpoint:** show the user before Phase 3.

---

## Phase 3: Windows startup

### Task 12: Start with Windows

**Files:** Create `scripts/{start,install-startup,remove-startup}.ps1`, `README.md`. Test: `tests/startup.test.ts`

- [ ] **Step 1:** Write failing tests that run the install and remove scripts with `-StartupDir` and `-DesktopDir` pointing at temporary folders: install creates both shortcuts; installing twice leaves one of each; remove deletes only those two files; paths containing spaces work.
- [ ] **Step 2:** Implement for Windows PowerShell 5.1, without administrator rights. Install puts `AI News Dashboard.lnk` in the Startup folder, which runs `start.ps1` hidden, and `AI News.url` on the desktop, which opens `http://127.0.0.1:4310`. `start.ps1` writes output to `data/server.log`, starting a new file each launch.
- [ ] **Step 3:** Write the README: start, build, test, add or remove startup, reset data, and how to add a source such as Twitter/X, including the need for a monthly spending limit.
- [ ] **Step 4:** Run the full test suite, type check, build, browser tests and `check:sources`. Commit: `add Windows startup`
- [ ] **Step 5:** Ask the user before running `install-startup.ps1` on their real profile.
