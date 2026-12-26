const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Overtype command availability", () => {
  let editor;
  beforeEach(async () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    await lumine.packages.activatePackage("overtype-mode");
  });
  afterEach(async () => {
    editor?.destroy();
    await lumine.packages.deactivatePackage("overtype-mode");
    editor = null;
  });
  it("distinguishes persistent global mode from an editor-dependent toggle", async () => {
    const target = lumine.workspace.getElement();
    assert.equal(lumine.commands.canDispatch(target, "overtype-mode:toggle-global"), true);
    assert.equal(lumine.commands.canDispatch(target, "overtype-mode:toggle-editor"), false);
    editor = await lumine.workspace.open();
    assert.equal(lumine.commands.canDispatch(target, "overtype-mode:toggle-editor"), true);
  });
});
