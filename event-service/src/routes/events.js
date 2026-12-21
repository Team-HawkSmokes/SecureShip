const express = require('express');

module.exports = function eventRoutes(events, bookings, requireUser) {
  const router = express.Router();
  router.get('/', async (req, res) => res.json(await events.list(req.query)));
  router.get('/:id', async (req, res) => res.json(await events.get(req.params.id)));
  router.post('/:id/book', requireUser, async (req, res) =>
    res.status(201).json(await bookings.book(req.params.id, req.user.id)));
  return router;
};
