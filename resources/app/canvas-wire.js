// The visible stroke and its wider pointer target share the same curve.
window.createCanvasWire = function createCanvasWire(link, disconnect) {
  const svg = name => document.createElementNS('http://www.w3.org/2000/svg', name);
  const group = svg('g');
  const path = svg('path');
  const hit = svg('path');
  const cut = svg('g');
  const circle = svg('circle');
  const mark = svg('path');
  group.classList.add('canvas-wire');
  path.classList.add('line-path');
  hit.classList.add('wire-hit');
  cut.classList.add('line-cut');
  for (const element of [path, cut]) {
    element.dataset.from = link.from;
    element.dataset.to = link.to;
  }
  cut.setAttribute('role', 'button');
  cut.setAttribute('tabindex', '0');
  cut.setAttribute('aria-label', '断开这条连线');
  circle.setAttribute('r', '11');
  mark.classList.add('line-cut-mark');
  mark.setAttribute('d', 'M -3.5 -3.5 L 3.5 3.5 M 3.5 -3.5 L -3.5 3.5');
  cut.append(circle, mark);
  group.append(path, hit, cut);

  const activate = event => {
    event.preventDefault();
    event.stopPropagation();
    disconnect(link.from, link.to);
  };
  // Put the action where the user found the wire, even on very long curves.
  hit.addEventListener('pointermove', event => {
    if (event.buttons || event.pointerType === 'touch') return;
    const matrix = group.getScreenCTM();
    if (!matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    cut.setAttribute('transform', 'translate(' + point.x + ' ' + point.y + ')');
  });
  group.addEventListener('pointerdown', event => event.stopPropagation());
  // Keep a press on the same action while the canvas redraws or scrolls.
  let press;
  cut.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    press = {x:event.clientX, y:event.clientY, id:event.pointerId};
    cut.setPointerCapture(event.pointerId);
  });
  cut.addEventListener('pointercancel', () => { press = null; });
  hit.addEventListener('dblclick', activate);
  cut.addEventListener('click', event => {
    if (event.detail && (!press || Math.hypot(event.clientX-press.x, event.clientY-press.y) > 8)) return;
    press = null;
    activate(event);
  });
  cut.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') activate(event);
  });
  let curve;
  function update(data, from, to) {
    if (curve === data) return;
    curve = data;
    path.setAttribute('d', data);
    hit.setAttribute('d', data);
    cut.setAttribute('transform', 'translate(' + (from.x + to.x) / 2 + ' ' + (from.y + to.y) / 2 + ')');
  }
  return { group, path, cut, update };
};
