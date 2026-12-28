import { defineConfig } from "vitest/config";

// 判分器配置：六个测试文件共用同一个数据库与同一个被测服务，必须串行。
export default defineConfig({
  test: {
    include: ["verifier/*.test.ts"],
    globalSetup: ["verifier/global-setup.mts"],
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 300000
  }
});
