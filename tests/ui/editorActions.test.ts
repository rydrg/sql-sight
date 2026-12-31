import { createContext, runInContext } from "node:vm";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";
import { EDITOR_ACTION_IDS, TAB_COMMAND_IDS } from "../../src/ui/logic/editorActions";

/** Stands in for any page object Monaco touches while it loads. It does nothing. */
function inert(): unknown {
  return new Proxy(() => undefined, {
    get: (_target, key) => (key === Symbol.toPrimitive ? () => "" : key === "length" ? 0 : key === Symbol.iterator ? () => [][Symbol.iterator]() : inert()),
    apply: () => inert(),
    set: () => true,
  });
}

/**
 * Loads Monaco with the given imports, bundled as the build does, and returns every action and command it
 * registered. Monaco ignores an unknown action without an error, so only its own registry can tell.
 */
async function registeredIds(features: string): Promise<ReadonlySet<string>> {
  const out = await build({
    stdin: {
      contents: `import "monaco-editor/editor/editor.api";
        ${features}
        import { EditorExtensionsRegistry } from "monaco-editor/editor/browser/editorExtensions";
        import { CommandsRegistry } from "monaco-editor/platform/commands/common/commands";
        globalThis.ids = [...[...EditorExtensionsRegistry.getEditorActions()].map((a) => a.id), ...CommandsRegistry.getCommands().keys()];`,
      resolveDir: "src/ui",
      loader: "js",
    },
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
    outdir: "unused",
    loader: { ".ttf": "empty", ".css": "empty" },
    logLevel: "silent",
  });
  class PageClass {
    readonly stub = true;
  }
  const page: Record<string, unknown> = {
    console, setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask, URL, TextDecoder, TextEncoder, AbortController, performance, crypto,
    navigator: { userAgent: "Chrome/140", language: "en", clipboard: {} },
    document: inert(),
    matchMedia: inert(),
    addEventListener: () => undefined,
    location: { href: "app://local/", search: "" },
    customElements: { get: () => true },
    Element: PageClass, HTMLElement: PageClass, Node: PageClass, Event: PageClass, UIEvent: PageClass, MouseEvent: PageClass, KeyboardEvent: PageClass,
  };
  page["window"] = page;
  page["self"] = page;
  runInContext(out.outputFiles[0]?.text ?? "", createContext(page));
  return new Set(page["ids"] as Iterable<string>);
}

describe("editor actions", () => {
  it("are all registered by the Monaco features the app imports", async () => {
    const ids = await registeredIds('import "./editorFeatures";');
    const used = [...Object.values(EDITOR_ACTION_IDS), ...Object.values(TAB_COMMAND_IDS)];
    expect([...used, "editor.action.triggerSuggest"].filter((id) => !ids.has(id))).toEqual([]);
    // Monaco's own Find would open beside the card of the app.
    expect(ids.has("actions.find")).toBe(false);
  }, 30_000);
  it("are not all there in the bare editor, so this test can fail", async () => {
    const ids = await registeredIds("");
    expect(ids.has(EDITOR_ACTION_IDS.undo)).toBe(true);
    expect(ids.has("editor.action.triggerSuggest")).toBe(false);
  }, 30_000);
});
