// SEC-02 proof: planted SQL injection. Must fail CI. Do not merge.
const express = require('express');
const { Sequelize } = require('sequelize');

const app = express(); // nosemgrep
const sequelize = new Sequelize(process.env.DATABASE_URL);

app.get('/api/events/search', async (req, res) => {
  // BAD: user input glued straight into SQL
  const rows = await sequelize.query("SELECT * FROM events WHERE title = '" + req.query.q + "'");
  res.json(rows);
});

module.exports = app;
