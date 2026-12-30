// Both canvas pages use this after the original response has been saved.
(() => {
  "use strict";
  function hasSubjectAlpha(data) {
    let low = 255, high = 0;
    for (let i = 3; i < data.length; i += 4) {
      low = Math.min(low, data[i]);
      high = Math.max(high, data[i]);
      if (low < 250 && high > low) return true;
    }
    return false;
  }

  // Only infer a matte from two near-binary tones and a clear border polarity.
  // A white background in a normal colour photograph isn't a mask.
  function isMatte({ data, width, height }) {
    let black = 0, white = 0, darkEdge = 0, lightEdge = 0, edge = 0;
    for (let y = 0, i = 0; y < height; y++) {
      for (let x = 0; x < width; x++, i += 4) {
        const hi = Math.max(data[i], data[i+1], data[i+2]);
        const lo = Math.min(data[i], data[i+1], data[i+2]);
        if (data[i+3] < 250 || hi - lo > 12) return false;
        const dark = hi <= 24, light = lo >= 231;
        if (dark) black++;
        if (light) white++;
        if (!x || !y || x === width - 1 || y === height - 1) {
          edge++;
          if (dark) darkEdge++;
          if (light) lightEdge++;
        }
      }
    }
    return black > 0 && white > 0 && black + white >= width * height * .94
      && Math.max(darkEdge, lightEdge) >= edge * .8;
  }

  async function compose(originalUrl, replyUrl, targetSize) {
    let reply, original;
    try {
      const {width, height} = parseSize(targetSize);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d", {willReadFrequently:true});
      reply = await loadImageForCanvas(replyUrl);
      // Inspect only returned pixels. Aspect-fit padding would create false alpha.
      ctx.drawImage(reply.image, 0, 0, width, height);
      const mask = ctx.getImageData(0, 0, width, height);
      if (!hasSubjectAlpha(mask.data)) {
        if (!isMatte(mask)) return null;
        convertOpaqueSegmentationMaskToAlpha(mask);
      }
      original = await loadImageForCanvas(originalUrl);
      drawImageAspectSafe(ctx, original.image, width, height, true);
      const result = ctx.getImageData(0, 0, width, height);
      applyMaskAlphaToOriginal(result, mask);
      if (!hasSubjectAlpha(result.data)) return null;
      ctx.putImageData(result, 0, 0);
      const url = canvas.toDataURL("image/png");
      return url.startsWith("data:image/png;") ? url : null;
    } catch (error) {
      console.warn("PNG cutout unavailable", error?.name);
      return null;
    } finally {
      original?.revoke();
      reply?.revoke();
    }
  }
  window.WandouPngCutout = Object.freeze({compose, hasSubjectAlpha});
})();
