import { DatabaseSync } from "node:sqlite";
import { readdir, readFile } from "node:fs/promises";

export async function createDatabase(path, directory = "drizzle") {
  const database = new DatabaseSync(path);
  database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;");
  database.exec("CREATE TABLE IF NOT EXISTS _local_migrations (name TEXT PRIMARY KEY)");
  const done = database.prepare("SELECT 1 FROM _local_migrations WHERE name = ?");
  const finish = database.prepare("INSERT INTO _local_migrations VALUES (?)");
  for (const file of (await readdir(directory)).filter(file => file.endsWith(".sql")).sort()) {
    if (done.get(file)) continue;
    const sql = await readFile(directory + "/" + file, "utf8");
    database.exec("BEGIN");
    try {
      database.exec(sql);
      finish.run(file);
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  }
  function prepare(query) {
    const statement = database.prepare(query);
    const bind = (...args) => ({
      first(column) {
        const row = statement.get(...args);
        return column ? row?.[column] ?? null : row ?? null;
      },
      all() { return {results: statement.all(...args), success: true, meta: {}}; },
      run() {
        const result = statement.run(...args);
        return {success: true, results: [], meta: {changes: result.changes, last_row_id: result.lastInsertRowid}};
      },
      get query() { return query; },
      get inputs() { return args; }
    });
    return Object.assign(bind(), {bind});
  }
  return {
    prepare,
    batch(statements) {
      database.exec("BEGIN");
      try {
        const results = statements.map(statement => {
          if (/^\s*(select|pragma)\b|\breturning\b/i.test(statement.query)) {
            const result = statement.all();
            if (!/^\s*(select|pragma)\b/i.test(statement.query)) {
              result.meta.changes = database.prepare("SELECT changes() AS n").get().n;
            }
            return result;
          }
          return statement.run();
        });
        database.exec("COMMIT");
        return results;
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
    close: () => database.close()
  };
}
