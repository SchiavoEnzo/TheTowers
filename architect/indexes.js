export const architectCollections = ['architect_sessions', 'architect_rounds', 'architect_actions', 'architect_requests',
  'architect_events', 'architect_snapshots', 'architect_usage', 'architect_budgets', 'architect_limits',
  'architect_connections', 'architect_oauth_attempts', 'architect_hosts', 'architect_calibrations', 'architect_memories', 'architect_departures']
export async function createArchitectIndexes(db) {
  const specs = {
    architect_sessions: [[{ owner: 1 }, {}]],
    architect_rounds: [[{ campaign: 1, number: 1 }, { unique: true }], [{ status: 1, leaseUntil: 1 }, {}]],
    architect_actions: [[{ campaign: 1, round: 1, user: 1 }, { unique: true }]],
    architect_requests: [[{ user: 1, requestId: 1 }, { unique: true }]],
    architect_events: [[{ campaign: 1, _id: -1 }, {}], [{ campaign: 1, round: 1 }, {}]],
    architect_snapshots: [[{ campaign: 1, round: -1 }, {}]],
    architect_usage: [[{ campaign: 1, created: -1 }, {}], [{ user: 1, created: -1 }, {}], [{ status: 1, created: 1 }, {}]],
    architect_calibrations: [[{ user: 1, created: -1 }, {}]],
    architect_memories: [[{ campaign: 1, visibility: 1, location: 1, _id: -1 }, {}], [{ campaign: 1, visibility: 1, npcIds: 1, _id: -1 }, {}]],
    architect_limits: [[{ expires: 1 }, { expireAfterSeconds: 0 }]],
    architect_oauth_attempts: [[{ expires: 1 }, { expireAfterSeconds: 0 }]],
  }
  await Promise.all(Object.entries(specs).flatMap(([name, definitions]) =>
    definitions.map(([index, options]) => db.collection(name).createIndex(index, options))))
}
