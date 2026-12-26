const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("overtype-mode status actions", () => {
  const { createRequire } = require("node:module");
  const coreRequire = createRequire(
    require("node:path").join(lumine.application.getResourcePath(), "package.json"),
  );
  const { humanizeKeystroke } = coreRequire("@lumine-code/underscore-plus");
  let main, lease, element, editor, window;
  const menu = () => lumine.contextMenu.templateForElement(element);
  beforeEach(async () => {
    window = lumine.workspace.getMainWindow();
    globalThis.attachToDOM(window.getElement());
    main = (await lumine.packages.activatePackage("overtype-mode")).mainModule;
    editor = await lumine.workspace.open();
    editor.getElement().focus();
    lumine.config.set("overtype-mode.statusBar", true);
    lease = main.consumeWindowStatusBar(
      {
        addRightTile({ item }) {
          element = item;
          window.getElement().appendChild(item);
          return { destroy: () => item.remove() };
        },
      },
      { window },
    );
  });
  afterEach(async () => {
    lease.dispose();
    await lumine.packages.deactivatePackage("overtype-mode");
  });
  it("exposes both checked scopes and routes Shift-click to the current editor", (t) => {
    assert.deepEqual(
      menu().map((item) => item.command),
      ["overtype-mode:toggle-global", "overtype-mode:toggle-editor"],
    );
    const dispatch = t.mock.method(lumine.commands, "dispatch");
    const [tooltip] = lumine.tooltips.findTooltips(element);
    assert.equal(tooltip.options.keyBindingCommand, "overtype-mode:toggle-global");
    assert.equal(tooltip.options.keyBindingExtra, undefined);
    assert.ok(tooltip.getTitle().includes("Click to toggle."));
    element.dispatchEvent(new MouseEvent("click", { button: 2 }));
    assert.equal(main.global, false);
    assert.equal(dispatch.mock.callCount(), 0);
    element.click();
    assert.deepEqual(
      menu().map((item) => item.checked),
      [true, true],
    );
    element.dispatchEvent(new MouseEvent("click", { button: 0, shiftKey: true }));
    assert.deepEqual(
      dispatch.mock.calls.map((call) => call.arguments).map(([, command]) => command),
      menu().map((item) => item.command),
    );
    assert.equal(editor.isOvertypeMode(), false);
    assert.deepEqual(
      menu().map((item) => item.checked),
      [true, false],
    );
  });
  it("retires the menu and mouse handler with its lease", () => {
    lease.dispose();
    assert.deepEqual(menu(), []);
    element.click();
    assert.equal(main.global, false);
  });

  it("shows the editor shortcut without changing the global shortcut", async () => {
    assert.deepEqual(
      menu().map((item) => item.keyBindingLabel),
      [humanizeKeystroke("insert"), humanizeKeystroke("alt-insert")],
    );
    await lumine.workspace.getActivePane().destroyItem(editor, true);
    assert.deepEqual(
      menu().map((item) => item.keyBindingLabel),
      [humanizeKeystroke("insert"), undefined],
    );
  });

  it("does not borrow the active editor's shortcut while another surface has focus", () => {
    const button = document.createElement("button");
    window.getElement().appendChild(button);
    try {
      button.focus();
      assert.equal(lumine.workspace.getActiveTextEditor(), editor);
      assert.deepEqual(
        menu().map((item) => item.keyBindingLabel),
        [humanizeKeystroke("insert"), undefined],
      );
    } finally {
      button.remove();
    }
  });

  it("reports the saved focus editor's mode while another editor is active", async () => {
    const other = await lumine.workspace.open(undefined, { split: "right" });
    other.setOvertypeMode(false);
    editor.setOvertypeMode(true);
    const [global, local] = lumine.contextMenu.templateForEvent(
      { target: element },
      { focusTarget: editor.getElement() },
    );
    assert.equal(lumine.workspace.getActiveTextEditor(), other);
    assert.equal(global.checked, false);
    assert.equal(local.enabled, true);
    assert.equal(local.checked, true);
  });

  it("uses a focused embedded editor's shortcut and disables the local action without one", async () => {
    const fragment = lumine.workspace.buildTextEditor();
    const registration = lumine.textEditors.add(fragment, { role: "fragment" });
    const item = {
      element: document.createElement("div"),
      getTitle: () => "Embedded editor",
      getActiveEmbeddedTextEditor: () => fragment,
    };
    const pane = lumine.workspace.getActivePane();
    try {
      item.element.appendChild(fragment.getElement());
      pane.activateItem(item);
      fragment.getElement().focus();
      lumine.commands.dispatch(element, "overtype-mode:toggle-editor");
      assert.equal(fragment.isOvertypeMode(), true);
      assert.equal(editor.isOvertypeMode(), false);
      assert.equal(menu()[1].checked, true);
      assert.equal(menu()[1].keyBindingLabel, humanizeKeystroke("alt-insert"));
      item.getActiveEmbeddedTextEditor = () => undefined;
      window.getElement().focus();
      assert.equal(menu()[1].enabled, false);
      assert.equal(menu()[1].keyBindingLabel, undefined);
      lumine.commands.dispatch(element, "overtype-mode:toggle-editor");
      assert.equal(editor.isOvertypeMode(), false);
    } finally {
      await pane.destroyItem(item, true);
      registration.dispose();
      fragment.destroy();
    }
  });
});
