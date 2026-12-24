const { eventNotFound } = require('./errors');
const { isId } = require('./ids');

function pagination(query) {
  const positive = (value, fallback, limit) => {
    if (typeof value !== 'string' || !/^[0-9]+$/.test(value)) return fallback;
    return Math.max(1, Math.min(limit, Number(value)));
  };
  return { page: positive(query.page, 1, 1000000), size: positive(query.size, 10, 100) };
}

function createEventService(db) {
  return {
    async list(query) {
      const { page, size } = pagination(query);
      // A single snapshot gives consistent page and total even under writes.
      const { rows: [result] } = await db.query(
        `WITH upcoming AS (
           SELECT id, title, description, venue, starts_at, capacity, seats_left
           FROM events WHERE starts_at > now()
         ), requested AS (
           SELECT id::text AS id, title, description, venue, starts_at, capacity, seats_left
           FROM upcoming ORDER BY starts_at, id LIMIT $1 OFFSET $2
         )
         SELECT (SELECT count(*)::int FROM upcoming) AS total,
                COALESCE((SELECT json_agg(requested ORDER BY starts_at, id::bigint) FROM requested), '[]'::json) AS items`,
        [size, (page - 1) * size]
      );
      return { items: result.items, page, size, total: result.total };
    },
    async get(id) {
      if (!isId(id)) throw eventNotFound();
      const { rows: [event] } = await db.query(
        'SELECT id, title, description, venue, starts_at, capacity, seats_left FROM events WHERE id = $1',
        [id]
      );
      if (!event) throw eventNotFound();
      return event;
    },
  };
}
module.exports = { createEventService, pagination };
