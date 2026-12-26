import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { createDatabase } from './sqlite.mjs';
import { createTursoDatabase } from './turso.mjs';
import { createDynamoDatabase } from './dynamodb.mjs';

export async function createAppDatabase({ env = process.env, sqlitePath, migrationsDir } = {}) {
  const explicit = (env.DB_BACKEND || '').trim().toLowerCase();
  const hasDynamo = Boolean(env.AWS_REGION?.trim() && env.AWS_ACCESS_KEY_ID?.trim() && env.AWS_SECRET_ACCESS_KEY?.trim());
  const hasTurso = Boolean(env.TURSO_DATABASE_URL?.trim() && env.TURSO_AUTH_TOKEN?.trim());

  const backend = explicit || (hasTurso ? 'turso' : 'sqlite');

  if (backend === 'dynamodb') {
    if (!hasDynamo) {
      throw new Error('DB_BACKEND=dynamodb requires AWS_REGION, AWS_ACCESS_KEY_ID, and AWS_SECRET_ACCESS_KEY.');
    }
    return {
      backend: 'dynamodb',
      DB: createDynamoDatabase({
        region: env.AWS_REGION,
        accessKeyId: env.AWS_ACCESS_KEY_ID,
        secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
      }),
    };
  }

  if (backend === 'turso') {
    if (!hasTurso) {
      throw new Error('DB_BACKEND=turso requires TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.');
    }
    return {
      backend: 'turso',
      DB: await createTursoDatabase(env.TURSO_DATABASE_URL, env.TURSO_AUTH_TOKEN, migrationsDir),
    };
  }

  if (backend === 'sqlite') {
    if (sqlitePath && sqlitePath !== ':memory:') {
      await mkdir(dirname(sqlitePath), { recursive: true });
    }
    return {
      backend: 'sqlite',
      DB: await createDatabase(sqlitePath, migrationsDir),
    };
  }

  throw new Error(`Unsupported DB_BACKEND "${explicit}". Use "dynamodb", "turso", or "sqlite".`);
}
