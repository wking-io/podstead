import ts from "typescript";
import postcss from "postcss";
import { Effect, FileSystem } from "effect";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { resolve } from "node:path";

const components = new Set([
  "text",
  "button",
  "input",
  "badge",
  "banner",
  "collapsible",
  "layer-card",
]);

export function checkTsx(text, file) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const errors = [];

  const fail = (node, message) =>
    errors.push(
      `${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${message}`,
    );

  function checkImport(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const module = node.moduleSpecifier.text;

      if (
        module.startsWith("@cloudflare/kumo") &&
        !components.has(module.replace("@cloudflare/kumo/components/", ""))
      ) {
        fail(
          node,
          "Use a reviewed Kumo component subpath; deprecated/broad imports are not allowed.",
        );
      }

      if (
        module.endsWith(".css") &&
        module !== "@podstead/ui/style.css" &&
        module !== "../../../packages/ui/src/style.css"
      ) {
        fail(node, "Extend the shared stylesheet instead of adding view CSS.");
      }
    }
  }

  function checkTypography(node, attrs) {
    const variant = attrs.get("variant")?.initializer;

    if (
      variant &&
      ts.isStringLiteral(variant) &&
      !["heading", "secondary", "body"].includes(variant.text)
    ) {
      fail(node, "Use the approved Kumo typography roles.");
    }

    if (variant && ts.isStringLiteral(variant) && variant.text === "heading" && !attrs.has("as")) {
      fail(node, "A heading needs an explicit semantic element.");
    }
  }

  function checkClassName(classes) {
    const check = (child) => {
      if (
        ts.isStringLiteral(child) &&
        child.text.split(/\s+/).some((c) => c && !/^podstead-[\w-]+$/.test(c))
      ) {
        fail(
          child,
          "Use shared podstead-* classes; arbitrary utility styles require a reviewed foundation change.",
        );
      }

      ts.forEachChild(child, check);
    };

    check(classes);
  }

  function checkTagSemantics(node, tag, attrs) {
    if ((tag === "Button" || tag === "LinkButton") && !attrs.has("variant")) {
      fail(node, "Choose an explicit action variant.");
    }

    if (tag === "Text") {
      checkTypography(node, attrs);
    }

    if (tag === "a") {
      fail(node, "Use Kumo LinkButton or ExternalLink instead of raw anchor tags.");
    }

    if (/^h[1-6]$/.test(tag) && !(file.endsWith("composition.tsx") && tag === "h3")) {
      fail(node, "Use ResourceHeader, Section, or Kumo Text for heading typography.");
    }
  }

  function checkElement(node) {
    if (!ts.isJsxOpeningElement(node) && !ts.isJsxSelfClosingElement(node)) {
      return;
    }

    const tag = node.tagName.getText(source);

    const attrs = new Map(
      node.attributes.properties.filter(ts.isJsxAttribute).map((a) => [a.name.getText(source), a]),
    );

    if (attrs.has("style")) {
      fail(attrs.get("style"), "Inline styles bypass the shared design tokens.");
    }

    checkTagSemantics(node, tag, attrs);
    const classes = attrs.get("className");

    if (classes) {
      checkClassName(classes);
    }
  }

  const visit = (node) => {
    checkImport(node);
    checkElement(node);

    ts.forEachChild(node, visit);
  };

  visit(source);

  return errors;
}

export function checkCss(text, file, foundation) {
  const errors = [];
  const known = new Set([...foundation.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  const css = postcss.parse(text, { from: file });
  css.walkDecls((decl) => {
    if (decl.prop.startsWith("--podstead-")) {
      known.add(decl.prop);
    }
  });
  css.walkDecls((decl) => {
    const fail = (message) => errors.push(`${file}:${decl.source.start.line}: ${message}`);

    for (const [, token] of decl.value.matchAll(/var\(\s*(--[\w-]+)/g)) {
      if (!known.has(token)) {
        fail(`Unknown installed token ${token}.`);
      }
    }

    if (/(?:#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab)\s*\()/i.test(decl.value)) {
      fail("Literal colors bypass semantic Kumo tokens.");
    }

    if (
      /^(?:color|background(?:-color)?|border(?:-(?:top|right|bottom|left))?-color)$/.test(
        decl.prop,
      ) &&
      !/^(?:var\(|transparent$|currentColor$|inherit$|none$)/i.test(decl.value)
    ) {
      fail("Use a semantic color token.");
    }

    if (decl.prop === "letter-spacing" && !["normal", "0"].includes(decl.value)) {
      fail("Use normal tracking.");
    }

    if (
      decl.prop === "font-size" &&
      !["var(--text-base)", "13px", "12px", "16px"].includes(decl.value)
    ) {
      fail("Use the documented type roles or a reviewed mobile/technical-value exception.");
    }
  });

  return errors;
}

const sources = Effect.fn(function* (dir) {
  const fs = yield* FileSystem.FileSystem;
  const entries = yield* fs.readDirectoryEntries(dir);

  const nested = yield* Effect.forEach(
    entries,
    (entry) =>
      entry.type === "Directory"
        ? sources(`${dir}/${entry.name}`)
        : Effect.succeed([`${dir}/${entry.name}`]),
    { concurrency: "unbounded" },
  );

  return nested.flat();
});

export const checkUi = Effect.fn(function* () {
  const fs = yield* FileSystem.FileSystem;

  const files = (yield* Effect.forEach(["packages/ui/src", "apps/task-ui/src"], sources, {
    concurrency: "unbounded",
  })).flat();

  const styles = yield* sources("node_modules/@cloudflare/kumo/dist/styles");

  const foundation = (yield* Effect.forEach(
    styles.filter((file) => file.endsWith(".css")),
    (file) => fs.readFileString(file),
    { concurrency: "unbounded" },
  )).join("\n");

  const errors = [];

  for (const file of files) {
    const text = yield* fs.readFileString(file);

    if (/\.tsx?$/.test(file)) {
      errors.push(...checkTsx(text, file));
    }

    if (file.endsWith(".css")) {
      if (file !== "packages/ui/src/style.css") {
        errors.push(`${file}: CSS belongs in the shared foundation.`);
      }

      errors.push(...checkCss(text, file, foundation));
    }
  }

  return errors;
});

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  NodeRuntime.runMain(
    checkUi().pipe(
      Effect.provide(NodeServices.layer),
      Effect.tap((errors) =>
        Effect.sync(() => {
          if (errors.length) {
            console.error(errors.join("\n"));
            process.exitCode = 1;
          } else {
            console.log("UI imports, typography, action variants and semantic tokens passed.");
          }
        }),
      ),
    ),
  );
}
