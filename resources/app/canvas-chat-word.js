// Local OOXML export. The caller supplies decoded, orientation-correct PNG/JPEG data URLs.
(() => {
  'use strict';
  const encoder = new TextEncoder();
  const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const ns = 'http://schemas.openxmlformats.org/';
  const rel = ns + 'officeDocument/2006/relationships';
  const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const xml = value => String(value ?? '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]/gu, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

  const table = Uint32Array.from({length: 256}, (_, n) => {
    for (let k = 0; k < 8; k++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
    return n >>> 0;
  });
  function checksum(data) {
    let n = 0xffffffff;
    for (let i = 0; i < data.length; i++) n = table[(n ^ data[i]) & 255] ^ (n >>> 8);
    return (n ^ 0xffffffff) >>> 0;
  }

  // Standard ZIP, stored entries. Image bytes already have their own compression.
  function pack(files) {
    const local = [], directory = [];
    let offset = 0, size = 0;
    const limit = () => { throw Error('Word 文件过大，请分段导出对话。'); };
    if (files.length >= 65535) limit();
    for (const [path, content] of files) {
      const data = typeof content === 'string' ? encoder.encode(content) : content;
      const name = encoder.encode(path);
      if (offset + 30 + name.length + data.length >= 0xffffffff) limit();
      const header = new Uint8Array(30), h = new DataView(header.buffer);
      h.setUint32(0, 0x04034b50, true);
      h.setUint16(4, 20, true);
      h.setUint16(6, 0x800, true);
      h.setUint16(12, 33, true);
      h.setUint32(14, checksum(data), true);
      h.setUint32(18, data.length, true);
      h.setUint32(22, data.length, true);
      h.setUint16(26, name.length, true);
      const central = new Uint8Array(46), c = new DataView(central.buffer);
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true);
      central.set(header.subarray(4), 6);
      c.setUint32(42, offset, true);
      local.push(header, name, data);
      directory.push(central, name);
      offset += header.length + name.length + data.length;
      size += central.length + name.length;
    }
    if (offset + size + 22 >= 0xffffffff) limit();
    const end = new Uint8Array(22), e = new DataView(end.buffer);
    e.setUint32(0, 0x06054b50, true);
    e.setUint16(8, files.length, true);
    e.setUint16(10, files.length, true);
    e.setUint32(12, size, true);
    e.setUint32(16, offset, true);
    return new Blob([...local, ...directory, end], {type: mime});
  }

  function decodeImage(src) {
    const head = /^data:image\/(png|jpe?g);base64,/i.exec(src);
    if (!head) throw Error('Word 导出需要本地 PNG 或 JPEG 图片。');
    let raw;
    try { raw = atob(src.slice(head[0].length)); }
    catch { throw Error('无法读取图片，请重新载入后再导出。'); }
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    const view = new DataView(bytes.buffer);
    let width = 0, height = 0;
    const ext = head[1].toLowerCase() === 'png' ? 'png' : 'jpeg';
    if (ext === 'png' && bytes.length >= 33 && view.getUint32(0) === 0x89504e47
      && view.getUint32(4) === 0x0d0a1a0a && view.getUint32(12) === 0x49484452) {
      width = view.getUint32(16);
      height = view.getUint32(20);
    } else if (ext === 'jpeg' && bytes[0] === 255 && bytes[1] === 216) {
      // Skip metadata until a JPEG Start Of Frame marker (baseline or progressive).
      let p = 2;
      while (p + 4 <= bytes.length && bytes[p] === 255) {
        while (bytes[p] === 255) p++;
        const marker = bytes[p++];
        if (p + 2 > bytes.length || marker === 0xda || marker === 0xd9) break;
        const length = view.getUint16(p);
        if (length < 2 || p + length > bytes.length) break;
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4,0xc8,0xcc].includes(marker) && length >= 8) {
          height = view.getUint16(p + 3);
          width = view.getUint16(p + 5);
          break;
        }
        p += length;
      }
    }
    if (!(width && height)) throw Error('无法识别导出图片，请重新载入后再导出。');
    const emu = Math.min(9525, 5486400 / width, 6126480 / height);
    return {bytes, ext, cx: Math.max(1, Math.round(width * emu)), cy: Math.max(1, Math.round(height * emu))};
  }

  function paragraph(text, points, color, bold = false, before = 0, keep = false) {
    const value = xml(text).replace(/\r\n?|\n/g, '</w:t><w:br/><w:t xml:space="preserve">')
      .replace(/\t/g, '</w:t><w:tab/><w:t xml:space="preserve">');
    return '<w:p><w:pPr>' + (keep ? '<w:keepNext/>' : '') +
      '<w:spacing w:before="' + before + '" w:after="100" w:line="315" w:lineRule="auto"/></w:pPr>' +
      '<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Microsoft YaHei"/>' +
      (bold ? '<w:b/>' : '') + '<w:color w:val="' + color + '"/><w:sz w:val="' + points * 2 + '"/>' +
      '</w:rPr><w:t xml:space="preserve">' + value + '</w:t></w:r></w:p>';
  }

  function picture(media, serial, name) {
    const extent = ' cx="' + media.cx + '" cy="' + media.cy + '"';
    const attrs = ' id="' + serial + '" name="Picture ' + serial + '" descr="' + xml(name) + '"';
    return '<w:p><w:pPr><w:keepNext/></w:pPr><w:r><w:drawing><wp:inline>' +
      '<wp:extent' + extent + '/><wp:docPr' + attrs + '/>' +
      '<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>' +
      '<a:graphic><a:graphicData uri="' + ns + 'drawingml/2006/picture"><pic:pic>' +
      '<pic:nvPicPr><pic:cNvPr' + attrs + '/><pic:cNvPicPr/></pic:nvPicPr>' +
      '<pic:blipFill><a:blip r:embed="' + media.rid + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
      '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext' + extent + '/></a:xfrm>' +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData>' +
      '</a:graphic></wp:inline></w:drawing></w:r></w:p>';
  }

  function relations(items) {
    return declaration + '<Relationships xmlns="' + ns + 'package/2006/relationships">' +
      items.map(([id, type, target]) => '<Relationship Id="' + id + '" Type="' + rel + '/' +
        type + '" Target="' + target + '"/>').join('') + '</Relationships>';
  }
  window.makeWord = function makeWord(title, entries) {
    const body = [
      paragraph('豌豆工作站    /    对话记录', 10, '197059', true, 0, true),
      paragraph(title || '未命名对话', 19, '192D28', true)
    ];
    const files = [], links = [], seen = new Map();
    let serial = 0;
    for (const entry of entries) {
      body.push(paragraph([entry.role, entry.time].filter(Boolean).join('    '),
        10, entry.role === '用户' ? '3C5264' : '197059', true, 180, true));
      if (entry.text) body.push(paragraph(entry.text, 11, '1D2F2B'));
      for (const img of entry.images || []) {
        if (!seen.has(img.src)) {
          const image = decodeImage(img.src);
          const file = 'media/image' + (seen.size + 1) + '.' + image.ext;
          image.rid = 'rId' + (seen.size + 1);
          links.push([image.rid, 'image', file]);
          files.push(['word/' + file, image.bytes]);
          seen.set(img.src, image);
        }
        const name = img.name || '图片 ' + (serial + 1);
        body.push(picture(seen.get(img.src), ++serial, name), paragraph(name, 9, '637970'));
      }
    }
    const document = declaration + '<w:document xmlns:w="' + ns + 'wordprocessingml/2006/main" xmlns:r="' +
      rel + '" xmlns:wp="' + ns + 'drawingml/2006/wordprocessingDrawing" xmlns:a="' + ns +
      'drawingml/2006/main" xmlns:pic="' + ns + 'drawingml/2006/picture"><w:body>' + body.join('') +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1300" w:right="1350" w:bottom="1300"' +
      ' w:left="1350" w:header="650" w:footer="650" w:gutter="0"/></w:sectPr></w:body></w:document>';
    const types = declaration + '<Types xmlns="' + ns + 'package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>' +
      '<Override PartName="/word/document.xml" ContentType="' + mime + '.main+xml"/></Types>';
    files.push(['[Content_Types].xml', types],
      ['_rels/.rels', relations([['rId1','officeDocument','word/document.xml']])],
      ['word/document.xml', document], ['word/_rels/document.xml.rels', relations(links)]);
    return pack(files);
  };
})();
