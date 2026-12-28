// 判分编排：重建库 → 灌旧库合成数据 → 迁移 up → 构建 → 起服务。
// 判分器不启动旧 Express 服务（旧服务只作只读契约对照）；新站必须独立承接九个旧接口。
import { spawnSync } from "node:child_process";
import pg from "pg";
import fs from "node:fs";
import {
  ADMIN_URL,
  DB,
  PORT,
  SQL_LOG,
  cleanEnv,
  startServer,
  stopServer,
  waitPort
} from "./harness.mts";

const { Client } = pg;

function sh(cmd: string, args: string[], env: NodeJS.ProcessEnv): string {
  const r = spawnSync(cmd, args, {
    cwd: process.cwd(),
    shell: true,
    encoding: "utf8",
    timeout: 600000,
    env
  });
  if ((r.status ?? -1) !== 0) {
    throw new Error(`${cmd} ${args.join(" ")} 失败：\n${r.stdout}\n${r.stderr}`);
  }
  return r.stdout || "";
}

export default async function setup() {
  const admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(
    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
    [DB]
  );
  await admin.query(`DROP DATABASE IF EXISTS ${DB}`);
  await admin.query(`CREATE DATABASE ${DB}`);
  await admin.end();

  const env = cleanEnv();
  sh("node", ["gymhub/scripts/seed.mjs"], env);
  sh("node", ["gymhub/scripts/migrate.js", "up"], env);
  fs.writeFileSync(SQL_LOG, "");
  sh("npm", ["run", "build"], env);

  const child = startServer(PORT);
  if (!(await waitPort(PORT, true, 60000))) {
    throw new Error("被测服务未在 60s 内监听端口（npm start -- --port 失败或构建失败）");
  }

  return async () => {
    await stopServer(child, PORT);
  };
}
