#!/usr/bin/env bash
# p18895 判分器唯一入口：6 个测试文件 32 例。
# 前置条件见 TASK.md：PostgreSQL 在 127.0.0.1:5433（postgres/clawhunt123）。
# 建库、灌旧库数据、迁移、构建、起服务由判分编排自动完成（幂等）。
set -euo pipefail
cd "$(dirname "$0")/.."
npx vitest run --config vitest.config.ts --reporter=verbose
