const { randomUUID } = require('node:crypto');
const QRCode = require('qrcode');
const { ApiError, eventNotFound } = require('./errors');
const { isId } = require('./ids');

function createBookingService(db, { invalidateEvents = async () => {} } = {}) {
  async function transaction(work) {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async function invalidate() {
    // A cache failure must not turn an already committed booking into a 500.
    try { await invalidateEvents(); } catch { console.warn('Event cache invalidation failed'); }
  }

  return {
    async book(eventId, userId) {
      if (!isId(eventId)) throw eventNotFound();
      const ticket = await transaction(async (client) => {
        const { rows: [event] } = await client.query(
          'SELECT id, starts_at, seats_left FROM events WHERE id = $1 FOR UPDATE', [eventId]
        );
        if (!event) throw eventNotFound();
        const { rows: [user] } = await client.query('SELECT id FROM users WHERE id = $1', [userId]);
        if (!user) throw new ApiError(401, 'UNAUTHORIZED', 'Account no longer exists');
        const { rows: [clock] } = await client.query('SELECT clock_timestamp() AS now');
        if (event.starts_at <= clock.now) throw new ApiError(422, 'EVENT_CLOSED', 'Booking for this event has closed');
        const existing = await client.query('SELECT id FROM bookings WHERE user_id = $1 AND event_id = $2', [userId, eventId]);
        if (existing.rowCount) throw new ApiError(409, 'ALREADY_BOOKED', 'You already booked this event');
        if (event.seats_left <= 0) throw new ApiError(409, 'SOLD_OUT', 'No seats left for this event');
        const ticketCode = randomUUID();
        const qr = await QRCode.toDataURL(ticketCode, { type: 'image/png' });
        const { rows: [booking] } = await client.query(
          'INSERT INTO bookings(user_id, event_id, ticket_code) VALUES ($1, $2, $3) RETURNING id',
          [userId, eventId, ticketCode]
        );
        await client.query('UPDATE events SET seats_left = seats_left - 1 WHERE id = $1', [eventId]);
        return { ticket_id: booking.id, ticket_code: ticketCode, qr };
      }).catch((error) => {
        if (error.code === '23505' && error.constraint === 'bookings_user_event_unique') {
          throw new ApiError(409, 'ALREADY_BOOKED', 'You already booked this event');
        }
        throw error;
      });
      await invalidate();
      return ticket;
    },

    async cancel(ticketId, userId) {
      const missing = () => new ApiError(404, 'TICKET_NOT_FOUND', 'No such ticket');
      if (!isId(ticketId)) throw missing();
      const result = await transaction(async (client) => {
        const { rows: [owned] } = await client.query(
          'SELECT event_id FROM bookings WHERE id = $1 AND user_id = $2', [ticketId, userId]
        );
        if (!owned) throw missing();
        // Lock the event first, matching book() and admin capacity updates.
        await client.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [owned.event_id]);
        const updated = await client.query(
          `UPDATE bookings SET status = 'CANCELLED', cancelled_at = clock_timestamp()
           WHERE id = $1 AND user_id = $2 AND status = 'CONFIRMED' RETURNING id`,
          [ticketId, userId]
        );
        if (updated.rowCount) {
          await client.query('UPDATE events SET seats_left = seats_left + 1 WHERE id = $1', [owned.event_id]);
        }
        return { ticket_id: ticketId, status: 'CANCELLED' };
      });
      await invalidate();
      return result;
    },
  };
}
module.exports = { createBookingService };
