import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createTursoDatabase } from '../scripts/turso.mjs';

test('Turso batches commit together and roll back earlier writes when a later step fails', async t => {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const value = v => v == null ? { type: 'null' } : typeof v === 'number'
    ? { type: 'integer', value: String(v) } : { type: 'text', value: v };
  function execute(stmt) {
    const args = (stmt.args || []).map(v => v.type === 'null' ? null : v.type === 'integer' ? Number(v.value) : v.value);
    const prepared = sqlite.prepare(stmt.sql);
    const cols = prepared.columns().map(c => ({ name: c.name }));
    const rows = cols.length ? prepared.all(...args).map(row => cols.map(c => value(row[c.name]))) : [];
    const changes = cols.length ? sqlite.prepare('SELECT changes() n').get().n : prepared.run(...args).changes;
    return { cols, rows, affected_row_count: changes, last_insert_rowid: null };
  }
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://test.invalid/v2/pipeline');
    const requests = JSON.parse(options.body).requests;
    const results = requests.map(req => {
      try {
        if (req.type === 'close') return { type: 'ok', response: { type: 'close' } };
        if (req.type === 'execute') return { type: 'ok', response: { type: 'execute', result: execute(req.stmt) } };
        assert.equal(req.type, 'batch');
        const step_results = [], step_errors = [];
        function condition(c) {
          if (!c) return true;
          if (c.type === 'ok') return !!step_results[c.step];
          if (c.type === 'not') return !condition(c.cond);
          if (c.type === 'and') return c.conds.every(condition);
          throw new Error('Unexpected condition ' + c.type);
        }
        for (const step of req.batch.steps) {
          let result = null, error = null;
          if (condition(step.condition)) {
            try { result = execute(step.stmt); } catch (failure) { error = { message: failure.message }; }
          }
          step_results.push(result); step_errors.push(error);
        }
        return { type: 'ok', response: { type: 'batch', result: { step_results, step_errors } } };
      } catch (error) { return { type: 'error', error: { message: error.message } }; }
    });
    return Response.json({ results });
  };
  const db = await createTursoDatabase('libsql://test.invalid', 'fake-test-token');
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM _local_migrations').first()).n, 7);
  await db.batch([
    db.prepare("INSERT INTO app_flags (key) VALUES ('one')"),
    db.prepare("INSERT INTO app_flags (key) VALUES ('two')"),
  ]);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM app_flags').first()).n, 2);
  await assert.rejects(() => db.batch([
    db.prepare("INSERT INTO app_flags (key) VALUES ('must-rollback')"),
    db.prepare("INSERT INTO app_flags (key) VALUES ('one')"),
    db.prepare("INSERT INTO app_flags (key) VALUES ('must-skip')"),
  ]), /UNIQUE/);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM app_flags').first()).n, 2);
  await db.batch([db.prepare("INSERT INTO app_flags (key) VALUES ('after-failure')")]);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM app_flags').first()).n, 3);
});
