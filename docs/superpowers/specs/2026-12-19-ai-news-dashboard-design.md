# AI News Dashboard: Design

Date: 2026-12-19
Status: approved 2026-12-19, then revised the same day at the user's request: the Practice section was removed (it exists in another project) and DSA and system design became a news category. On 2026-12-20 the user asked for a cleaner, minimalist look and chose "Dark, with globe" from three mockups; section 5 was rewritten

Items marked **(my call)** were not discussed. They are proposals to check while reading.

## 1. Why

One person wants to open a single futuristic page and see the latest AI and tech news that matches their taste, instead of scrolling feeds. They want to keep up and to build things. The news includes DSA and system design.

**It works if** a daily visit of a few minutes covers the important stories and nothing on the page is stale.

**It fails if** it looks impressive but is slow, shows old or repeated stories, or makes news harder to read than a plain list.

## 2. Scope

**Goals**
- Fresh stories in seven categories, ranked by the user's taste
- A dark, sci-fi 3D interface that runs smoothly on Intel integrated graphics
- No running costs

**Not in the first version**
- Twitter/X, beyond a place to plug it in
- AI-written summaries or AI sorting
- Phone access, user accounts or hosting
- DSA or system design practice questions, streaks or revision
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
7. DSA & System Design: new algorithms and data structure articles, engineering blog posts, architecture and scaling stories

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
| InfoQ Architecture, ByteByteGo, Cloudflare, Netflix, GitHub Engineering, AWS Architecture feeds | Works | DSA & System Design |
| Lobsters (distributed, compsci), DEV (dsa, systemdesign), arXiv cs.DS feeds | Works; arXiv empty on a Saturday | DSA & System Design |
| Quanta Magazine feed | Works | DSA & System Design, Research |
| Anthropic | No feed at the address tried; the news page loads | AI Models |
| Meta AI blog | No feed at the address tried | Covered through press and Meta Engineering |
| Reddit | Requests refused (429 and 404) | **Left out of the first version** |

- Anthropic is read from its public news page. This can break if the page changes.
- Each source is a separate module with the same interface: given a time window, return stories with title, link, source, published time, description and optional popularity. Twitter/X would be one more module, with a monthly spending limit.
- A failing source never stops the others. The page names any source whose last fetch failed.

### Freshness
- Only stories published in the last 48 hours appear, except in DSA & System Design, which shows the last 7 days because those sources post less often. Saved stories stay in a Saved view.
- The top stories strip only uses stories from the last 48 hours, whatever their category **(my call)**.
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
- With no internet, the page shows the last stories still within their category's time limit and the last refresh time.

## 5. What the user sees

Chosen mockup: `docs/superpowers/mockups/2026-12-20-dark-with-globe.png`. It is the reference for look and spacing.

```
+----------------------------+------------------------------------+
|                            | AI News  Updated 5 min ago         |
|         . : : .            |          Refresh  Saved  Settings  |
|      . :  o   : .          | Top stories  AI Models  Research.. |
|     :    globe   o :       |                                    |
|      ` :  o   : `          | AI Models                          |
|         ` : : `            | Headline                           |
|                            | Hacker News, 3h ago    Save  Hide  |
|   stays in place           | Headline ...          (scrolls)    |
+----------------------------+------------------------------------+
```

- Plain dark blue background, one pale blue accent, one typeface. No glow, gradients, boxes, shadows or timeline bars.
- One topic at a time: Top stories first, then the seven categories. Choosing another topic swaps the list. The chosen topic survives a reload.
- A story is a headline, up to two lines of description, source and age. Save and Hide appear on hover or keyboard focus, and always on touch screens. A saved story shows that it is saved without hovering.
- The globe is made of small dots and turns slowly. Each bright dot is one story in the chosen topic. Pointing at or focusing a headline turns its dot to the front and lights it **(my call)**.
- The globe is decoration: everything works without it. It is left out in narrow windows or when 3D cannot start, and the list is then centred.
- Opening a story opens the original article in a new tab.
- **Reduced effects** keeps the globe still. It starts on if Windows asks for reduced motion.
- Everything works by keyboard. Settings and Saved keep their functions in the same plain style.
- This replaces the earlier control room look, the fly-through between clusters and the tilting cards.

## 6. How it is built

The user left these choices to the builder, so all of this section is **(my call)**.

- **Language:** TypeScript throughout, on the installed Node 26.
- **Server:** a small Node web server with its own scheduler, reachable only from this PC (`127.0.0.1`).
- **Storage:** one SQLite file in `data/`. Stories older than 14 days are deleted unless saved or hidden.
- **Page:** React, built with Vite, with Three.js through React Three Fiber.
- **Startup:** a script registers the app to start hidden at Windows login and adds a desktop shortcut that opens the dashboard. A second script removes both. The user is asked before the first is run.

| Part | Job |
|---|---|
| Sources | Fetch one outside source and return stories |
| Pipeline | Clean, merge, block, categorise, rank; no network or storage |
| Store | Read and write SQLite |
| Scheduler | Decide when to refresh; prevent overlap |
| API | Connect the page to the parts above |
| Page | Topics, story list, globe, saved, settings |

**Safety:** feed text is untrusted. It is shown as plain text, only `http` and `https` links are accepted, and changes are only accepted from the dashboard's own page. Requests to sources contain no personal details.

## 7. Testing

- Test-first for the pipeline, scheduler and store, with a controllable clock.
- Source modules are tested against saved sample responses, so tests need no internet. A separate command checks the live sources.
- A browser test covers: open, choose a topic, save, hide, refresh, and use without 3D.
- Targets on this PC: usable within 3 seconds, and about 30 frames a second or better on the globe. If missed, effects are reduced.

## 8. Build order

1. News pipeline, sources and storage, with a plain list view
2. Minimal redesign, then the globe
3. Windows startup and shortcut

The dashboard is usable after step 1.

## 9. Known limits

- News that breaks only on Twitter will be late or missing.
- Keyword sorting will sometimes choose the wrong category.
- Descriptions are as good as the source's own text.
- News only updates while the PC is on.
- Sources can change or block access. The page reports it, but a fix may need a code change.
