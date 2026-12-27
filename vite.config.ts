import { execSync } from "node:child_process";
import { defineConfig } from "vitest/config";

function readBuildHash(): string {
	try {
		return execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
	} catch {
		return "dev";
	}
}

const buildTimeUtc = `${new Date().toISOString().replace("T", " ").slice(0, 16)} UTC`;

export default defineConfig({
	base: "./",
	define: {
		__BUILD_HASH__: JSON.stringify(readBuildHash()),
		__BUILD_TIME__: JSON.stringify(buildTimeUtc),
	},
	test: {
		include: ["tests/**/*.test.ts"],
	},
});
