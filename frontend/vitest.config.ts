import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    // Run far from Tashkent so any accidental use of the machine time zone shows up as a failure.
    env: { TZ: "America/Los_Angeles" },
  },
});
