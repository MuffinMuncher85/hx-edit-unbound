#!/usr/bin/env node
// Code-line and function-shape audit for first-party application source. The configured
// ESLint max-lines rule is intentionally looser than the SPEC targets, so this script is the
// acceptance evidence for 350/250 lines, 35-line methods and nesting depth 2.

import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASELINE_PATH = path.join(ROOT, "config", "shape-baseline.json");
const SOURCE_ROOT = path.join(ROOT, "src");
const LINE_CEILING = 350;
const SERVICE_CEILING = 250;
const METHOD_CEILING = 35;
const NESTING_CEILING = 2;
const NESTING_NODES = new Set([
  ts.SyntaxKind.IfStatement,
  ts.SyntaxKind.ForStatement,
  ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.WhileStatement,
  ts.SyntaxKind.DoStatement,
  ts.SyntaxKind.SwitchStatement,
  ts.SyntaxKind.TryStatement,
]);

function sourceFiles(folder) {
  const out = [];
  for (const entry of readdirSync(folder)) {
    const full = path.join(folder, entry);
    const relative = path.relative(ROOT, full).split(path.sep).join("/");
    if (statSync(full).isDirectory()) {
      if (relative === "src/renderer/legacy") continue;
      out.push(...sourceFiles(full));
    } else if (/\.tsx?$/.test(entry) && !/\.d\.ts$/.test(entry)) {
      out.push(relative);
    }
  }
  return out;
}

function targetFor(file) {
  const service =
    file.startsWith("src/main/services/") ||
    file.startsWith("src/main/app/") ||
    file.startsWith("src/renderer/workbench/services/");
  return service ? SERVICE_CEILING : LINE_CEILING;
}

function functionName(node, sourceFile) {
  if (ts.isConstructorDeclaration(node)) return "constructor";
  if (
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)
  ) {
    return node.name ? node.name.getText(sourceFile) : null;
  }
  const parent = node.parent;
  if (
    (ts.isVariableDeclaration(parent) || ts.isPropertyDeclaration(parent) || ts.isPropertyAssignment(parent)) &&
    parent.name
  ) {
    return parent.name.getText(sourceFile);
  }
  return null;
}

function isFunctionLike(node) {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isConstructorDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node)
  );
}

function maxNesting(node, depth = 0) {
  let deepest = depth;
  const nextDepth = NESTING_NODES.has(node.kind) ? depth + 1 : depth;
  deepest = Math.max(deepest, nextDepth);
  ts.forEachChild(node, (child) => {
    if (isFunctionLike(child)) return;
    deepest = Math.max(deepest, maxNesting(child, nextDepth));
  });
  return deepest;
}

function codeLines(text) {
  const lines = new Set();
  let inBlock = false;
  const sourceLines = text.split("\n");
  for (let index = 0; index < sourceLines.length; index++) {
    let line = sourceLines[index].trimStart();
    let hasCode = false;
    while (line) {
      if (inBlock) {
        const end = line.indexOf("*/");
        if (end === -1) {
          line = "";
          break;
        }
        inBlock = false;
        line = line.slice(end + 2).trimStart();
        continue;
      }
      if (line.startsWith("//")) break;
      if (line.startsWith("/*")) {
        const end = line.indexOf("*/", 2);
        if (end === -1) {
          inBlock = true;
          line = "";
          break;
        }
        line = line.slice(end + 2).trimStart();
        continue;
      }
      hasCode = true;
      break;
    }
    if (hasCode) lines.add(index);
  }
  return lines;
}

function analyzeFile(file) {
  const text = readFileSync(path.join(ROOT, file), "utf8");
  const tsx = file.endsWith(".tsx");
  const sourceFile = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    tsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const lineSet = codeLines(text);
  const lines = lineSet.size;
  const methods = [];
  function visit(node) {
    if (isFunctionLike(node)) {
      const name = functionName(node, sourceFile);
      if (name) {
        const start = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
        const end = sourceFile.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
        let methodLines = 0;
        for (let line = start - 1; line <= end - 1; line++) {
          if (lineSet.has(line)) methodLines++;
        }
        const depth = maxNesting(node.body ?? node, 0);
        methods.push({ file, method: name, lines: methodLines, depth, line: start });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return { file, lines, target: targetFor(file), methods };
}

function baseline() {
  try {
    return JSON.parse(readFileSync(BASELINE_PATH, "utf8"));
  } catch {
    return { lineBaseline: [], methodBaseline: [] };
  }
}

function key(entry) {
  return `${entry.file}#${entry.method}`;
}

function changedFiles() {
  const args = ["diff", "--name-only", "HEAD", "--", "src"];
  try {
    return new Set(execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim().split("\n").filter(Boolean));
  } catch {
    return new Set();
  }
}

function main() {
  const write = process.argv.includes("--write-baseline");
  const changed = process.argv.includes("--changed") ? changedFiles() : null;
  const files = sourceFiles(SOURCE_ROOT)
    .filter((file) => !changed || changed.has(file))
    .sort();
  const current = baseline();
  const lineBaseline = new Set(current.lineBaseline ?? []);
  const methodBaseline = new Set((current.methodBaseline ?? []).map(key));
  const lineViolations = [];
  const methodViolations = [];
  const methodEntries = [];
  for (const file of files) {
    const result = analyzeFile(file);
    if (result.lines > result.target) lineViolations.push(result);
    for (const method of result.methods) {
      if (method.lines > METHOD_CEILING || method.depth > NESTING_CEILING) {
        methodEntries.push(method);
        if (!methodBaseline.has(key(method))) methodViolations.push(method);
      }
    }
  }
  const newLines = lineViolations.filter((item) => !lineBaseline.has(item.file));
  if (write) {
    const lines = lineViolations.map((item) => item.file).sort();
    const methods = methodEntries
      .map((item) => ({ file: item.file, method: item.method }))
      .sort((left, right) => key(left).localeCompare(key(right)));
    const next = { lineBaseline: lines, methodBaseline: methods };
    writeFileSync(BASELINE_PATH, `${JSON.stringify(next, null, 2)}\n`, "utf8");
    console.log(`wrote ${BASELINE_PATH}: ${lines.length} line allowances, ${methods.length} method exceptions`);
    return 0;
  }
  console.log(`files=${files.length} line-violations=${lineViolations.length} new-line-violations=${newLines.length}`);
  for (const item of newLines) console.log(`LINE ${item.file} ${item.lines}/${item.target}`);
  console.log(`method-violations=${methodEntries.length} new-method-violations=${methodViolations.length}`);
  for (const item of methodViolations) {
    console.log(`SHAPE ${item.file}:${item.line} ${item.method} lines=${item.lines} depth=${item.depth}`);
  }
  return newLines.length || methodViolations.length ? 1 : 0;
}

process.exitCode = main();
