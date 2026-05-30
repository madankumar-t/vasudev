const express = require('express');
const db = require('../db');
const { authRequired, adminOnly } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/error');
const { clean, optionalDate } = require('../validate');

const router = express.Router();

function getProject() {
  let project = db.prepare('SELECT * FROM project ORDER BY id LIMIT 1').get();
  if (!project) {
    const info = db.prepare('INSERT INTO project (project_name) VALUES (?)').run('My Construction Project');
    project = db.prepare('SELECT * FROM project WHERE id = ?').get(info.lastInsertRowid);
  }
  return project;
}

router.get(
  '/',
  authRequired,
  asyncHandler(async (req, res) => {
    res.json(getProject());
  })
);

router.put(
  '/',
  authRequired,
  adminOnly,
  asyncHandler(async (req, res) => {
    const project = getProject();
    const projectName = clean(req.body.project_name) ?? project.project_name;
    const clientName = clean(req.body.client_name);
    const siteLocation = clean(req.body.site_location);
    const startDate = optionalDate(req.body.start_date, 'Start date');
    const budget = req.body.estimated_budget != null && req.body.estimated_budget !== ''
      ? Number(req.body.estimated_budget)
      : 0;
    const notes = clean(req.body.notes);

    db.prepare(
      `UPDATE project SET project_name = ?, client_name = ?, site_location = ?, start_date = ?,
       estimated_budget = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(projectName, clientName, siteLocation, startDate, Number.isFinite(budget) ? budget : 0, notes, project.id);

    res.json(getProject());
  })
);

module.exports = { router, getProject };
