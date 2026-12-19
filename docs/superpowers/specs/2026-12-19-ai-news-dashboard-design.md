# AI News Dashboard: Design

Date: 2026-12-19
Status: approved 2026-12-19

Items marked **(my call)** were not discussed. They are proposals to check while reading.

## 1. Why

One person wants to open a single futuristic page and see the latest AI and tech news that matches their taste, instead of scrolling feeds. They want to keep up and to build things. The same page gives them regular DSA and system design practice.

**It works if** a daily visit of a few minutes covers the important stories, nothing on the page is stale, and Practice gets used regularly.

**It fails if** it looks impressive but is slow, shows old or repeated stories, or makes news harder to read than a plain list.

## 2. Scope

**Goals**
- Fresh stories in six categories, ranked by the user's taste
- A dark, sci-fi 3D interface that runs smoothly on Intel integrated graphics
- Daily DSA and weekly system design practice
- No running costs

**Not in the first version**
- Twitter/X, beyond a place to plug it in
- AI-written summaries or AI sorting
- Phone access, user accounts or hosting
- Solving or running code inside the dashboard
- Email or desktop notifications

## 3. Approaches considered

| Approach | Trade-off | Result |
|---|---|---|
| **A. One local app**: Node fetches, stores and serves the page | A small program runs in the background | **Chosen by the user** |
| B. Scheduled script and a static page | Simplest, but no "refresh now", and saves and hides cannot affect ranking | Rejected |
| C. Electron desktop app | Own window, but heavier; A can be wrapped later | Rejected for now |

## 4. News

### Categories
1. AI Models
2. Coding Tools & Agents
3. Research
4. Robotics
5. Chips & Hardware
6. Startups & Funding

Never shown: crypto, politics, celebrity tech gossip.

### Sources
Tested from this PC on 2026-12-19.

| Source | Status | Mainly feeds |
|---|---|---|
| Hacker News API | Works | All, by keyword |
| OpenAI, Google DeepMind, Google AI, Hugging Face feeds | Works | AI Models, Coding Tools |
| NVIDIA blog feed | Works | Chips & Hardware |
| Meta Engineering feed | Works | AI Models, Coding Tools |
| arXiv cs.AI and cs.RO feeds | Works, but empty when tested on a Saturday | Research, Robotics |
| GitHub repository search | Works | Coding Tools |
| TechCrunch AI and Venture, The Verge AI, Ars Technica feeds | Works | Startups & Funding, AI Models |
| Tom's Hardware feed | Works | Chips & Hardware |
| IEEE Spectrum Robotics, The Robot Report feeds | Works | Robotics |
| Anthropic | No feed at the address tried; the news page loads | AI Models |
| Meta AI blog | No feed at the address tried | Covered through press and Meta Engineering |
| Reddit | Requests refused (429 and 404) | **Left out of the first version** |

- Anthropic is read from its public news page. This can break if the page changes.
- Each source is a separate module with the same interface: given a time window, return stories with title, link, source, published time, description and optional popularity. Twitter/X would be one more module, with a monthly spending limit.
- A failing source never stops the others. The page names any source whose last fetch failed.

### Freshness
- Only stories published in the last 48 hours appear. Saved stories stay in a Saved view.
- A story without a readable date is dropped. A Hacker News link whose title carries an earlier year, such as "(2019)", is also dropped.
- For arXiv, the date is the announcement date. For GitHub, it is the repository's creation date.
- Some categories will be quiet, especially Research at weekends and Robotics. The page shows fewer stories, or "Quiet right now". It never fills gaps with old ones.

### From fetched to shown
1. **Clean:** strip HTML, shorten the source's own description to two lines. With no description, the card is headline-only.
2. **Merge duplicates:** same link after removing tracking parts, or very similar titles within 48 hours. The earliest story leads and the card shows "+N sources".
3. **Block:** drop stories matching the never-shown keyword list.
4. **Categorise:** score title and description against each category's keywords, with a starting bonus for the source's usual category. The highest score wins. Below a minimum score, the story is dropped. Each story has one category.
5. **Rank:** combine recency, popularity where available, favourites, taste and a boost for things the user can use: tools, model releases and code.
6. **Show:** up to 8 per category.

**Favourites:** OpenAI, Anthropic, Google DeepMind, Meta AI, NVIDIA and Hugging Face. They get a ranking boost but must still be fresh and relevant.

**Taste:** saving a story raises its source, category and matched keywords; opening it raises them slightly; hiding it lowers them. Adjustments are capped so one action cannot bury a category, and a Reset taste button clears them. Hidden stories do not return.

### Refreshing
- On startup, then every 3 hours while the PC is on, including a catch-up after sleep.
- "Refresh now" does the same on demand. Only one refresh runs at a time.
- With no internet, the page shows the last stories still within 48 hours and the last refresh time.

## 5. Practice

Separate from news. The 48-hour limit does not apply.

### DSA
- 60 questions: 21 easy, then 39 medium.
- Within each level they follow pattern order: arrays and hashing, two pointers, sliding window, stack, binary search, linked lists, trees, heaps, graphs, backtracking, dynamic programming. A pattern with no suitable easy question starts at medium **(my call)**.
- One new question a day. An unfinished question stays until it is marked Done, so nothing piles up **(my call)**.
- Each has a title, level, pattern, one-line summary, two hints, an approach, a Python solution with time and space cost, and a link to the problem.
- Hints, approach and solution stay hidden until clicked.
- **Revise later** brings a question back 3, 7 and 21 days after it was pressed. Due revisions appear beside the daily question.

### System design
- 12 questions, one a week, released on Mondays. An unfinished one stays until Done **(my call)**.
- Each has a prompt, guiding questions for requirements, scale, design and trade-offs, and an answer outline hidden until clicked.

### Streak
A day counts when a DSA question or a due revision is marked Done, using the PC's local date. Missing a day resets the streak **(my call)**.

### Content rules
All summaries, hints, approaches, solutions and outlines are original. Full problem statements are linked, never copied. Python solutions are checked by automated tests. When the set is finished, revisions continue and the page says so.

## 6. What the user sees

```
+--------------------------------------------------------------+
| AI NEWS        updated 12 min ago  [Refresh] [Saved] [Set]   |
|                                                              |
|                  * Robotics                                  |
|      AI Models *      .-"""-.       * Research               |
|                      /  globe \                              |
|   Coding Tools *     \ rotates/     * Chips                  |
|                       '-...-'                                |
|         Startups *               * PRACTICE (streak 4)       |
|                                                              |
|  TOP NOW:  headline  |  headline  |  headline                |
+--------------------------------------------------------------+
   click a cluster -> camera flies in -> tilting cards
   +-----------------------------+
   | Headline                    |
   | Two-line description        |
   | Source - 3h ago - +2 sources|
   | [Save] [Hide]               |
   +-----------------------------+
```

- Dark background, cyan and violet glow. Practice uses amber so it reads as separate **(my call)**.
- The globe turns slowly. Cluster size reflects how many fresh stories it holds.
- Opening a story opens the original article in a new tab.
- Story text is normal page text over the 3D scene, so it stays sharp and selectable.
- **Reduced effects** turns off glow, flight and tilt. It starts on if Windows asks for reduced motion.
- **List view** shows everything without 3D. It is used automatically if 3D cannot start.
- Everything works by keyboard.
- Settings: favourites, blocked keywords, sources on or off, reduced effects, reset taste.

## 7. How it is built

The user left these choices to the builder, so all of this section is **(my call)**.

- **Language:** TypeScript throughout, on the installed Node 26.
- **Server:** a small Node web server with its own scheduler, reachable only from this PC (`127.0.0.1`).
- **Storage:** one SQLite file in `data/`. Stories older than 14 days are deleted unless saved or hidden.
- **Page:** React, built with Vite, with Three.js through React Three Fiber.
- **Practice content:** files in the repository, so they can be reviewed and extended.
- **Startup:** a script registers the app to start hidden at Windows login and adds a desktop shortcut that opens the dashboard. A second script removes both. The user is asked before the first is run.

| Part | Job |
|---|---|
| Sources | Fetch one outside source and return stories |
| Pipeline | Clean, merge, block, categorise, rank; no network or storage |
| Store | Read and write SQLite |
| Scheduler | Decide when to refresh; prevent overlap |
| Practice | Decide today's question, revisions and streak |
| API | Connect the page to the parts above |
| Page | Globe, cards, Practice, settings, list view |

**Safety:** feed text is untrusted. It is shown as plain text, only `http` and `https` links are accepted, and changes are only accepted from the dashboard's own page. Requests to sources contain no personal details.

## 8. Testing

- Test-first for the pipeline, scheduler, Practice rules and store, with a controllable clock.
- Source modules are tested against saved sample responses, so tests need no internet. A separate command checks the live sources.
- Every Python practice solution is run against test cases.
- A browser test covers: open, enter a category, save, hide, refresh, finish a Practice question, and list view.
- Targets on this PC: usable within 3 seconds, and about 30 frames a second or better on the globe. If missed, effects are reduced.

## 9. Build order

1. News pipeline, sources and storage, with a plain list view
2. Globe, cards, taste controls and settings
3. Practice and its content
4. Windows startup and shortcut

The dashboard is usable after step 1.

## 10. Known limits

- News that breaks only on Twitter will be late or missing.
- Keyword sorting will sometimes choose the wrong category.
- Descriptions are as good as the source's own text.
- News only updates while the PC is on.
- Sources can change or block access. The page reports it, but a fix may need a code change.
