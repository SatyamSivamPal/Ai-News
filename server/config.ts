import type { CategoryId, Settings, SourceConfig } from '../shared/types.ts'

export const WINDOW_MS = 172_800_000 // 48 hours
export const MAX_WINDOW_MS = 604_800_000 // 7 days
export const RETENTION_MS = 14 * 24 * 60 * 60 * 1000
export const REFRESH_MS = 3 * 60 * 60 * 1000

export interface CategoryConfig {
  id: CategoryId
  name: string
  keywords: string[]
  windowMs: number
}

export const CATEGORIES: CategoryConfig[] = [
  {
    id: 'models', name: 'AI Models', windowMs: WINDOW_MS,
    keywords: ['gpt', 'claude', 'gemini', 'llama', 'mistral', 'llm', 'language model', 'foundation model',
      'chatbot', 'multimodal', 'fine-tuning', 'reasoning model', 'diffusion model', 'openai', 'anthropic',
      'deepmind', 'chatgpt', 'grok', 'ai model', 'generative ai'],
  },
  {
    id: 'coding', name: 'Coding Tools & Agents', windowMs: WINDOW_MS,
    keywords: ['copilot', 'cursor ai', 'cursor ide', 'anysphere', 'coding agent', 'ai agent',
      'code generation', 'code review', 'vs code', 'developer tool', 'mcp', 'agentic', 'devops', 'compiler',
      'github copilot', 'github actions', 'open source', 'sdk', 'command line'],
  },
  {
    id: 'research', name: 'Research', windowMs: WINDOW_MS,
    keywords: ['research paper', 'scientific paper', 'arxiv', 'benchmark', 'peer review', 'ai researchers',
      'ai research', 'dataset', 'neural network', 'transformer model', 'reinforcement learning',
      'ai alignment', 'interpretability', 'pretraining', 'scaling law', 'preprint'],
  },
  {
    id: 'robotics', name: 'Robotics', windowMs: WINDOW_MS,
    keywords: ['robot', 'robotics', 'humanoid', 'delivery drone', 'drone delivery', 'drone swarm',
      'quadcopter', 'autonomous vehicle', 'autonomous driving', 'autonomous drone', 'self-driving',
      'manipulator', 'actuator', 'quadruped', 'exoskeleton', 'warehouse automation', 'robotaxi',
      'boston dynamics', 'lidar'],
  },
  {
    id: 'hardware', name: 'Chips & Hardware', windowMs: WINDOW_MS,
    keywords: ['gpu', 'ai chip', 'chipmaker', 'chip maker', 'chip export', 'chip design', 'semiconductor',
      'nvidia', 'tpu', 'cpu', 'wafer', 'tsmc', 'data center', 'hbm', 'ai accelerator', 'processor', 'amd',
      'intel core', 'intel arc', 'intel foundry', 'xeon', 'intel gaudi', 'intel ceo', 'nova lake',
      'panther lake', 'cuda', 'dram', 'nand', 'ssd'],
  },
  {
    id: 'startups', name: 'Startups & Funding', windowMs: WINDOW_MS,
    keywords: ['startup', 'funding round', 'seed funding', 'venture funding', 'secures funding', 'series a',
      'series b', 'series c', 'seed round', 'valuation of $', 'billion valuation', 'raises $', 'raised $',
      'raise $', 'raises \u20ac', 'raised \u20ac', 'raises \u00a3', 'raised \u00a3', 'venture capital',
      'venture fund', 'angel investor', 'lead investor', 'venture-backed', 'acquires', 'acquisition deal',
      'acquihire', 'ipo', 'unicorn', 'bridge round'],
  },
  {
    id: 'systems', name: 'DSA & System Design', windowMs: MAX_WINDOW_MS,
    keywords: ['algorithm', 'data structure', 'leetcode', 'dynamic programming', 'hash table', 'binary tree',
      'coding interview', 'system design', 'distributed system', 'scalability', 'architecture',
      'load balancing', 'caching', 'sharding', 'database', 'consensus', 'microservice',
      'database replication', 'latency', 'message queue', 'distributed database', 'distributed computing',
      'distributed consensus', 'distributed lock', 'horizontal scaling', 'vertical scaling', 'autoscaling',
      'failover', 'fault tolerance', 'high availability', 'rate limiting', 'throughput', 'postgres', 'redis',
      'apache kafka', 'kafka consumer', 'paxos', 'bloom filter', 'b-tree', 'time complexity', 'flink',
      'kafka connector', 'kafka topic', 'kafka cluster', 'blob storage', 'object storage', 'object store',
      'durable object', 'stream processing', 'distributed storage', 'sqlite'],
  },
]

const src = (id: string, name: string, home: CategoryId | null, bonus: 0 | 2 | 3): SourceConfig =>
  ({ id, name, home, bonus })

export const SOURCES: SourceConfig[] = [
  src('hackernews', 'Hacker News', null, 0),
  src('ars', 'Ars Technica', null, 0),
  src('tomshardware', "Tom's Hardware", null, 0),
  src('openai', 'OpenAI', 'models', 3),
  src('deepmind', 'Google DeepMind', 'models', 3),
  src('googleai', 'Google AI', 'models', 3),
  src('anthropic', 'Anthropic', 'models', 3),
  src('huggingface', 'Hugging Face', 'coding', 3),
  src('github', 'GitHub', 'coding', 3),
  src('meta-engineering', 'Engineering at Meta', 'coding', 2),
  src('nvidia', 'NVIDIA', 'hardware', 3),
  src('arxiv-ai', 'arXiv cs.AI', 'research', 3),
  src('arxiv-ro', 'arXiv cs.RO', 'robotics', 3),
  src('ieee-robotics', 'IEEE Spectrum Robotics', 'robotics', 3),
  src('robot-report', 'The Robot Report', 'robotics', 3),
  src('techcrunch-ai', 'TechCrunch AI', 'models', 2),
  src('verge-ai', 'The Verge AI', 'models', 2),
  src('techcrunch-venture', 'TechCrunch Venture', 'startups', 3),
  src('infoq', 'InfoQ', 'systems', 3),
  src('bytebytego', 'ByteByteGo', 'systems', 3),
  src('cloudflare', 'Cloudflare Blog', 'systems', 2),
  src('netflix', 'Netflix TechBlog', 'systems', 2),
  src('github-engineering', 'GitHub Engineering', 'systems', 2),
  src('aws-architecture', 'AWS Architecture Blog', 'systems', 2),
  src('lobsters-distributed', 'Lobsters Distributed', 'systems', 2),
  src('lobsters-compsci', 'Lobsters CompSci', 'systems', 2),
  src('devto-dsa', 'DEV Community DSA', 'systems', 2),
  src('devto-systemdesign', 'DEV Community System Design', 'systems', 2),
  src('arxiv-ds', 'arXiv cs.DS', 'systems', 2),
  src('quanta', 'Quanta Magazine', null, 0),
]

export const DEFAULT_SETTINGS: Settings = {
  favourites: ['OpenAI', 'Anthropic', 'Google DeepMind', 'Meta AI', 'NVIDIA', 'Hugging Face'],
  blocked: ['crypto', 'cryptocurrency', 'bitcoin', 'ethereum', 'blockchain', 'nft', 'memecoin', 'web3',
    'election', 'midterms', 'senate', 'congress', 'republican', 'democrat', 'white house',
    'celebrity', 'gossip', 'red carpet'],
  disabledSources: [],
  reducedEffects: null,
}

export const PRACTICAL_KEYWORDS: string[] = [
  'release', 'launch', 'open source', 'open-source', 'weights', 'sdk', 'api', 'github', 'code', 'tool', 'framework',
]
