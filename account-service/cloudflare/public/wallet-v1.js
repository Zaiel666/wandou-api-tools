'use strict';

(() => {
  const plans = [
    {name:'体验', amount:9.9, bonus:101, tone:'starter'},
    {name:'轻量', amount:59, bonus:602},
    {name:'进阶', amount:199, bonus:2030, tone:'featured'},
    {name:'专业', amount:699, bonus:7131},
    {name:'旗舰', amount:999, bonus:9990, tone:'flagship'}
  ];
  const format = new Intl.NumberFormat('zh-CN');
  const $ = selector => document.querySelector(selector);
  function text(tag, value, className) {
    const node = document.createElement(tag);
    node.textContent = value;
    if (className) node.className = className;
    return node;
  }
  const purchased = amount => Math.round(amount * 10);

  function renderPlan(plan) {
    const base = purchased(plan.amount);
    const card = text('article', '', 'recharge-plan');
    if (plan.tone) card.dataset.tone = plan.tone;
    const heading = text('header', '', 'recharge-plan-header');
    heading.append(text('h2', plan.name));
    if (plan.tone === 'featured') heading.append(text('span', '推荐', 'recharge-recommended'));
    const price = text('p', '', 'recharge-price');
    price.append(text('span', '¥'), text('strong', format.format(plan.amount)));
    const total = text('p', '', 'recharge-total');
    const credits = text('strong', format.format(base + plan.bonus));
    credits.append(text('small', ' 算力'));
    total.append(text('span', '预计到账'), credits);
    const breakdown = text('dl', '', 'recharge-breakdown');
    for (const [label, value] of [['购买算力', format.format(base)], ['赠送算力', '+' + format.format(plan.bonus)]]) {
      const item = text('div', '');
      item.append(text('dt', label), text('dd', value));
      breakdown.append(item);
    }
    const button = text('button', '暂未开放', 'recharge-action');
    button.type = 'button';
    button.disabled = true;
    button.setAttribute('aria-describedby', 'recharge-status');
    card.append(heading, price, total, breakdown, button);
    return card;
  }

  $('#recharge-plans').replaceChildren(...plans.map(renderPlan));
  const amount = $('#recharge-amount');
  const slider = $('#recharge-range');
  const help = $('#recharge-amount-help');
  const min = Number(amount.min);
  const max = Number(amount.max);
  let selected = Number(amount.value);
  const presets = [59, 199, 499, 699, 999].map(value => {
    const button = text('button', '¥' + format.format(value));
    button.type = 'button';
    button.dataset.amount = value;
    button.addEventListener('click', () => setAmount(value));
    return button;
  });
  $('#recharge-presets').append(...presets);

  function showAmount(value) {
    const base = purchased(value);
    $('#recharge-base').textContent = format.format(base);
    $('#recharge-bonus').textContent = '+' + format.format(base);
    $('#recharge-total').value = format.format(base * 2);
    slider.value = value;
    slider.setAttribute('aria-valuetext', value + ' 元');
    for (const button of presets) button.setAttribute('aria-pressed', String(Number(button.dataset.amount) === value));
  }

  function setAmount(value) {
    selected = Math.min(max, Math.max(min, Math.round(value)));
    amount.value = selected;
    amount.removeAttribute('aria-invalid');
    help.textContent = '可选 ¥59–¥999，按整数元输入。';
    showAmount(selected);
  }

  amount.addEventListener('input', () => {
    if (!Number.isFinite(amount.valueAsNumber) || !amount.validity.valid) {
      amount.setAttribute('aria-invalid', 'true');
      help.textContent = '请输入 ¥59–¥999 内的整数金额。';
      return;
    }
    selected = amount.valueAsNumber;
    amount.removeAttribute('aria-invalid');
    help.textContent = '可选 ¥59–¥999，按整数元输入。';
    showAmount(selected);
  });
  amount.addEventListener('change', () => {
    setAmount(Number.isFinite(amount.valueAsNumber) ? amount.valueAsNumber : selected);
  });
  amount.addEventListener('blur', () => {
    if (amount.hasAttribute('aria-invalid')) setAmount(selected);
  });
  slider.addEventListener('input', () => setAmount(slider.valueAsNumber));
  setAmount(selected);
})();
