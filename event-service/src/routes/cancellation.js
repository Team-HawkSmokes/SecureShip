const express = require('express');

module.exports = function cancellationRoutes(bookings, requireUser) {
  const router = express.Router();
  router.post('/:id/cancel', requireUser, async (req, res) =>
    res.json(await bookings.cancel(req.params.id, req.user.id)));
  return router;
};
