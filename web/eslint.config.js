// Size rules (files <= 250 lines, functions <= 50) and import rules mirror
// the dependency rules: engine and data never import the React app.
import path from "node:path";
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

const WEB = import.meta.dirname;
const SRC = path.join(WEB, "src");
const APP_LAYERS = ["features", "store", "ui"];
const FRAMEWORKS = ["react", "react-dom", "zustand"];

// Resolves an import to a path under src/ ("@/x", "src/x", "./x", "../x"), or null for packages.
function resolveInSrc(spec, filename) {
  if (spec.startsWith("@/")) return path.join(SRC, spec.slice(2));
  if (spec.startsWith("src/")) return path.join(WEB, spec);
  if (spec.startsWith(".")) return path.resolve(path.dirname(filename), spec);
  return null;
}

function violation(spec, filename, packages) {
  if (packages.some((p) => spec === p || spec.startsWith(`${p}/`))) return `'${spec}' (framework)`;
  const resolved = resolveInSrc(spec, filename);
  if (resolved === null) return null;
  const top = path.relative(SRC, resolved).split(path.sep)[0];
  return APP_LAYERS.includes(top) ? `'${spec}' (src/${top})` : null;
}

// Static imports, re-exports and import("literal") alike.
const layerRule = {
  meta: { type: "problem", schema: [{ type: "array", items: { type: "string" } }] },
  create(context) {
    const packages = context.options[0] ?? [];
    const check = (node) => {
      const source = node.source;
      if (source?.type !== "Literal" || typeof source.value !== "string") return;
      const what = violation(source.value, context.filename, packages);
      if (what) context.report({ node, message: `${what}: engine/ and data/ stay below the app layers.` });
    };
    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
      ImportExpression: check,
    };
  },
};

export default defineConfig(
  { ignores: ["node_modules/", "dist/", "coverage/"] },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    plugins: { layers: { rules: { "no-app-imports": layerRule } } },
    rules: {
      // check_sizes.py counts every raw line, so max-lines does too.
      "max-lines": ["error", { max: 250, skipBlankLines: false, skipComments: false }],
      "max-lines-per-function": ["error", { max: 50, skipBlankLines: true, skipComments: true }],
    },
  },
  {  // plain-JS web components (src/features/explanations): browser globals
    files: ["src/**/*.js"],
    languageOptions: { globals: Object.fromEntries(["window", "document", "customElements", "HTMLElement", "CustomEvent",
      "IntersectionObserver", "matchMedia", "performance", "requestAnimationFrame", "cancelAnimationFrame", "setTimeout",
      "clearTimeout", "addEventListener", "removeEventListener", "CSSStyleSheet", "getComputedStyle"].map((g) => [g, "readonly"])) },
  },
  { files: ["src/engine/**"], rules: { "layers/no-app-imports": ["error", FRAMEWORKS] } },
  { files: ["src/data/**"], rules: { "layers/no-app-imports": ["error", []] } },
);
