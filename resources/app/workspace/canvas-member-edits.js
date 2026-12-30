// The member endpoint accepts a list of image references, not separate mask or markup files.
// Work on request-only copies. Output compositing must still use the original unmarked pixels.
(() => {
  "use strict";
  const referenceLimit = 6;
  function bounded(width, height) {
    const scale = Math.min(1, 1024 / Math.max(width, height));
    return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
  }

  async function positionGuide(reference, signal) {
    const markup = Boolean(reference.markupUrl);
    const mask = reference.maskSelectionUrl || reference.maskUrl;
    if (markup && mask) throw Error("圈画标注与遮罩不能同时使用，请选择一种编辑方式。");
    const original = await loadImageForCanvas(reference.url);
    let overlay;
    const canvas = document.createElement("canvas");
    try {
      signal?.throwIfAborted();
      overlay = await loadImageForCanvas(reference.markupUrl || mask);
      signal?.throwIfAborted();
      [canvas.width, canvas.height] = bounded(original.image.naturalWidth, original.image.naturalHeight);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(overlay.image, 0, 0, canvas.width, canvas.height);
      if (!markup) {
        // The brush selection is opaque inside the edit. Old API masks are transparent there.
        ctx.globalCompositeOperation = reference.maskSelectionUrl ? "source-in" : "source-out";
        ctx.fillStyle = "rgba(255,0,225,.65)";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.globalCompositeOperation = "destination-over";
      ctx.drawImage(original.image, 0, 0, canvas.width, canvas.height);
      return { url: canvas.toDataURL("image/png") };
    } finally {
      overlay?.revoke();
      original.revoke();
      canvas.width = canvas.height = 1;
    }
  }

  async function prepare(node, signal) {
    const { references, prompt } = node;
    signal?.throwIfAborted();
    if (node.type === "outpaint") {
      const target = node._targetSize || outpaintTargetFrame(references?.[0], node.outpaintDirection,
        node.outpaintAmount, node.outpaintCustomInsets).size;
      const {width, height} = parseSize(target);
      const guide = await createOutpaintGuide(references?.[0], bounded(width, height).join("x"),
        node.outpaintDirection, node.outpaintAmount, node.outpaintCustomInsets);
      signal?.throwIfAborted();
      return { references: [{ url: guide.imageUrl, memberEditPng: true }], prompt };
    }
    if (node.type !== "generator" || !Array.isArray(references) || references.length > referenceLimit)
      return { references, prompt };
    const prepared = references.slice();
    const notes = [];
    for (const [index, ref] of references.entries()) {
      // Batch comments already have coordinates and, when needed, a numbered guide.
      if (ref?._annotationMask || !(ref?.markupUrl || ref?.maskSelectionUrl || ref?.maskUrl)) continue;
      const guide = await positionGuide(ref, signal);
      // Preserve the original reference numbering even when all six slots are in use.
      const slot = prepared.length < referenceLimit ? prepared.length : index;
      prepared[slot] = guide;
      const position = ref.markupUrl ? "红色圈画、箭头或笔迹" : "洋红色遮罩选区";
      notes.push(`第${slot + 1}张图的${position}仅指示第${index + 1}张图的修改位置。请按要求局部修改，保留其他区域，输出中去掉所有定位标记。`);
    }
    return { references: prepared, prompt: notes.length ? [prompt, ...notes].filter(Boolean).join("\n") : prompt };
  }
  window.WandouMemberEdits = Object.freeze({prepare});
})();
