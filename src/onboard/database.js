'use strict';
/* Saves the result as spreadsheets and, where this Node.js has it built in, as one SQLite database file. */
const fs = require('node:fs');
const path = require('node:path');
const { csvCell } = require('../rentroll/engine.js');
const { OWNER_FILE } = require('../files.js');

// Node prints "SQLite is experimental" the first time it loads. That isn't something the person can act on.
function loadSqlite() {
  const warn = process.emitWarning;
  process.emitWarning = (warning, ...rest) => (/SQLite/.test(String(warning)) ? undefined : warn.call(process, warning, ...rest));
  try { return require('node:sqlite').DatabaseSync; } catch { return null; } finally { process.emitWarning = warn; }
}
// tables: {name: {columns: [[name, type]], rows: [[...]]}}. The names are ours, and every value is bound, never pasted into SQL.
function saveDatabase(file, tables, Database = loadSqlite()) {
  if (!Database) return false;
  fs.writeFileSync(file, '', { flag: 'wx', mode: OWNER_FILE });
  const db = new Database(file);
  try {
    db.exec('BEGIN');
    for (const [name, { columns, rows }] of Object.entries(tables)) {
      db.exec(`CREATE TABLE ${name} (${columns.map(([c, type]) => `${c} ${type}`).join(', ')})`);
      const insert = db.prepare(`INSERT INTO ${name} VALUES (${columns.map(() => '?').join(', ')})`);
      for (const row of rows) insert.run(...row.map(v => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v)));
    }
    db.exec('COMMIT');
  } finally { db.close(); }
  return true;
}
function saveSheets(dir, tables) {
  for (const [name, { columns, rows }] of Object.entries(tables)) {
    const text = [columns.map(([c]) => c), ...rows].map(r => r.map(csvCell).join(',')).join('\n');
    fs.writeFileSync(path.join(dir, `${name}.csv`), `﻿${text}\n`, { flag: 'wx', mode: OWNER_FILE });
  }
}
module.exports = { saveDatabase, saveSheets };
