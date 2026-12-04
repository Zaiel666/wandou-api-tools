const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.resolve(__dirname, "../app/ai-node-canvas.html"), "utf8");

assert.match(source, /width:\s*16px;[\s\S]*?height:\s*16px;/, "reference corner controls should be smaller");
assert.match(source, /原图独立保留/);
assert.match(source, /保存编辑/);
assert.match(source, /let paintOriginalCanvas = document\.createElement\("canvas"\)/);
assert.match(source, /let paintSelectionCanvas = document\.createElement\("canvas"\)/);
assert.match(source, /reference\.maskUrl = createApiMaskDataUrl/);
assert.match(source, /reference\.maskSelectionUrl = paintSelectionCanvas\.toDataURL/);
assert.doesNotMatch(source, /refs\[activeLightbox\.refIndex\]\.url = paintCanvas\.toDataURL/, "mask painting must not overwrite the original reference");
assert.match(source, /form\.append\("mask", maskFile, "mask\.png"\)/);
assert.match(source, /referenceToPngFile\(reference, index, maskedReference\.maskWidth, maskedReference\.maskHeight\)/);
assert.doesNotMatch(source, /input_fidelity\s*=/);
assert.match(source, /只允许修改遮罩透明区域/);
assert.match(source, /composeMaskedEditImage\(rawUrl, maskedReference, targetSize\)/);
assert.match(source, /const mix = selectionData\.data\[index \+ 3\] \/ 255/);
const serialize = source.slice(source.indexOf("async function serializeNodeForStorage("), source.indexOf("function isLargeDataUrl(",source.indexOf("async function serializeNodeForStorage(")));
const serializer = require("node:vm").runInNewContext(serialize+"; serializeNodeForStorage", {persistMediaValue: async value => value ? "saved:"+value : ""});
require("node:test")("mask and original are serialized independently during receipt",async()=>{
  const n={receivingImageUrl:"https://example.invalid/result",mediaUrl:"https://example.invalid/result",references:[{url:"image",maskUrl:"mask",maskSelectionUrl:"selection"}]};
  const copy=await serializer(n); assert.equal(copy.mediaUrl,n.mediaUrl); assert.equal(copy.references[0].url,"saved:image");
  assert.equal(copy.references[0].maskUrl,"saved:mask");assert.equal(copy.references[0].maskSelectionUrl,"saved:selection"); assert.equal(n.references[0].maskUrl,"mask");
});
assert.match(source, /maskSelectionUrl: await resolveLoadedMedia\(item\.maskSelectionUrl, mediaCache\)/);
assert.match(source, /touch-action:\s*none/, "touch gestures must not interrupt mask painting");
assert.match(source, /id="paintBrush"[\s\S]*?>画笔<\/button>/, "brush should have its own tool button");
assert.match(source, /id="paintErase"[\s\S]*?>橡皮擦<\/button>/, "eraser should have its own tool button");
assert.match(source, /paintBrush\.addEventListener\("click"[\s\S]*?setPaintEraseMode\(false\)/, "brush button should explicitly select paint mode");
assert.match(source, /paintErase\.addEventListener\("click"[\s\S]*?setPaintEraseMode\(true\)/, "eraser button should explicitly select erase mode");
assert.match(source, /id="paintSize"[^>]*max="160"[^>]*value="24"/, "brush slider should support a visibly larger brush");
assert.match(source, /\.lightbox-tools button[\s\S]*?white-space:\s*nowrap/, "toolbar labels should stay horizontal");
assert.match(source, /function drawPaintDot\(point\)/, "a tap must create or erase a visible dot");
assert.match(source, /paintCanvas\.addEventListener\("lostpointercapture", finishPaintStroke\)/, "interrupted pointers must finish cleanly");
assert.match(source, /const loadToken = \+\+paintLoadToken/, "stale asynchronous image loads must not replace the active reference");

console.log("PASS: reference painting is stored as a separate API mask and composited only inside the selection");
