/*
Purpose: Exercises the recording format buttons, native picker wiring, and drop targets.
File Dependencies: src/features/workspace/workspace.tsx.
*/


import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";

const page = await readFile(new URL("../../src/features/workspace/workspace.tsx", import.meta.url), "utf8");
const syntax = ts.createSourceFile("page.tsx", page, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const declarations = new Map();
let dialog;
let welcomeButton;
let workspace;
/** Returns a named JSX attribute from the selected node. */
function attribute(node, name) {
  const item = node.openingElement.attributes.properties.find((property) => ts.isJsxAttribute(property) && property.name.getText(syntax) === name);
  return item?.initializer && ts.isStringLiteral(item.initializer) ? item.initializer.text : null;
}
/** Indexes production syntax nodes used by the harness. */
function collect(node) {
  if (ts.isVariableDeclaration(node) && node.name && ts.isIdentifier(node.name)) declarations.set(node.name.text, node);
  if (ts.isJsxElement(node)) {
    if (node.openingElement.tagName.getText(syntax) === "main") workspace = node;
    if (attribute(node, "id") === "recording-import-dialog") dialog = node;
    if (attribute(node, "className") === "empty-load-prompt") welcomeButton = node;
  }
  ts.forEachChild(node, collect);
}
collect(syntax);
assert.ok(dialog, "find the actual import dialog JSX");
assert.ok(welcomeButton, "find the actual welcome load button JSX");
const require = createRequire(import.meta.url);

/** Transpiles a production snippet and evaluates it with injected bindings. */
function evaluate(code, expression, env) {
  const javascript = ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  return new Function("require", "exports", ...Object.keys(env), `${javascript}\nreturn ${expression};`)(require, {}, ...Object.values(env));
}
/** Returns a production handler bound to the test environment. */
function handler(name, env) {
  const node = declarations.get(name);
  assert.ok(node, `find actual ${name} handler`);
  return evaluate(`const actualHandler = ${node.initializer.getText(syntax)};`, "actualHandler", env);
}
/** Evaluates a JSX callback against the harness bindings. */
function jsxHandler(node, name, env) {
  const attribute = node.openingElement.attributes.properties.find((property) => ts.isJsxAttribute(property) && property.name.getText(syntax) === name);
  assert.ok(attribute?.initializer && ts.isJsxExpression(attribute.initializer), `find actual ${name} JSX callback`);
  return evaluate(`const actualHandler = ${attribute.initializer.expression.getText(syntax)};`, "actualHandler", env);
}
/** Collects matching React elements, including nested children. */
function elements(tree, predicate) {
  if (Array.isArray(tree)) return tree.flatMap((child) => elements(child, predicate));
  if (!tree || typeof tree !== "object") return [];
  return [...(predicate(tree) ? [tree] : []), ...elements(tree.props?.children, predicate)];
}
/** Flattens rendered React children to their visible text. */
function text(tree) {
  if (Array.isArray(tree)) return tree.map(text).join(" ");
  if (typeof tree === "string" || typeof tree === "number") return String(tree);
  return tree?.props ? text(tree.props.children) : "";
}
/** Finds the matching button in the rendered import controls. */
function button(tree, name) {
  const found = elements(tree, (node) => node.type === "button" && (node.props["aria-label"] === name || text(node).trim() === name))[0];
  assert.ok(found, `find button ${name}`);
  return found;
}
/** Provides a React state pair whose updates are observable in the test. */
function state(env, key, initial) {
  env[key] = initial;
  env[`set${key[0].toUpperCase()}${key.slice(1)}`] = (value) => { env[key] = typeof value === "function" ? value(env[key]) : value; };
}
/** Sets up controlled inputs and captures state or output from the code under test. */
function harness(options = {}) {
  const actions = [];
  const env = {
    useCallback: (callback) => callback,
    pendingDat: null, importBusy: false, importBusyRef: { current: false },
    guidedImportReady: false, folderIndexAbortRef: { current: null }, folderPreparing: false, folderPreparingRef: { current: false },
    directoryConfirmationRef: { current: null },
    guidedFilesInputRef: { current: null },
    guidedDirectoryInputRef: { current: null },
    pickedRecordingFormatRef: { current: null },
    fileDragDepthRef: { current: 0 },
    handleDroppedRecordingFiles: (...args) => actions.push(["dropped", ...args]),
    handleSelectedRecordingFiles: (...args) => actions.push(["selected", ...args]),
    DirectoryImportFailures: () => null,
  };
  for (const [key, value] of Object.entries({ showImport: false, importChoice: null, fileDragActive: false,
    stagedDirectoryPlan: null, stagedImportFiles: [], uploadError: null, reviewerProfileId: "",
    pendingAnnotationCsv: null, portableReviewFile: null, pendingDat: null, pendingLegacyMatFile: null, pendingLegacyMeta: null, pendingImportFiles: [] })) state(env, key, value);
  Object.assign(env, options);
  env.setShowImportOpen = (open) => { env.showImport = open; };
  env.setShowImport = (open) => handler("setShowImport", env)(open);
  env.cancelRecordingImport = () => handler("cancelRecordingImport", env)();
  env.chooseImportType = (format) => handler("chooseImportType", env)(format);
  env.openImportPicker = (...args) => handler("openImportPicker", env)(...args);
  env.handleRecordingPickerChange = (event) => handler("handleRecordingPickerChange", env)(event);
  return {
    env, actions,
    render: () => evaluate(`const render = () => (${dialog.getText(syntax)});`, "render()", env),
    welcome: () => evaluate(`const render = () => (${welcomeButton.getText(syntax)});`, "render()", env),
  };
}

test("the initial load dialog presents only the format actions", () => {
  const ui = harness();
  ui.welcome().props.onClick();
  assert.equal(ui.env.showImport, true);
  const tree = ui.render();
  assert.equal(text(tree).replace(/\s+/g, " ").trim(), "× What file type? EDF / EDF+ MAT + DAT MAT");
  const buttons = elements(tree, (node) => node.type === "button");
  assert.deepEqual(buttons.map((node) => node.props["aria-label"] ?? text(node)), ["Close", "EDF / EDF+", "MAT + DAT", "MAT"]);
  assert.ok(buttons.slice(1).every((node) => node.props["aria-pressed"] === false && !node.props.disabled));
  const inputs = elements(tree, (node) => node.type === "input");
  assert.equal(inputs.length, 2);
  assert.equal(inputs[0].props.type, "file");
  assert.equal(inputs[0].props.hidden, true);
  assert.equal(inputs[0].props.multiple, true);
});

for (const [format, label] of [["edf", "EDF / EDF+"], ["mat-dat", "MAT + DAT"], ["mat", "MAT"]]) {
  for (const [name, fromDirectory] of [["Files", false], ["Folder", true]]) {
    test(`${label} offers ${name.toLowerCase()} and opens the selection with that format`, () => {
      const ui = harness();
      let opened = 0;
      const input = { accept: ".old", value: "old-path", multiple: false, click: () => {
        assert.equal(ui.env.pickedRecordingFormatRef.current, format);
        assert.equal(input.accept, "", "companions and generic file types remain visible");
        assert.equal(input.value, "");
        assert.equal(input.multiple, true);
        opened += 1;
      } };
      const existing = ui.render();
      button(existing, label).props.onClick();
      assert.equal(opened, 0);
      const tree = ui.render();
      assert.equal(button(tree, label).props["aria-pressed"], true);

      const choices = elements(tree, (node) => node.type === "input");
      const picker = choices[fromDirectory ? 1 : 0];
      if (fromDirectory) picker.props.ref(input);
      else ui.env.guidedFilesInputRef.current = input;
      assert.equal(Boolean(input.webkitdirectory), fromDirectory);
      assert.equal(button(tree, name).props.onClick(), undefined);
      assert.equal(opened, 1, "opens the native picker within the click");
      const files = [new File([], "example.edf")];
      const target = { ...input, files, value: "new-path" };
      picker.props.onChange({ target });
      assert.equal(target.value, "");
      assert.notEqual(ui.actions[0][1], files, "take a snapshot of the native selection");
      assert.deepEqual(ui.actions, [["selected", files, fromDirectory, format]]);
    });
  }
}

test("a cancelled picker keeps the folder format and an unfinished pair", () => {
  const partial = [new File([], "recording.mat")];
  const ui = harness({ importChoice: "mat-dat", stagedImportFiles: partial });
  ui.env.guidedFilesInputRef.current = { click() {} };
  button(ui.render(), "MAT + DAT").props.onClick();
  ui.env.handleRecordingPickerChange({ target: { files: [], value: "" } });
  assert.equal(ui.env.importChoice, "mat-dat");
  assert.equal(ui.env.stagedImportFiles, partial);
  assert.match(text(ui.render()), /Choose the matching MAT or DAT file/);
  assert.deepEqual(ui.actions, []);
  button(ui.render(), "MAT").props.onClick();
  assert.deepEqual(ui.env.stagedImportFiles, [], "standalone MAT never inherits an unfinished pair");
});

test("incomplete folders keep their skip report without an open action", () => {
  const plan = { format: "mat-dat", recordings: [], supportingFiles: [],
    missingCompanions: [{ filePath: "root/recording.dat", expectedPath: "root/recording.mat" }] };
  const ui = harness({ stagedDirectoryPlan: plan });
  const tree = ui.render();
  assert.match(text(tree), /No complete MAT \+ DAT pairs found/);
  const report = elements(tree, (node) => node.type === ui.env.DirectoryImportFailures)[0];
  assert.equal(report.props.plan, plan);
  assert.equal(report.props.initiallyOpen, true);
  assert.equal(elements(tree, (node) => node.type === "button").length, 4);
});

test("busy preparation disables the picker and displays progress without another confirmation", () => {
  const ui = harness({ folderPreparing: true, folderPreparingRef: { current: true } });
  ui.env.guidedFilesInputRef.current = { click: () => assert.fail("cannot start another import") };
  const tree = ui.render();
  assert.match(text(tree), /Loading…/);
  assert.ok(elements(tree, (node) => node.type === "button" || node.type === "input").every((node) => node.props.disabled));
  button(tree, "EDF / EDF+").props.onClick();
  assert.equal(ui.env.importChoice, null);
});

/** Creates a drop event whose routing and propagation can be checked. */
function dropEvent(types = ["Files"]) {
  const calls = { prevented: 0, stopped: 0 };
  return { calls, dataTransfer: { types },
    preventDefault: () => { calls.prevented += 1; }, stopPropagation: () => { calls.stopped += 1; } };
}

test("folders can drop on the workspace and loader while DAT layout accepts file companions only", () => {
  for (const surface of [workspace, dialog]) for (const pendingDat of [null, { name: "signal.dat" }]) {
    const ui = harness({ pendingDat, importChoice: "edf" });
    const event = dropEvent();
    jsxHandler(surface, "onDrop", ui.env)(event);
    assert.deepEqual(event.calls, { prevented: 1, stopped: surface === dialog ? 1 : 0 });
    assert.deepEqual(ui.actions, [["dropped", event.dataTransfer, !pendingDat]]);
  }
});

test("drop handlers ignore label drags and concurrent imports", () => {
  for (const surface of [workspace, dialog]) {
    const ui = harness();
    const label = dropEvent(["application/neurotrace-label", "text/plain"]);
    jsxHandler(surface, "onDrop", ui.env)(label);
    assert.deepEqual(label.calls, { prevented: 0, stopped: 0 });
    ui.env.importBusyRef.current = true;
    jsxHandler(surface, "onDrop", ui.env)(dropEvent());
    assert.deepEqual(ui.actions, []);
  }
});

test("closing the picker clears its format, unused files, and failure plan", () => {
  const ui = harness({ showImport: true, importChoice: "mat-dat", stagedDirectoryPlan: { recordings: [] },
    pendingDat: new File([], "pending.dat"), stagedImportFiles: [{ name: "one.mat" }] });
  const target = {};
  jsxHandler(dialog.parent, "onMouseDown", ui.env)({ target, currentTarget: target });
  assert.equal(ui.env.showImport, false);
  assert.equal(ui.env.importChoice, null);
  assert.equal(ui.env.stagedDirectoryPlan, null);
  assert.equal(ui.env.pendingDat, null);
  assert.deepEqual(ui.env.stagedImportFiles, []);
});
