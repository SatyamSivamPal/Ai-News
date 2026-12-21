import type { RawStory } from '../../shared/types.ts'

const HOUR = 3_600_000

/** [source, hours ago, title, description, popularity] */
type Row = [string, number, string, string?, number?]

const ROWS: Row[] = [
  ['openai', 0.4, 'GPT-6 mini is now available to every ChatGPT user', 'The smaller model answers faster and costs a third as much as GPT-6, with the same context length.', 900],
  ['anthropic', 3, 'Claude can now keep working on a task for a full day', 'A new mode lets the model plan, check its own work and pick up where it stopped.', 700],
  ['deepmind', 7, 'Gemini Robotics gets better at folding laundry', 'New training data from 40 homes improves how the model handles soft objects.'],
  ['huggingface', 9, 'A small language model that runs in your browser tab', 'We trained a 270M parameter model that loads in two seconds and needs no server.'],
  ['googleai', 14, 'Gemini adds a faster reasoning model'],
  ['techcrunch-ai', 20, 'Mistral signs its largest customer so far', 'The French lab will supply models to a group of European banks.'],
  ['verge-ai', 26, 'ChatGPT will let you turn off follow-up questions', 'The setting arrives this week on desktop and phones.'],
  ['ars', 31, 'Why every chatbot still struggles with long division'],
  ['hackernews', 33, 'Llama fine-tuning on a single gaming laptop', undefined, 420],
  ['openai', 40, 'Multimodal input comes to the realtime API', 'Send images and speech in one session.'],
  ['anthropic', 45, 'How we test Claude before a release', 'A look at the checks that run before a model ships.'],
  ['github', 2, 'termwright: end-to-end tests for command line tools', 'Open source framework that drives a real terminal and compares what it shows.', 310],
  ['github', 11, 'mcp-inspect shows what your MCP servers really send', 'A developer tool for watching requests between an agent and its servers.', 150],
  ['huggingface', 18, 'An open source coding agent you can read in an afternoon', 'The whole agent is 900 lines of Python with no framework.'],
  ['meta-engineering', 29, 'How Meta moved its compiler builds to idle machines', 'Build times fell by 38 percent after the scheduler learned which machines sit unused.'],
  ['arxiv-ai', 5, 'A benchmark for agents that must ask before acting', 'We introduce 1,200 tasks in which the right first step is a question, and find most models skip it.'],
  ['arxiv-ai', 15, 'Reinforcement learning from disagreement between small models', 'Two weak models that argue can supervise a stronger one in our experiments.'],
  ['ieee-robotics', 6, 'This humanoid robot learned to climb a ladder by falling off it', 'Researchers in Zurich let the robot fail 11,000 times in simulation first.'],
  ['robot-report', 22, 'Warehouse automation orders rise for the third quarter in a row'],
  ['nvidia', 4, 'NVIDIA shows the first Rubin GPU systems running in a data center', 'Early customers report twice the training throughput per watt.'],
  ['tomshardware', 12, 'TSMC starts taking 1.6nm wafer orders', 'Volume production is planned for the second half of next year.'],
  ['tomshardware', 19, 'DRAM prices climb again as data centers buy up supply', 'Contract prices for DDR5 rose 14 percent in a month.'],
  ['tomshardware', 35, 'A quiet processor upgrade makes this mini PC worth buying'],
  ['techcrunch-venture', 8, 'Robot chef startup raises $60 million Series B', 'The company has 200 kitchens under contract and plans to double its team.'],
  ['techcrunch-venture', 27, 'Two former Stripe engineers raised $12 million to fix invoices', 'Their startup reads supplier emails and fills in the paperwork.'],
  ['cloudflare', 10, 'How we cut tail latency by moving one cache', 'A single lookup crossed the Atlantic on every request. This is how we found it and what changed.'],
  ['netflix', 30, 'Rebuilding our message queue for live events', 'Live streams have a start time that everybody shares, which breaks the usual caching tricks.'],
  ['bytebytego', 52, 'Consistent hashing, drawn step by step', 'Why adding one server should not move every key, with pictures.'],
  ['infoq', 70, 'Sharding a database that was never meant to be sharded', 'Lessons from splitting a 14 TB Postgres instance without downtime.'],
  ['quanta', 90, 'A new algorithm finds shortest paths faster than Dijkstra', 'The result breaks a barrier that had stood for four decades.'],
  ['devto-dsa', 100, 'Dynamic programming finally clicked when I drew the table'],
  ['lobsters-distributed', 120, 'Paxos explained with sticky notes'],
  ['aws-architecture', 130, 'Failover patterns for distributed systems across regions', 'Four designs compared by recovery time and cost.'],
  ['github-engineering', 140, 'How GitHub keeps search latency low', 'Inside the index that answers code search.'],
  ['arxiv-ds', 150, 'A simpler data structure for dynamic connectivity', 'We give a short proof and an implementation in 200 lines.'],
]

/** A realistic mix of stories. DSA & System Design has more than fit on the page; other categories fewer. */
export const sampleStories = (now: number): RawStory[] =>
  ROWS.map(([sourceId, hours, title, description, popularity], i) => ({
    sourceId, title, url: `https://news.example/${i}`, publishedAt: now - hours * HOUR,
    ...(description ? { description } : {}), ...(popularity ? { popularity } : {}),
  }))
