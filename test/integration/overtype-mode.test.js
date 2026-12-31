const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const windowService = require("../helpers/window-service");
describe("overtype-mode", () => {
  it("activates and deactivates cleanly", async () => {
    await lumine.packages.activatePackage("overtype-mode");
    assert.equal(lumine.packages.isPackageActive("overtype-mode"), true);
    await lumine.packages.deactivatePackage("overtype-mode");
    assert.equal(lumine.packages.isPackageActive("overtype-mode"), false);
  });

  it("blinks the block outline without resizing the border or transitioning paint", async () => {
    await lumine.packages.activatePackage("overtype-mode");
    const editor = lumine.workspace.buildTextEditor({ autoHeight: false });
    const registration = lumine.textEditors.add(editor, { role: "fragment" });
    const element = editor.getElement();
    element.style.cssText = "width:400px;height:120px;--syntax-cursor-color:rgb(40, 80, 120)";
    globalThis.attachToDOM(element);
    try {
      element.setUpdatedSynchronously(true);
      element.focus();
      editor.setText("abc");
      editor.setOvertypeMode(true);
      const caret = element.querySelector(".cursor");
      assert.ok(caret?.getBoundingClientRect().height > 0);
      const layer = caret.closest(".cursors");
      const style = getComputedStyle(caret);
      const width = style.borderTopWidth;
      const fill = style.backgroundColor;
      const border = style.borderTopColor;
      assert.ok(parseFloat(width) > 0);
      assert.notEqual(fill, "rgba(0, 0, 0, 0)");
      layer.classList.add("is-blinking", "blink-off");
      assert.equal(style.borderTopColor, "rgba(0, 0, 0, 0)");
      assert.equal(style.borderTopWidth, width);
      assert.equal(style.backgroundColor, fill);
      assert.ok(!caret.getAnimations().some((a) => a.transitionProperty?.startsWith("border")));
      layer.classList.remove("is-blinking", "blink-off");
      assert.equal(style.borderTopColor, border);
      assert.equal(style.borderTopWidth, width);
    } finally {
      registration.dispose();
      editor.destroy();
      await lumine.packages.deactivatePackage("overtype-mode");
    }
  });

  it("keeps a menu's editor choice tied to its saved target rather than another active editor", async () => {
    await lumine.packages.activatePackage("overtype-mode");
    const workspaceElement = lumine.views.getView(lumine.workspace);
    globalThis.attachToDOM(workspaceElement);
    const first = await lumine.workspace.open();
    const second = await lumine.workspace.open();
    first.setOvertypeMode(true);
    second.setOvertypeMode(false);
    const state = (command, target) => lumine.commands.getCommandState(command, { target });
    assert.deepEqual(state("overtype-mode:toggle-editor", first.element), {
      type: "checkbox",
      checked: true,
    });
    assert.deepEqual(state("overtype-mode:toggle-editor", second.element), {
      type: "checkbox",
      checked: false,
    });
    assert.deepEqual(state("overtype-mode:toggle-global", first.element), {
      type: "checkbox",
      checked: false,
    });
    await lumine.packages.deactivatePackage("overtype-mode");
  });

  it("stops observing a removed editor and observes it once when re-added", async (t) => {
    const pack = await lumine.packages.activatePackage("overtype-mode");
    const mainModule = pack.mainModule;
    const editor = lumine.workspace.buildTextEditor();
    let registration = lumine.textEditors.add(editor, { role: "fragment" });

    editor.setOvertypeMode(true);
    assert.equal(mainModule.editorSubscriptions.has(editor), true);
    assert.equal(editor.getElement().classList.contains("overtype-cursor"), true);

    registration.dispose();
    assert.equal(mainModule.editorSubscriptions.has(editor), false);
    assert.equal(editor.getElement().classList.contains("overtype-cursor"), false);

    registration = lumine.textEditors.add(editor, { role: "fragment" });
    assert.equal(mainModule.editorSubscriptions.has(editor), true);
    assert.equal(editor.getElement().classList.contains("overtype-cursor"), true);

    t.mock.method(mainModule, "updateEditorClass");
    editor.toggleOvertypeMode();
    assert.equal(mainModule.updateEditorClass.mock.callCount(), 1);

    const editorSubscriptions = mainModule.editorSubscriptions;
    await lumine.packages.deactivatePackage("overtype-mode");
    assert.equal(editorSubscriptions.size, 0);
    assert.equal(editor.getElement().classList.contains("overtype-cursor"), false);

    registration.dispose();
    editor.destroy();
  });

  describe("status-bar edge ownership", () => {
    let mainModule, workspaceElement, containers, edges;

    beforeEach(async () => {
      mainModule = (await lumine.packages.activatePackage("overtype-mode")).mainModule;
      workspaceElement = lumine.views.getView(lumine.workspace);
      globalThis.attachToDOM(workspaceElement);
      lumine.config.set("overtype-mode.statusBar", true);
      containers = [];
      edges = [];
    });

    afterEach(() => {
      for (const edge of edges) edge.dispose();
      for (const container of containers) container.remove();
    });

    function statusBar() {
      const container = document.createElement("div");
      workspaceElement.appendChild(container);
      containers.push(container);
      return {
        container,
        addRightTile({ item }) {
          container.appendChild(item);
          return { destroy: () => item.remove() };
        },
      };
    }

    function connect(service) {
      const edge = mainModule.consumeStatusBar(windowService(service));
      edges.push(edge);
      return edge;
    }

    it("removes only the tile and tooltip belonging to an old provider", (t) => {
      const first = statusBar();
      const second = statusBar();
      const tooltip = t.mock.method(lumine.tooltips, "add");
      const oldEdge = connect(first);
      const oldTooltip = tooltip.mock.calls.at(-1).result;
      const disposeTooltip = t.mock.method(oldTooltip, "dispose");
      connect(second);
      oldEdge.dispose();

      assert.equal(first.container.querySelector(".overtype-mode-icon"), null);
      assert.notEqual(second.container.querySelector(".overtype-mode-icon"), null);
      assert.equal(disposeTooltip.mock.callCount(), 1);
    });

    it("shares a provider's tile until the final edge goes away", () => {
      const service = statusBar();
      const firstEdge = connect(service);
      const secondEdge = connect(service);
      assert.equal(service.container.querySelectorAll(".overtype-mode-icon").length, 1);
      firstEdge.dispose();

      assert.equal(service.container.querySelectorAll(".overtype-mode-icon").length, 1);
      secondEdge.dispose();
      assert.equal(service.container.querySelector(".overtype-mode-icon"), null);
    });

    it("updates every live provider and preserves editor mode through config changes", async () => {
      const first = statusBar();
      const second = statusBar();
      connect(first);
      connect(second);
      const editor = await lumine.workspace.open();
      mainModule.toggleGlobal();
      assert.equal(editor.isOvertypeMode(), true);
      for (const service of [first, second]) {
        assert.equal(service.container.querySelector(".icon").classList.contains("active"), true);
      }
      lumine.config.set("overtype-mode.statusBar", false);
      assert.equal(editor.isOvertypeMode(), true);
      for (const service of [first, second]) {
        assert.equal(service.container.querySelector(".overtype-mode-icon"), null);
      }
      lumine.config.set("overtype-mode.statusBar", true);
      for (const service of [first, second]) {
        assert.equal(service.container.querySelectorAll(".overtype-mode-icon").length, 1);
        assert.equal(service.container.querySelector(".icon").classList.contains("active"), true);
      }
    });

    it("cleans manual edges on deactivation without removing a new generation's tile", async () => {
      const service = statusBar();
      const oldEdge = connect(service);
      await lumine.packages.deactivatePackage("overtype-mode");
      assert.equal(service.container.querySelector(".overtype-mode-icon"), null);
      mainModule = (await lumine.packages.activatePackage("overtype-mode")).mainModule;
      connect(service);
      oldEdge.dispose();

      assert.equal(service.container.querySelectorAll(".overtype-mode-icon").length, 1);
    });

    it("retires a tile returned after its setting was disabled reentrantly", () => {
      const service = statusBar();
      const add = service.addRightTile;
      let first = true;
      service.addRightTile = (options) => {
        const tile = add(options);
        if (first) {
          first = false;
          lumine.config.set("overtype-mode.statusBar", false);
        }
        return tile;
      };
      connect(service);
      assert.equal(service.container.querySelector(".overtype-mode-icon"), null);
      lumine.config.set("overtype-mode.statusBar", true);
      assert.equal(service.container.querySelectorAll(".overtype-mode-icon").length, 1);
    });
  });
});
