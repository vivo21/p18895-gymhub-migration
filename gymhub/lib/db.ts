// 数据库连接池（Next.js dev 热更新下复用同一实例，避免连接泄漏）。
// GYMHUB_SQL_LOG 指向文件时逐条追加 SQL 文本，判分器据此统计单次请求的 SQL 条数。
import { Pool, type PoolClient } from "pg";
import fs from "node:fs";

type GlobalHolder = { __gymhubPool?: Pool };
const g = globalThis as unknown as GlobalHolder;

export const DB_URL =
  process.env.DATABASE_URL || "postgres://postgres:clawhunt123@127.0.0.1:5433/gymhub";

export function getPool(): Pool {
  if (!g.__gymhubPool) {
    g.__gymhubPool = new Pool({
      connectionString: DB_URL,
      max: 10,
      application_name: "gymhub"
    });
  }
  return g.__gymhubPool;
}

function logSql(text: string): void {
  const file = process.env.GYMHUB_SQL_LOG;
  if (!file) return;
  try {
    fs.appendFileSync(file, text.replace(/\s+/g, " ").trim() + "\n");
  } catch {
    // 日志写入失败不影响业务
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

// 事务内查询：与 withTx 的客户端一并使用，保证同一请求走同一连接。
export async function txQuery<T = Record<string, any>>(
  client: PoolClient,
  text: string,
  params: unknown[] = []
): Promise<T[]> {
  logSql(text);
  const r = await client.query(text, params as any[]);
  return r.rows as T[];
}

export async function withTx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // 回滚失败交给连接销毁
    }
    throw e;
  } finally {
    client.release();
  }
}
