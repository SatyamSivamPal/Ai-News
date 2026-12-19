# AI News Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A local, futuristic 3D dashboard showing the last 48 hours of AI and tech news ranked by the user's taste, plus DSA and system design practice.

**Architecture:** One Node process fetches sources, stores raw stories in SQLite and serves an API and a React page on `127.0.0.1:4310`. The pipeline is a pure function run when the page asks for news, so taste changes apply at once. Practice is a pure function over content files and saved progress.

**Tech Stack:** Node 26 (runs `.ts` directly, built-in `node:sqlite`), TypeScript 7, Fastify 5, fast-xml-parser 5, React 19, Vite 8, Three.js with React Three Fiber 9 and drei 10, Vitest 5, Playwright 1.66 using installed Edge (`channel: 'msedge'`).

**Spec:** `docs/superpowers/specs/2026-12-19-ai-news-dashboard-design.md`

## Global Constraints

- Server listens on `127.0.0.1` only, port `4310`.
- Only stories published in the last 48 hours appear. Saved stories are exempt.
- At most 8 stories per category. Raw stories older than 14 days are deleted; saves and hides are kept.
- Refresh on startup, then every 3 hours. One refresh at a time.
- Requests to sources carry `User-Agent: news-dashboard/0.1` and no personal details.
- Feed text is untrusted: render as text, never as HTML. Accept only `http:` and `https:` links.
- No AI calls, no Twitter/X source and no Reddit source.
- Practice text is original. Full problem statements are linked, never copied.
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
server/practice.ts         practice rules and content loading
server/api.ts, main.ts     HTTP routes, startup
content/dsa/<slug>/        question.json, solution.py, cases.json
content/system-design/     <slug>.json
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
type CategoryId = 'models' | 'coding' | 'research' | 'robotics' | 'hardware' | 'startups'
interface RawStory { sourceId: string; title: string; url: string; publishedAt: number; description?: string; popularity?: number }
interface StoredStory extends RawStory { id: string }
interface Story { id: string; memberIds: string[]; title: string; url: string; sourceId: string; sourceName: string; publishedAt: number; description: string | null; category: CategoryId; keywords: string[]; otherSources: number; score: number }
type Taste = Record<string, number>   // keys: 'source:x', 'category:x', 'keyword:x'
interface Settings { favourites: string[]; blocked: string[]; disabledSources: string[]; reducedEffects: boolean | null }
interface SourceConfig { id: string; name: string; home: CategoryId | null; bonus: 0 | 2 | 3 }
// server/config.ts: CATEGORIES: {id, name, keywords: string[]}[], SOURCES: SourceConfig[], DEFAULT_SETTINGS, PRACTICAL_KEYWORDS, WINDOW_MS, RETENTION_MS, REFRESH_MS
```

Values to pin:
- Category names and order: AI Models, Coding Tools & Agents, Research, Robotics, Chips & Hardware, Startups & Funding.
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

- [ ] **Step 1:** Add scripts: `dev`, `build` (Vite to `dist/`), `start` (`node server/main.ts`), `test` (`vitest run`), `typecheck` (`tsc --noEmit`), `test:e2e`, `check:sources`. Install the stack above. Add `test-results/` and `playwright-report/` to `.gitignore`.
- [ ] **Step 2:** Write failing tests: six categories in the order above, each with at least 10 lowercase keywords; source ids are unique; `WINDOW_MS === 172_800_000`.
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

- [ ] **Step 1:** Save small trimmed fixtures: RSS, Atom, empty RSS, Hacker News JSON, GitHub JSON, Anthropic news HTML.
- [ ] **Step 2:** Write failing tests:
  - RSS and Atom both give title, absolute link, date in ms and description; a feed with one item works; an empty feed gives `[]`.
  - Items with a missing or unreadable date are dropped.
  - A date up to 24 hours ahead becomes `now`; further ahead is dropped.
  - Non-`http(s)` links are dropped. Malformed XML rejects.
  - Hacker News: `points` becomes popularity; a post without a link uses `https://news.ycombinator.com/item?id=<objectID>`; a title containing `(2019)` is dropped when the current year is 2026.
  - GitHub: `created_at` is the date, stars are popularity, title is `owner/name`.
  - Anthropic: "Dec 10, 2026" becomes 12:00 UTC that day; relative links become absolute; each article appears once.
  - `createHttp`: sends the User-Agent, retries once on a network error or 5xx, does not retry 4xx, and rejects after 15 seconds or over 10 MB.
- [ ] **Step 3:** Implement.
  - Hacker News: `https://hn.algolia.com/api/v1/search_by_date?tags=story&hitsPerPage=200&numericFilters=created_at_i>{since},points>=20`
  - GitHub: one search each for `topic:llm` and `topic:ai-agents`, with `created:>={date} stars:>=5`, sorted by stars, 20 results.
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
- [ ] **Step 2:** Implement. Titles match when the Jaccard similarity of their lowercase word sets, without common stop words, is at least 0.6 **and** their sets of words containing digits are equal. Compare each story with group leads only.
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
- recency: `40 * (1 - age / 48h)`
- popularity: `20 * min(1, log10(1 + p) / 3)`
- practical keyword present: `+15`
- favourite named in the title, or is the source: `+15`
- taste: sum of matching keys, limited to ±20

- [ ] **Step 1:** Write failing tests:
  - Each score part changes the result by the amount above.
  - A story exactly 48 hours old is included; 1 ms older is not.
  - Ten stories in a category gives 8 shown with `total: 10`.
  - All six categories are returned, even when empty.
  - Stories from disabled sources are left out.
  - Hiding story A also hides it when an earlier copy from another source later becomes the lead.
  - `top` holds the 3 highest scores across categories.
- [ ] **Step 2:** Implement in this order: window, disabled sources, group, hidden (any member hidden hides the group), blocked, classify, score, cut.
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

- [ ] **Step 1:** Use the frontend-design skill for type, colour and spacing. Fixed by the spec: dark background, cyan and violet glow, amber for Practice.
- [ ] **Step 2:** Make `tests/e2e/server.ts` run the real API with an in-memory store, fixture sources and a temporary port. The allowed `Host` port comes from configuration.
- [ ] **Step 3:** Write failing browser tests: stories appear under their categories; an empty category says "Quiet right now"; Save puts a story in Saved; Hide removes it and it stays gone after reload; Refresh updates the time; a failed source is named; a title containing `<img onerror>` shows as text; blocking a keyword in settings removes matching stories.
- [ ] **Step 4:** Implement. The page asks for news every 60 seconds, and every 2 seconds while refreshing. Story links use `target="_blank" rel="noopener noreferrer"`. If the server cannot be reached, keep the current stories and show "Dashboard is not running".
- [ ] **Step 5:** Run `npm run build` and `npm run test:e2e`. Expected: pass. Commit: `add list view`

**Checkpoint:** the dashboard is usable. Show it to the user before Phase 2.

---

## Phase 2: 3D

### Task 10: Globe and flight

**Files:** Create `web/src/scene/{layout,Globe,Cluster,CameraRig,Scene}.tsx`, `web/src/effects.ts`. Test: `tests/web/{layout,effects}.test.ts`, `tests/e2e/globe.spec.ts`

**Interfaces:** Produces:

```ts
function clusterPositions(count: number, radius: number): [number, number, number][]
function clusterScale(total: number): number      // 0.6 at 0 stories to 1.4 at 20 or more
function chooseView(i: { webgl: boolean; listChosen: boolean }): 'globe' | 'list'
function chooseEffects(i: { setting: boolean | null; systemReduced: boolean; slow: boolean }): 'full' | 'reduced'
```

- [ ] **Step 1:** Write failing unit tests: 7 positions are on the sphere and at least `0.8 * radius` apart; scale limits hold; a saved setting wins over the system setting; with no setting, either `systemReduced` or `slow` gives `reduced`.
- [ ] **Step 2:** Write failing browser tests: selecting Robotics opens its cards; Escape returns to the globe; clusters can be reached with Tab and opened with Enter; with WebGL disabled, the list view appears.
- [ ] **Step 3:** Implement.
  - Load the scene separately from the main page code.
  - Globe is one point cloud. Glow uses additive sprites, not post-processing. Pixel ratio is capped at 1.5.
  - Cluster labels are real HTML buttons. Rotation pauses while one has focus or the pointer.
  - `slow` becomes true after 3 seconds averaging under 30 frames a second. Rendering stops when the tab is hidden.
  - Reduced effects: no rotation, glow or flight; the view changes at once.
- [ ] **Step 4:** Run tests. Commit: `add 3D globe`

### Task 11: Cards in space and performance

**Files:** Create `web/src/components/CategoryView.tsx`, `tests/e2e/performance.spec.ts`. Modify `StoryCard.tsx`, `SettingsPanel.tsx`. Test: `tests/e2e/globe.spec.ts`

- [ ] **Step 1:** Write failing browser tests: cards show title, description, source, age and "+N sources"; a story without a description has no empty gap; the pointer tilts a card in full effects but not in reduced; the reduced effects and list view choices survive a reload.
- [ ] **Step 2:** Implement. Cards are HTML over the scene with a CSS tilt of at most 8 degrees. Show the top 3 stories along the bottom of the globe view.
- [ ] **Step 3:** Write a performance check on the production build in a visible Edge window: usable within 3 seconds, and at least 30 frames a second averaged over 10 seconds. If it fails, reduce point count first, then glow.
- [ ] **Step 4:** Take screenshots at 1920×1080 and 1366×768 and correct overlap or unreadable text. Commit: `add tilting cards and performance check`

**Checkpoint:** show the user the 3D view before Phase 3.

---

## Phase 3: Practice

### Task 12: Practice rules

**Files:** Create `server/practice.ts`. Modify `shared/types.ts`, `server/store.ts`. Test: `tests/practice.test.ts`

**Interfaces:** Produces:

```ts
interface DsaQuestion { id: string; kind: 'dsa'; order: number; title: string; level: 'easy' | 'medium'; pattern: string; summary: string; hints: [string, string]; approach: string; solution: string; time: string; space: string; url: string }
interface DesignQuestion { id: string; kind: 'design'; order: number; title: string; prompt: string; guides: { requirements: string[]; scale: string[]; design: string[]; tradeoffs: string[] }; outline: string }
interface Progress { done: Record<string, string>; revisions: { id: string; due: string; done: string | null }[]; activeDays: string[] }   // dates are local YYYY-MM-DD
interface PracticeView { dsa: DsaQuestion | null; design: DesignQuestion | null; revisions: DsaQuestion[]; streak: number; dsaDone: number; dsaTotal: number; designDone: number; designTotal: number }
function practiceView(content: { dsa: DsaQuestion[]; design: DesignQuestion[] }, p: Progress, today: string): PracticeView
function markDone(p: Progress, question: DsaQuestion | DesignQuestion, today: string): Progress
function reviseLater(p: Progress, id: string, today: string): Progress
// Store additions: progress(): Progress; saveProgress(p: Progress): void
```

- [ ] **Step 1:** Write failing tests:
  - The first question shows on day one and stays there a week later if unfinished.
  - After Done, `dsa` is `null` until the next local day, then the next in order appears.
  - A design question done on Wednesday leaves `design` `null` until Monday. The first is available on any weekday.
  - Revise later on 2026-12-19 gives 2026-12-22, 2026-12-26 and 2027-01-09. Pressing it again replaces dates not yet done.
  - Two overdue dates for one question show it once; Done clears both.
  - Done on a question with a due revision completes the revision and does not use up the new daily question.
  - Streak: active today and the two days before gives 3; not yet active today keeps yesterday's streak; a missed day gives 0. Design questions do not count.
  - With everything done, both are `null` and due revisions still appear.
- [ ] **Step 2:** Implement as pure functions that return new objects. Do date arithmetic on calendar dates, not by adding 24 hours, so clock changes cannot shift a day.
- [ ] **Step 3:** Run tests. Commit: `add practice rules`

### Task 13: DSA content

**Files:** Create `content/dsa/<slug>/{question.json,solution.py,cases.json}`, `scripts/check_solutions.py`. Modify `server/practice.ts` to add `loadContent(root: string)`. Test: `tests/content.test.ts`

Order within each list is the display order. Slugs match `https://leetcode.com/problems/<slug>/`.

**Easy (21):**
- Arrays and hashing: two-sum, contains-duplicate, valid-anagram
- Two pointers: valid-palindrome, move-zeroes, squares-of-a-sorted-array
- Sliding window: best-time-to-buy-and-sell-stock, maximum-average-subarray-i
- Stack: valid-parentheses, implement-queue-using-stacks
- Binary search: binary-search, search-insert-position
- Linked lists: reverse-linked-list, merge-two-sorted-lists, linked-list-cycle
- Trees: maximum-depth-of-binary-tree, invert-binary-tree, same-tree
- Heaps: last-stone-weight
- Graphs: flood-fill
- Dynamic programming: climbing-stairs

**Medium (39):**
- Arrays and hashing: group-anagrams, top-k-frequent-elements, product-of-array-except-self, longest-consecutive-sequence, subarray-sum-equals-k
- Two pointers: two-sum-ii-input-array-is-sorted, 3sum, container-with-most-water
- Sliding window: longest-substring-without-repeating-characters, longest-repeating-character-replacement, permutation-in-string
- Stack: min-stack, daily-temperatures, evaluate-reverse-polish-notation
- Binary search: search-a-2d-matrix, koko-eating-bananas, search-in-rotated-sorted-array
- Linked lists: reorder-list, remove-nth-node-from-end-of-list, add-two-numbers
- Trees: binary-tree-level-order-traversal, validate-binary-search-tree, kth-smallest-element-in-a-bst, lowest-common-ancestor-of-a-binary-search-tree, binary-tree-right-side-view
- Heaps: kth-largest-element-in-an-array, k-closest-points-to-origin
- Graphs: number-of-islands, clone-graph, course-schedule, rotting-oranges
- Backtracking: subsets, permutations, combination-sum
- Dynamic programming: house-robber, coin-change, longest-increasing-subsequence, unique-paths, word-break

- [ ] **Step 1:** Write failing tests: exactly 21 easy then 39 medium, in the order above; every field is filled; summaries are at most 200 characters; links match slugs; each question has at least 4 cases, including an edge case.
- [ ] **Step 2:** Write `check_solutions.py`. Each `solution.py` defines `run(*args)`, which takes and returns JSON values and does any list or tree conversion. It sits below the line `# --- test adapter ---`; the dashboard shows only the code above that line. The script compares `run` with `cases.json`, allows 5 seconds per question, and runs up to 4 questions at once.
- [ ] **Step 3:** Write the content, one pattern at a time, in original words.
- [ ] **Step 4:** Run `python scripts/check_solutions.py`. Expected: `60 passed, 0 failed`. Run tests. Commit: `add 60 DSA questions`

### Task 14: System design content

**Files:** Create `content/system-design/<slug>.json`. Test: `tests/content.test.ts`

Order: url-shortener, pastebin, rate-limiter, distributed-cache, notification-system, search-autocomplete, web-crawler, news-feed, chat-app, file-sync, video-streaming, ride-sharing.

- [ ] **Step 1:** Write failing tests: 12 in that order; each guide group has at least 2 questions; each outline is 250 to 600 words and covers requirements, estimates, design and trade-offs.
- [ ] **Step 2:** Write the content in original words, showing the arithmetic in every estimate.
- [ ] **Step 3:** Run tests. Commit: `add 12 system design questions`

### Task 15: Practice zone

**Files:** Create `web/src/components/PracticeView.tsx`. Modify `server/api.ts`, `web/src/scene/Scene.tsx`, `ListView.tsx`. Test: `tests/api.test.ts`, `tests/e2e/practice.spec.ts`

**Interfaces:** Consumes Task 12. Produces `GET /api/practice` returning `PracticeView`, and `POST /api/practice/:id/done` and `/revise`, each returning the updated `PracticeView`, or 404 for an unknown id. `revise` accepts DSA questions only and returns 400 otherwise.

- [ ] **Step 1:** Write failing API tests for the routes and errors above.
- [ ] **Step 2:** Write failing browser tests: hints, approach, solution and outline are hidden until clicked; Done raises the streak and shows "Next question tomorrow"; Revise later confirms the three dates; Practice works from the globe, the list view and the keyboard; when all questions are finished, the page says so.
- [ ] **Step 3:** Implement the amber Practice cluster and view. Solutions appear as plain preformatted text with a copy button.
- [ ] **Step 4:** Run all tests. Commit: `add practice zone`

**Checkpoint:** show the user Practice before Phase 4.

---

## Phase 4: Windows startup

### Task 16: Start with Windows

**Files:** Create `scripts/{start,install-startup,remove-startup}.ps1`, `README.md`. Test: `tests/startup.test.ts`

- [ ] **Step 1:** Write failing tests that run the install and remove scripts with `-StartupDir` and `-DesktopDir` pointing at temporary folders: install creates both shortcuts; installing twice leaves one of each; remove deletes only those two files; paths containing spaces work.
- [ ] **Step 2:** Implement for Windows PowerShell 5.1, without administrator rights. Install puts `AI News Dashboard.lnk` in the Startup folder, which runs `start.ps1` hidden, and `AI News.url` on the desktop, which opens `http://127.0.0.1:4310`. `start.ps1` writes output to `data/server.log`, starting a new file each launch.
- [ ] **Step 3:** Write the README: start, build, test, add or remove startup, reset data, and how to add a source such as Twitter/X, including the need for a monthly spending limit.
- [ ] **Step 4:** Run the full test suite, type check, build, browser tests and `check:sources`. Commit: `add Windows startup`
- [ ] **Step 5:** Ask the user before running `install-startup.ps1` on their real profile.
