import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

function toTursoArg(value) {
  if (value === null || value === undefined) return { type: "null" };
  if (typeof value === "number") {
    return Number.isInteger(value)
      ? { type: "integer", value: String(value) }
      : { type: "float", value };
  }
  if (typeof value === "boolean") return { type: "integer", value: value ? "1" : "0" };
  return { type: "text", value: String(value) };
}

function fromTursoVal(cell) {
  if (!cell || cell.type === "null") return null;
  if (cell.type === "integer") return Number(cell.value);
  if (cell.type === "float") return Number(cell.value);
  return cell.value ?? null;
}

function parseRows(result) {
  const cols = (result?.cols || []).map((c) => c.name);
  return (result?.rows || []).map((row) => {
    const obj = {};
    for (let i = 0; i < cols.length; i += 1) obj[cols[i]] = fromTursoVal(row[i]);
    return obj;
  });
}

function splitSqlStatements(sql) {
  return sql
    .split(/-->\s*statement-breakpoint/i)
    .flatMap((chunk) => chunk.split(/;\s*(?:\r?\n|$)/))
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function createTursoDatabase(rawUrl, authToken, migrationsDir = join(process.cwd(), "drizzle")) {
  const baseUrl = rawUrl.trim().replace(/^libsql:\/\//i, "https://").replace(/\/+$/, "");
  const endpoint = `${baseUrl}/v2/pipeline`;

  async function pipeline(requests) {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${authToken.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ requests: [...requests, { type: "close" }] }),
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`Turso HTTP error (${res.status}): ${text.slice(0, 300)}`);
    const data = JSON.parse(text);
    const results = [];
    for (let i = 0; i < requests.length; i += 1) {
      const entry = data.results?.[i];
      if (!entry || entry.type === "error") {
        throw new Error(entry?.error?.message || "Turso statement failed");
      }
      results.push(entry.response?.result || {});
    }
    return results;
  }

  async function execOne(sql, args = []) {
    const [result] = await pipeline([
      { type: "execute", stmt: { sql, args: args.map(toTursoArg) } },
    ]);
    return result;
  }

  // Conditional Hrana steps keep D1-style batches atomic, including on failure.
  // https://github.com/tursodatabase/libsql/blob/main/docs/HRANA_1_SPEC.md
  async function atomicBatch(statements) {
    const steps = [{ stmt: { sql: 'BEGIN IMMEDIATE' } }];
    for (const stmt of statements) {
      steps.push({ condition: { type: 'ok', step: steps.length - 1 }, stmt });
    }
    const commit = steps.length;
    steps.push({ condition: { type: 'ok', step: commit - 1 }, stmt: { sql: 'COMMIT' } });
    steps.push({ condition: { type: 'and', conds: [
      { type: 'ok', step: 0 }, { type: 'not', cond: { type: 'ok', step: commit } },
    ] }, stmt: { sql: 'ROLLBACK' } });
    const [, result] = await pipeline([
      { type: 'execute', stmt: { sql: 'PRAGMA foreign_keys = ON' } },
      { type: 'batch', batch: { steps } },
    ]);
    const error = result.step_errors?.find(Boolean);
    if (error) throw new Error(error.message || 'Turso transaction failed');
    if (!result.step_results?.[commit]) throw new Error('Turso transaction did not commit');
    return result.step_results.slice(1, commit);
  }

  // Apply numbered SQL migrations once
  await execOne("CREATE TABLE IF NOT EXISTS _local_migrations (name TEXT PRIMARY KEY)");
  const appliedResult = await execOne("SELECT name FROM _local_migrations");
  const applied = new Set(parseRows(appliedResult).map((r) => r.name));
  const files = (await readdir(migrationsDir)).filter((f) => f.endsWith(".sql")).sort();
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = await readFile(join(migrationsDir, file), "utf8");
    const stmts = splitSqlStatements(sql);
    await atomicBatch([
      ...stmts.map(sql => ({ sql })),
      { sql: 'INSERT OR IGNORE INTO _local_migrations (name) VALUES (?)', args: [toTursoArg(file)] },
    ]);
  }

  function prepare(query) {
    const bind = (...args) => ({
      async first(column) {
        const res = await execOne(query, args);
        const row = parseRows(res)[0] ?? null;
        return column ? (row?.[column] ?? null) : row;
      },
      async all() {
        const res = await execOne(query, args);
        return {
          results: parseRows(res),
          success: true,
          meta: {
            changes: Number(res.affected_row_count || 0),
            last_row_id: res.last_insert_rowid != null ? Number(res.last_insert_rowid) : null,
          },
        };
      },
      async run() {
        const res = await execOne(query, args);
        return {
          success: true,
          results: [],
          meta: {
            changes: Number(res.affected_row_count || 0),
            last_row_id: res.last_insert_rowid != null ? Number(res.last_insert_rowid) : null,
          },
        };
      },
      get query() { return query; },
      get inputs() { return args; },
    });
    return Object.assign(bind(), { bind });
  }

  return {
    prepare,
    async batch(statements) {
      if (!statements.length) return [];
      const rawResults = await atomicBatch(statements.map(stmt => ({ sql: stmt.query, args: stmt.inputs.map(toTursoArg) })));
      return rawResults.map((res) => ({
        results: parseRows(res),
        success: true,
        meta: {
          changes: Number(res.affected_row_count || 0),
          last_row_id: res.last_insert_rowid != null ? Number(res.last_insert_rowid) : null,
        },
      }));
    },
    close() {},
  };
}
