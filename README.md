# AI News

A personal dashboard of the latest AI and tech news, sorted into seven topics and ranked by what you save, open and hide. It runs on your own PC at http://127.0.0.1:4310 and needs no accounts or paid services.

Topics: AI Models, Coding Tools & Agents, Research, Robotics, Chips & Hardware, Startups & Funding, and DSA & System Design. News stays for 48 hours, or 7 days for DSA & System Design.

## Run it

You need Node 26 or later.

```
npm install
npm run build
npm start
```

Then open http://127.0.0.1:4310. The first news arrives within about 15 seconds. It refreshes every 3 hours, and Refresh fetches it at once. Stop it with Ctrl+C.

Your saved stories, hidden stories, taste and settings are kept in `data\news.db`.

## Start it with Windows

```
powershell -ExecutionPolicy Bypass -File scripts\install-startup.ps1
```

This starts the dashboard now, and hidden each time you sign in, and puts an "AI News" link on your desktop. It needs no administrator rights. Its output goes to `data\server.log`. To undo it:

```
powershell -ExecutionPolicy Bypass -File scripts\remove-startup.ps1
```

## Settings

In the page, Settings lets you add favourites, block words, switch sources off, turn off movement, and reset your taste. Sources that fail are named quietly at the end of the list. Some networks block sites such as OpenAI or Hugging Face; the dashboard does not try to get around that.

## Reset

To start completely fresh, stop the dashboard and delete the `data` folder. This removes your saved stories, hidden stories, taste and settings.

## Check it

```
npm test               # unit tests
npm run typecheck
npm run build
npm run test:e2e       # browser tests in Microsoft Edge; build first
npm run check:sources  # tries every news source once
```

## Add a source

Each source is a small module in `server/sources/` that returns stories with a title, link, date, and optionally a description and popularity. Feeds in RSS or Atom need only one line in `server/sources/index.ts` and one in `server/config.ts`, where you also choose the topic it usually belongs to.

Twitter/X can be added the same way through its API, but reading posts is paid: about $0.005 a post in December 2026, so 100 posts a day costs about $15 a month. If you add it, set a monthly spending limit in the X developer console first, and keep the number of accounts and posts small.
