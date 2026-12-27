import type { NextConfig } from "next";
import { createRequire } from "node:module";
import { dirname, relative, resolve } from "node:path";

// CodeMirror extensions must share the same state and view instances. Resolve
// the compatible versions already installed with codemirror's dependencies.
const require = createRequire(import.meta.url);
const editorRequire = createRequire(require.resolve("codemirror"));
const commandsRequire = createRequire(
  editorRequire.resolve("@codemirror/commands"),
);
const lintRequire = createRequire(editorRequire.resolve("@codemirror/lint"));
function editorAlias(path: string): string {
  const esm = resolve(dirname(path), "index.js");
  return "./" + relative(process.cwd(), esm).replaceAll("\\", "/");
}

const nextConfig: NextConfig = {
  allowedDevOrigins: ["192.168.1.33", "127.0.0.1"],
  turbopack: {
    resolveAlias: {
      "@codemirror/state": editorAlias(
        commandsRequire.resolve("@codemirror/state"),
      ),
      "@codemirror/view": editorAlias(lintRequire.resolve("@codemirror/view")),
    },
  },
};
export default nextConfig;
