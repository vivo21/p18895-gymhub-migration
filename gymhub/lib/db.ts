// 数据库连接池（alt 实现：事务 helper 支持自定义隔离级别）。
import { Pool, type PoolClient } from "pg";
import fs from "node:fs";

type Holder = { __gymhubPool?: Pool };
const g = globalThis as unknown as Holder;

export const DB_URL =
  process.env.DATABASE_URL || "postgres://postgres:clawhunt123@127.0.0.1:5433/gymhub";

export function getPool(): Pool {
  if (!g.__gymhubPool) {
    g.__gymhubPool = new Pool({ connectionString: DB_URL, max: 10, application_name: "gymhub" });
  }
  return g.__gymhubPool;
}

function logSql(text: string): void {
  const file = process.env.GYMHUB_SQL_LOG;
  if (!file) return;
  try {
    fs.appendFileSync(file, text.replace(/\s+/g, " ").trim() + "\n");
  } catch {
    // 日志不可写时不影响业务
  }
}

export async function query<T = Record<string, any>>(
  text: string,
  params: unknown[] = []
): Promise<T[]> {
  logSql(text);
  const r = await getPool().query(text, params as any[]);
  return r.rows as T[];
}

export async function withTx<T>(
  fn: (client: PoolClient) => Promise<T>,
  isolation?: "READ COMMITTED" | "REPEATABLE READ" | "SERIALIZABLE"
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    if (isolation) await client.query(`SET TRANSACTION ISOLATION LEVEL ${isolation}`);
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export async function txQuery<T = Record<string, any>>(
  client: PoolClient,
  text: string,
  params: unknown[] = []
): Promise<T[]> {
  logSql(text);
  const r = await client.query(text, params as any[]);
  return r.rows as T[];
}
