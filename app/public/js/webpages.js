// Website-only pages linked from the web sidebar: voucher lists by type, reorder list, product profit,
// bank cheques (received / issued, clear, bounce, cancel), expiry report (batches) and backup & security.
import { $, $$, esc, ic, chev, api, S, can, sheet, picker, hud, fail, route, go, page, rs, rs2, n2, qty as fq, fd, nice, today, reloadBoot, actionSheet, confirmBox } from './core.js';
import { filterBar, wireFilters, initF, table, exportCSV, printTable, actions, rng, money } from './registers.js';
import { afterSubmit } from './approvals.js';

const loading = '<div class="loading"><span class="spin"></span></div>';
const st = (cls, t) => `<span class="badge ${cls}">${esc(t)}</span>`;
const accName = code => nice((S.boot.accounts.find(a => a.code === code) || {}).name || code || '');
const banks = () => S.boot.accounts.filter(a => a.grp === 'Cash & Bank' && a.code !== '1000');

/* ---------- vouchers by type ---------- */
const VT = { bp: ['Bank Payment', 'Bank Payment Vouchers', 'BPV'], br: ['Bank Receipt', 'Bank Receipt Vouchers', 'BRV'], cp: ['Cash Payment', 'Cash Payment Vouchers', 'CPV'], cr: ['Cash Receipt', 'Cash Receipt Vouchers', 'CRV'], jv: ['Journal', 'Journal Vouchers', 'JV'] };
const VF = {};
route(/^vouchers\/(bp|br|cp|cr|jv)$/, async (v, k) => {
  const [type, title] = VT[k]; if (!VF[k]) VF[k] = initF({}, 'month'); const F = VF[k];
  const body = page(v, { title, sub: `${type} vouchers — date-wise, search, Excel / PDF`, right: `<button class="nbtn" data-new aria-label="New ${type.toLowerCase()}">${ic('plus')}</button>` });
  body.innerHTML = `<div data-f>${filterBar(F, { search: true })}</div><div data-out>${loading}</div>`;
  const cols = [['date', 'Date', { fmt: x => fd(x) }], ['no', 'Voucher no'], ['party', 'Party / particulars', { fmt: (x, r) => `<b>${esc(nice(x || ''))}</b>${x ? '<br>' : ''}<small class="l2">${esc(String(r.memo || '').slice(0, 90))}</small>` }],
    ...(k === 'jv' ? [] : [['bank', k[0] === 'b' ? 'Bank' : 'Cash', { fmt: x => esc(nice(x || '')) }]]), ['amount', 'Amount', { n: 1, fmt: x => n2(x), cls: 'b' }],
    ['status', 'Status', { fmt: (x, r) => (r.reversed_by ? st('red', 'Reversed') : r.reverses ? st('orange', 'Reversal') : r.ref_invoice ? st('gray', 'With bill') : st('green', 'Posted')) }], ['by_name', 'By', { fmt: x => esc(x || '') }]];
  let d;
  const load = async () => { const out = $('[data-out]', body); out.style.opacity = .5;
    d = await api(`/api/vouchers?type=${encodeURIComponent(type)}&from=${F.from}&to=${F.to}${F.q ? '&q=' + encodeURIComponent(F.q) : ''}`); out.style.opacity = 1;
    out.innerHTML = `<div class="rsum"><div><small>Vouchers</small><b>${d.rows.length}</b></div><div><small>Total</small><b>${rs(d.total)}</b></div></div>${actions()}
      ${d.rows.length ? table(cols, d.rows, { amount: d.total }, r => `data-go="${r.ref_invoice ? 'bill/' + r.ref_invoice : 'voucher/' + r.id}"`) : `<div class="empty">${ic('book')}<div>Is dauran koi ${esc(type.toLowerCase())} voucher nahi</div></div>`}`; };
  wireFilters(body, F, null, () => load().catch(fail));
  body.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g) return go(g.dataset.go); if (!d) return;
    if (e.target.closest('[data-csv]')) exportCSV(title.replace(/\s+/g, '-'), cols, d.rows, { amount: d.total }); if (e.target.closest('[data-print]')) printTable(title, rng(F), cols, d.rows, { amount: d.total }); });
  $('[data-new]', v).onclick = async () => {
    const S2 = await import('./screens.js'), F2 = await import('./finance2.js');
    if (k === 'jv') return S2.voucherForm();
    const opts = k[1] === 'p' ? [{ label: 'Supplier ko payment', value: 'pay' }, { label: 'Expense (kharcha)', value: 'exp' }, { label: 'Money out (drawings, advance…)', value: 'out' }]
      : [{ label: 'Customer se wasooli (recovery)', value: 'rec' }, { label: 'Money in (capital, income, advance…)', value: 'in' }];
    const a = await actionSheet(`New ${type.toLowerCase()} — ${k[0] === 'b' ? 'payment form mein bank account chunein' : 'cash'}`, opts);
    if (a === 'pay') S2.payMoney(); if (a === 'exp') S2.expenseForm(); if (a === 'rec') S2.receiveMoney(); if (a === 'in' || a === 'out') F2.moneyForm(a);
  };
  await load();
});

/* ---------- reorder list ---------- */
route(/^reorder$/, async v => {
  const body = page(v, { title: 'Reorder list', sub: 'Jo maal kam ya khatam hai — kitna mangwana hai' });
  const list = S.boot.products.filter(p => +p.stock <= 0 || (+p.reorder > 0 && +p.stock <= +p.reorder)).map(p => ({ ...p, need: Math.max(r3((+p.reorder || 0) * 2 - +p.stock), r3(-+p.stock), 0), status: +p.stock < 0 ? 'oversold' : +p.stock === 0 ? 'out' : 'low' })).sort((a, b) => a.stock - b.stock);
  const cols = [['name', 'Product', { fmt: (x, r) => `<b>${esc(nice(x))}</b><br><small class="l2">${esc(r.category || '')}${r.sku ? ' · ' + esc(r.sku) : ''}</small>` }], ['stock', 'In stock', { n: 1, fmt: (x, r) => `${fq(x)} ${esc(r.unit)}`, cls: r => (r.stock < 0 ? 'red' : 'orange') }],
    ['reorder', 'Reorder at', { n: 1, fmt: x => (+x ? fq(x) : '—') }], ['need', 'Suggested order', { n: 1, fmt: (x, r) => (x ? `<b>${fq(x)}</b> ${esc(r.unit)}` : '—') }], ['status', 'Status', { fmt: x => st({ oversold: 'red', out: 'gray', low: 'orange' }[x], { oversold: 'Oversold', out: 'Khatam', low: 'Kam' }[x]) }]];
  body.innerHTML = `<div class="rsum"><div><small>Items to order</small><b>${list.length}</b></div><div><small>Khatam / minus</small><b class="red">${list.filter(p => p.stock <= 0).length}</b></div></div>${actions()}
    ${list.length ? table(cols, list, null, r => `data-go="product/${r.id}"`) : `<div class="empty">${ic('cube')}<div>Sab stock theek hai 🎉</div></div>`}
    <p class="sec-f">Suggested order = reorder level ka do guna − maujooda stock. Product mein “Reorder at” set karein to yeh list behtar banti hai.</p>`;
  body.onclick = e => { const g = e.target.closest('[data-go]'); if (g) return go(g.dataset.go);
    if (e.target.closest('[data-csv]')) exportCSV('Reorder-list', cols, list); if (e.target.closest('[data-print]')) printTable('Reorder list', 'As on ' + fd(today()), cols, list); };
});
const r3 = x => Math.round(x * 1000) / 1000;

/* ---------- product profit ---------- */
let PF = null;
route(/^productprofit$/, async v => {
  if (!PF) PF = initF({}, 'month'); const F = PF;
  const body = page(v, { title: 'Product profit', sub: 'Har product ki sale, cost aur munafa' });
  if (!can.boss()) { body.innerHTML = '<div class="empty">Munafa sirf owner / admin dekh sakte hain.</div>'; return; }
  body.innerHTML = `<div data-f>${filterBar(F, { search: true })}</div><div data-out>${loading}</div>`;
  const cols = [['name', 'Product', { fmt: x => `<b>${esc(nice(x))}</b>` }], ['qty', 'Qty sold', { n: 1, fmt: (x, r) => `${fq(x)} ${esc(r.unit || '')}` }], ['amount', 'Sales', { n: 1, fmt: x => n2(x) }], ['cost', 'Cost', { n: 1, fmt: x => n2(x) }],
    ['profit', 'Profit', { n: 1, fmt: x => n2(x), cls: r => (r.profit < 0 ? 'red b' : 'b') }], ['margin', 'Margin', { n: 1, fmt: x => x + '%', cls: r => (r.margin < 0 ? 'red' : r.margin < 5 ? 'orange' : 'grn') }]];
  let rows = [], tot = {};
  const load = async () => { const d = await api(`/api/registers/items?from=${F.from}&to=${F.to}`); const q = (F.q || '').toLowerCase();
    rows = d.rows.filter(r => !q || r.name.toLowerCase().includes(q)).map(r => ({ ...r, cost: +r.cost, margin: r.amount ? Math.round(r.profit / r.amount * 1000) / 10 : 0 })).sort((a, b) => b.profit - a.profit);
    tot = { amount: rows.reduce((s, r) => s + +r.amount, 0), cost: rows.reduce((s, r) => s + r.cost, 0), profit: rows.reduce((s, r) => s + r.profit, 0) }; tot.margin = tot.amount ? Math.round(tot.profit / tot.amount * 1000) / 10 : 0;
    $('[data-out]', body).innerHTML = `<div class="rsum"><div><small>Sales</small><b>${rs(tot.amount)}</b></div><div><small>Gross profit</small><b class="grn">${rs(tot.profit)}</b></div><div><small>Margin</small><b>${tot.margin}%</b></div><div><small>Sab se zyada munafa</small><b>${esc(nice(rows[0]?.name || '—'))}</b></div></div>
      ${actions()}${table(cols, rows, tot)}<p class="sec-f">Cost = bechte waqt ki average cost. Free sample ki cost bhi shamil hai.</p>`; };
  wireFilters(body, F, null, () => load().catch(fail));
  body.addEventListener('click', e => { if (e.target.closest('[data-csv]')) exportCSV('Product-profit', cols, rows, tot); if (e.target.closest('[data-print]')) printTable('Product profit', rng(F), cols, rows, tot); });
  await load();
});

/* ---------- bank cheques ---------- */
let CHT = 'pending';
const CHS = { pending: ['orange', 'Pending'], approval: ['orange', 'Approval mein'], cleared: ['green', 'Cleared'], bounced: ['red', 'Bounced'], cancelled: ['gray', 'Cancelled'] };
const chequePage = cancelled => async v => {
  const body = page(v, { title: cancelled ? 'Cancel bank cheques' : 'Bank cheques', sub: cancelled ? 'Bounce / cancel hue cheques ka record' : 'Customers se mile aur suppliers ko diye cheques — clear hone par bank mein post hote hain', right: cancelled ? '' : `<button class="nbtn" data-new aria-label="New cheque">${ic('plus')}</button>` });
  const cols = [['cheque_date', 'Cheque date', { fmt: x => fd(x) }], ['cheque_no', 'Cheque no', { fmt: (x, r) => `<b>${esc(x)}</b>${r.bank_name ? `<br><small class="l2">${esc(r.bank_name)}</small>` : ''}` }],
    ['direction', 'Type', { fmt: x => (x === 'R' ? st('green', 'Received') : st('indigo', 'Issued')) }], ['party', 'Party', { fmt: x => esc(nice(x || '')) }], ['account_name', 'Our bank', { fmt: x => esc(nice(x || '')) }],
    ['amount', 'Amount', { n: 1, fmt: x => n2(x), cls: 'b' }], ['status', 'Status', { fmt: (x, r) => `${st(...CHS[x])}${r.voucher ? `<br><small class="l2">${esc(r.voucher)}</small>` : ''}${r.reason ? `<br><small class="l2">${esc(r.reason)}</small>` : ''}` }]];
  let rows = [];
  const load = async () => {
    body.innerHTML = loading;
    const status = cancelled ? 'bounced,cancelled' : CHT === 'all' ? '' : CHT === 'pending' ? 'pending,approval' : CHT;
    rows = await api(`/api/cheques${status ? '?status=' + status : ''}`);
    const pend = rows.filter(r => r.status === 'pending' || r.status === 'approval');
    body.innerHTML = `${cancelled ? '' : `<div class="seg">${[['pending', 'Pending'], ['cleared', 'Cleared'], ['all', 'Sab']].map(([k2, l]) => `<button data-t="${k2}" class="${CHT === k2 ? 'on' : ''}">${l}</button>`).join('')}</div>`}
      <div class="rsum"><div><small>Cheques</small><b>${rows.length}</b></div>${cancelled ? `<div><small>Amount</small><b class="red">${rs(rows.reduce((s, r) => s + r.amount, 0))}</b></div>` : `<div><small>Aane wale (received)</small><b class="grn">${rs(pend.filter(r => r.direction === 'R').reduce((s, r) => s + r.amount, 0))}</b></div><div><small>Jaane wale (issued)</small><b class="red">${rs(pend.filter(r => r.direction === 'I').reduce((s, r) => s + r.amount, 0))}</b></div>`}</div>
      ${actions()}${rows.length ? table(cols, rows, { amount: rows.reduce((s, r) => s + r.amount, 0) }, r => `data-c="${r.id}"`) : `<div class="empty">${ic('bank')}<div>${cancelled ? 'Koi bounce / cancel cheque nahi' : 'Koi cheque nahi. Upar “New cheque” se add karein.'}</div></div>`}
      ${cancelled ? '' : '<p class="sec-f">Cheque row par click karein: Clear (bank mein aa gaya / nikal gaya), Bounce ya Cancel. Clear hone par hi party ka balance aur bank update hota hai.</p>'}`;
  };
  body.onclick = async e => {
    const t = e.target.closest('[data-t]'); if (t) { CHT = t.dataset.t; return load(); }
    if (e.target.closest('[data-csv]')) return exportCSV(cancelled ? 'Cancelled-cheques' : 'Bank-cheques', cols, rows);
    if (e.target.closest('[data-print]')) return printTable(cancelled ? 'Cancelled cheques' : 'Bank cheques', 'As on ' + fd(today()), cols, rows);
    const c = e.target.closest('[data-c]'); if (!c) return; const ch = rows.find(r => r.id === +c.dataset.c);
    const opts = [...(ch.status === 'pending' ? [{ label: 'Clear karein (bank mein post)', value: 'clear' }] : []), ...(ch.journal_id ? [{ label: 'Voucher dekhein', value: 'v' }] : []),
      ...(can.boss() && ['pending', 'cleared'].includes(ch.status) ? [{ label: 'Bounce ho gaya', value: 'bounced', danger: true }, { label: 'Cancel karein', value: 'cancelled', danger: true }] : [])];
    if (!opts.length) return;
    const a = await actionSheet(`Cheque #${ch.cheque_no} · ${rs(ch.amount)} · ${nice(ch.party || '')}`, opts);
    if (a === 'v') return go(`voucher/${ch.journal_id}`);
    if (a === 'clear') { const d = await new Promise(res => sheet({ title: 'Cheque clear', right: 'Clear', body: `<div class="list"><div class="row"><label>Clear date</label><input class="fld" type="date" data-d value="${today()}"></div></div><p class="sec-f">${ch.direction === 'R' ? 'Customer ka baqaya kam hoga aur paisa ' : 'Supplier ko dena kam hoga aur paisa '}${esc(accName(ch.account))} ${ch.direction === 'R' ? 'mein aayega' : 'se niklega'}.</p>`, onRight: sh => sh.close($('[data-d]', sh.el).value), onClose: res }));
      if (d) { try { const r = await api(`/api/cheques/${ch.id}/clear`, { body: { date: d } }); afterSubmit(r, x => { if (x) hud('Cleared · ' + x.no); }); load(); reloadBoot(); } catch (x) { fail(x); } } }
    if (a === 'bounced' || a === 'cancelled') { const reason = await new Promise(res => sheet({ title: a === 'bounced' ? 'Cheque bounce' : 'Cheque cancel', right: 'Save', body: `<div class="list"><div class="row"><label>Wajah</label><input class="fld" data-r2 placeholder="e.g. insufficient funds"></div></div>${ch.status === 'cleared' ? '<p class="sec-f">Yeh cheque clear ho chuka tha — us ka voucher reverse hoga aur party ka balance wapas aa jayega.</p>' : ''}`, onRight: sh => sh.close($('[data-r2]', sh.el).value || ' '), onClose: res }));
      if (reason) { try { await api(`/api/cheques/${ch.id}/cancel`, { body: { kind: a, reason: reason.trim() } }); hud(a === 'bounced' ? 'Marked bounced' : 'Cancelled'); load(); reloadBoot(); } catch (x) { fail(x); } } }
  };
  if (!cancelled) $('[data-new]', v).onclick = () => chequeForm(load);
  await load();
};
route(/^cheques$/, chequePage(false));
route(/^cheques\/cancelled$/, chequePage(true));
function chequeForm(done) {
  let dir = 'R', party = null, account = (banks()[0] || {}).code;
  const s = sheet({ title: 'New cheque', right: 'Save', body: `<div class="seg"><button data-dir="R" class="on">Received (customer se)</button><button data-dir="I">Issued (supplier ko)</button></div>
    <div class="list"><button class="row" data-p><span class="grow" data-pl>Customer</span><span class="v" data-pn>Chunein</span>${chev}</button>
      <div class="row"><label>Cheque no</label><input class="fld" data-f="cheque_no"></div><div class="row"><label>Cheque ka bank</label><input class="fld" data-f="bank_name" placeholder="e.g. HBL"></div>
      <div class="row"><label>Amount</label><input class="fld num big" inputmode="decimal" data-f="amount" placeholder="0"></div><div class="row"><label>Cheque date</label><input class="fld" type="date" data-f="cheque_date" value="${today()}"></div>
      <button class="row" data-acc><span class="grow">Hamara bank</span><span class="v" data-an>${esc(accName(account))}</span>${chev}</button><div class="row"><label>Note</label><input class="fld" data-f="note" placeholder="Optional"></div></div>
    <p class="sec-f">Abhi sirf record banega. Bank se clear hone par “Clear” karein — tab voucher post hoga.</p>`,
    onRight: async sh => { const b = { direction: dir, party_id: party?.id, account }; $$('[data-f]', sh.el).forEach(i => { b[i.dataset.f] = i.value; });
      if (!party) return hud('Party chunein', 'err'); try { await api('/api/cheques', { body: b }); hud('Cheque saved'); sh.close(); done(); } catch (x) { fail(x); } } });
  s.el.addEventListener('click', async e => {
    const d = e.target.closest('[data-dir]'); if (d) { dir = d.dataset.dir; party = null; $$('[data-dir]', s.el).forEach(x => x.classList.toggle('on', x === d)); $('[data-pl]', s.el).textContent = dir === 'R' ? 'Customer' : 'Supplier'; $('[data-pn]', s.el).textContent = 'Chunein'; }
    if (e.target.closest('[data-p]')) { const r = await picker({ title: dir === 'R' ? 'Customer' : 'Supplier', items: S.boot.parties.filter(p => p.kind === (dir === 'R' ? 'C' : 'V')).map(p => ({ ...p, search: p.name + ' ' + p.city })), render: p => `<span class="grow"><span class="t">${esc(nice(p.name))}</span><span class="s">${esc(nice(p.city || ''))}</span></span><span class="v num">${rs(p.balance)}</span>` }); if (r) { party = r; $('[data-pn]', s.el).textContent = nice(r.name); } }
    if (e.target.closest('[data-acc]')) { const r = await picker({ title: 'Hamara bank', items: banks().map(a => ({ ...a, search: a.name })), render: a => `<span class="grow">${esc(nice(a.name))}</span>` }); if (r) { account = r.code; $('[data-an]', s.el).textContent = nice(r.name); } }
  });
}

/* ---------- expiry report ---------- */
route(/^expiry$/, async v => {
  const body = page(v, { title: 'Expiry report', sub: 'Kaunsa maal kab expire hoga — pehle wo bechein', right: can.staff() ? `<button class="nbtn" data-new aria-label="Add batch">${ic('plus')}</button>` : '' });
  const cols = [['product', 'Product', { fmt: (x, r) => `<b>${esc(nice(x))}</b>${r.batch ? `<br><small class="l2">Batch ${esc(r.batch)}</small>` : ''}` }], ['qty', 'Qty', { n: 1, fmt: (x, r) => `${fq(x)} ${esc(r.unit)}` }], ['expiry', 'Expiry', { fmt: x => fd(x) }],
    ['days', 'Days left', { n: 1, fmt: x => (x < 0 ? `${-x} din pehle` : x + ' din'), cls: r => (r.days < 0 ? 'red b' : r.days <= 30 ? 'orange b' : '') }], ...(can.staff() ? [['value', 'Value (cost)', { n: 1, fmt: x => n2(x) }]] : []),
    ['st', 'Status', { fmt: (x, r) => (r.days < 0 ? st('red', 'Expired') : r.days <= 30 ? st('orange', '30 din mein') : r.days <= 90 ? st('gray', '90 din mein') : st('green', 'Theek')) }]];
  let rows = [];
  const load = async () => {
    body.innerHTML = loading; rows = await api('/api/batches');
    const ex = rows.filter(r => r.days < 0), soon = rows.filter(r => r.days >= 0 && r.days <= 30);
    body.innerHTML = `<div class="rsum"><div><small>Expired</small><b class="red">${ex.length} · ${rs(ex.reduce((s, r) => s + r.value, 0))}</b></div><div><small>30 din mein</small><b class="orange">${soon.length} · ${rs(soon.reduce((s, r) => s + r.value, 0))}</b></div><div><small>Batches</small><b>${rows.length}</b></div></div>
      ${actions()}${rows.length ? table(cols, rows, null, r => `data-b="${r.id}"`) : `<div class="empty">${ic('clock')}<div>Abhi koi batch nahi. Maal aane par “Add batch” se expiry date likhein.</div></div>`}
      <p class="sec-f">Batch par click karein to bacha hua qty update karein (0 = khatam). Expired maal ko stock se hatane ke liye product → Stock adjust (Expiry) karein.</p>`;
  };
  body.onclick = async e => {
    if (e.target.closest('[data-csv]')) return exportCSV('Expiry-report', cols, rows); if (e.target.closest('[data-print]')) return printTable('Expiry report', 'As on ' + fd(today()), cols, rows);
    const b = e.target.closest('[data-b]'); if (!b || !can.staff()) return; const r = rows.find(x => x.id === +b.dataset.b);
    const q = await new Promise(res => sheet({ title: `${nice(r.product)}${r.batch ? ' · ' + r.batch : ''}`, right: 'Save', body: `<div class="list"><div class="row"><label>Bacha qty</label><input class="fld num" inputmode="decimal" data-q value="${r.qty}"></div><div class="row"><label>Expiry</label><input class="fld" type="date" data-e value="${r.expiry}"></div></div>`, onRight: sh => sh.close({ qty: +$('[data-q]', sh.el).value || 0, expiry: $('[data-e]', sh.el).value }), onClose: res }));
    if (q) { try { await api(`/api/batches/${r.id}`, { method: 'PUT', body: q }); hud('Updated'); load(); } catch (x) { fail(x); } }
  };
  const nb = $('[data-new]', v); if (nb) nb.onclick = async () => {
    let prod = null;
    const s = sheet({ title: 'Add batch', right: 'Save', body: `<div class="list"><button class="row" data-p><span class="grow">Product</span><span class="v" data-pn>Chunein</span>${chev}</button>
      <div class="row"><label>Batch no</label><input class="fld" data-f="batch" placeholder="Optional"></div><div class="row"><label>Qty</label><input class="fld num" inputmode="decimal" data-f="qty"></div>
      <div class="row"><label>Expiry date</label><input class="fld" type="date" data-f="expiry"></div><div class="row"><label>Note</label><input class="fld" data-f="note" placeholder="Optional"></div></div>`,
      onRight: async sh => { const b2 = { product_id: prod?.id }; $$('[data-f]', sh.el).forEach(i => { b2[i.dataset.f] = i.value; }); if (!prod) return hud('Product chunein', 'err');
        try { await api('/api/batches', { body: b2 }); hud('Batch saved'); sh.close(); load(); } catch (x) { fail(x); } } });
    s.el.addEventListener('click', async e => { if (e.target.closest('[data-p]')) { const r = await picker({ title: 'Product', items: S.boot.products.map(p => ({ ...p, search: p.name + ' ' + (p.sku || '') + ' ' + (p.barcode || '') })), render: p => `<span class="grow"><span class="t">${esc(nice(p.name))}</span><span class="s">${fq(p.stock)} ${esc(p.unit)} stock</span></span>` }); if (r) { prod = r; $('[data-pn]', s.el).textContent = nice(r.name); } } });
  };
  await load();
});

/* ---------- backup & security ---------- */
route(/^security$/, async v => {
  const body = page(v, { title: 'Backup & security', sub: 'Data ka backup, team access, password aur activity record' });
  const boss = can.boss(), admin = can.admin();
  const tile = (act, icon, color, t, s2) => `<button class="ftile" data-a="${act}"><span class="fi" style="background:${color}">${ic(icon)}</span><b>${t}</b><small>${s2}</small></button>`;
  body.innerHTML = `<div class="fgrid">
      ${admin ? tile('backup', 'tray', 'var(--teal)', 'Download backup', 'Poora data ek file mein (JSON)') : ''}
      ${tile('password', 'lock', 'var(--indigo)', 'Change password', 'Apna password badlein')}
      ${boss ? tile('users', 'people', 'var(--tint)', 'Team & roles', 'Kaun kya kar sakta hai') : ''}
      ${boss ? tile('audit', 'clock', 'var(--orange)', 'Activity log', 'Har entry, login, edit ka record') : ''}
      ${boss ? tile('closebooks', 'lock', 'var(--red)', 'Close books', S.boot.company.lock_date ? 'Band: ' + fd(S.boot.company.lock_date) + ' tak' : 'Purane mahine lock karein') : ''}
      ${boss ? tile('settings', 'gear', '#8e8e93', 'Company & approval settings', `Approval limit Rs ${n2(S.boot.company.approval_limit ?? 10000)}`) : ''}</div>
    <div class="sec-h">Security</div><div class="list">
      <div class="row"><span class="grow">Connection</span><span class="v">HTTPS (TLS 1.3) · A+</span></div>
      <div class="row"><span class="grow">Passwords</span><span class="v">scrypt hash — kisi ko nazar nahi aate</span></div>
      <div class="row"><span class="grow">Galat password</span><span class="v">8 dafa ke baad 15 minute lock</span></div>
      <div class="row"><span class="grow">Bari entries</span><span class="v">Rs ${n2(S.boot.company.approval_limit ?? 10000)} se upar owner approval</span></div></div>
    <p class="sec-f">Mahine mein kam az kam ek dafa backup download karke mehfooz jagah rakhein. Staff chhor de to usi din Team & roles se us ka account band karein.</p>`;
  body.onclick = async e => { const t = e.target.closest('[data-a]'); if (!t) return; const a = t.dataset.a; const S2 = await import('./screens.js');
    if (a === 'backup') S2.downloadBackup(); if (a === 'password') S2.passwordForm(); if (a === 'settings') S2.settingsForm();
    if (a === 'closebooks') (await import('./finance.js')).closeBooks(); if (a === 'users' || a === 'audit') go(a); };
});
