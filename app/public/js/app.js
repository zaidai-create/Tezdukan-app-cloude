import { $, $$, esc, ic, api, auth, S, render, go, reloadBoot, hud, UI, nice, can, ROLE_LABEL } from './core.js';
import './webpages.js';
import { newBill, passwordForm } from './screens.js';
import { openVoice } from './voice.js';
import { quickAdd } from './finance.js';
import { startPolling } from './approvals.js';
import './registers.js';
import './ledgers.js';
import { openSearch } from './finance2.js';

try { const t = localStorage.getItem('qt.theme'); if (t && t !== 'auto') document.documentElement.dataset.theme = t; } catch {}
const LOGO = '<img src="/brand/logo-mark.png" alt="">';

function loginScreen(msg = '') {
  let last = ''; try { last = localStorage.getItem('qt.lastuser') || ''; } catch {}
  if (UI === 'web') {
    $('#app').innerHTML = `<div class="wlogin"><div class="l"><div style="display:flex;gap:12px;align-items:center"><span class="appicon" style="width:48px;height:48px;border-radius:14px;margin:0;padding:6px">${LOGO}</span><b style="font-size:20px">Qayam Traders</b></div>
      <div><h1>Dairy distribution, accounts and stock in one place.</h1><ul><li>Bills, returns and payments with WhatsApp sharing</li><li>Live stock, customer balances and recovery</li><li>Ledger, trial balance, profit and balance sheet</li></ul></div><small style="opacity:.7">Protected sign-in. Each person sees only what their role allows.</small></div>
      <div class="r"><form autocomplete="on"><h2 style="font-size:28px;margin:0 0 4px">Welcome back</h2><p class="l2" style="margin:0 0 22px">Sign in to your workspace</p>
        <label>Username<input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" value="${esc(last)}" required></label>
        <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
        <div class="err">${esc(msg)}</div><button class="wbtn" style="width:100%;justify-content:center;height:46px" type="submit">Sign in</button>
        <p class="l2" style="margin-top:16px;font-size:13px">Forgot your password? Ask the admin to reset it. On a phone, open <b>/app</b> for the mobile app.</p></form></div></div>`;
    return wireLogin(last);
  }
  $('#app').innerHTML = `<form class="login" autocomplete="on">
    <img class="loginlogo" src="/brand/logo-full.png" alt="Qayam Traders"><p>Sign in once. This phone stays signed in.</p>
    <div class="list">
      <div class="row"><input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="Username" value="${esc(last)}" required></div>
      <div class="row"><input name="password" type="password" autocomplete="current-password" placeholder="Password" required></div>
    </div>
    <div class="err">${esc(msg)}</div>
    <button class="btn" type="submit">Sign In</button>
    <p style="margin-top:22px;font-size:13px">Forgot your password? Ask the admin to reset it.</p></form>`;
  wireLogin(last);
}
function wireLogin(last) {
  const f = $('form');
  setTimeout(() => (last ? f.password : f.username).focus(), 100);
  f.onsubmit = async e => {
    e.preventDefault();
    const b = $('button', f); b.disabled = true; b.innerHTML = '<span class="spin" style="border-top-color:#fff"></span>';
    try {
      const r = await api('/api/auth/login', { body: { username: f.username.value, password: f.password.value } });
      auth.set(r.token, r.user);
      try { localStorage.setItem('qt.lastuser', r.user.username); } catch {}
      await start();
    } catch (x) {
      $('.err', f).textContent = x.message; f.classList.remove('shake'); void f.offsetWidth; f.classList.add('shake');
      b.disabled = false; b.textContent = UI === 'web' ? 'Sign in' : 'Sign In';
    }
  };
}

function shell() {
  if (UI === 'web') return webShell();
  const staff = can.staff();
  const tabs = [['home', 'Home', 'home', ''], ['bills', 'Invoices', 'doc', 'bill register'], ['+', 'New', 'plus', ''], ['parties', staff ? 'Parties' : 'Customers', 'people', 'party'], ['more', 'More', 'more', 'products product accounts account reports report users audit approvals myrequests notices recovery payables moneyreg itemsales partysum ledgers stock aging cashbook finance loans loan loanrec bankrec assets payroll employee voucher gl expenses']];
  const side = [['home', 'Home', 'home'], ['bills', 'Invoices', 'doc'], ['parties', staff ? 'Parties' : 'Customers', 'people'], ['products', 'Stock', 'cube'], ...(staff ? [['accounts', 'Accounts', 'list'], ['reports', 'Reports', 'chart']] : []), ['more', 'More', 'more']];
  $('#app').innerHTML = `<div class="shell">
    <nav class="side" aria-label="Sections"><h1>${esc(S.boot.company.name)}</h1>
      <button data-newside>${ic('plus')}New</button><button data-voiceside>${ic('mic')}Voice entry</button><div class="gap"></div>
      ${side.map(([k, l, i]) => `<button data-tab="${k}" data-alias="${k === 'bills' ? 'bill' : k === 'parties' ? 'party' : k === 'accounts' ? 'account' : k === 'reports' ? 'report' : k === 'more' ? 'users audit' : ''}" data-go="${k}">${ic(i)}${l}</button>`).join('')}</nav>
    <main class="main" id="view"></main></div>
    <nav class="tabbar" aria-label="Tabs"><div class="tabbar-in">${tabs.map(([k, l, i, alias]) => k === '+' ? `<button class="tab plus" data-plus aria-label="Add new"><span class="pl">${ic(i)}</span></button>` : `<button class="tab" data-tab="${k}" data-alias="${alias}" data-go="${k}">${ic(i)}<span>${l}</span></button>`).join('')}</div></nav>
    <button class="fab" data-fab aria-label="Voice entry">${ic('mic')}</button>`;
  document.body.onclick = e => {
    const t = e.target.closest('[data-go],[data-plus],[data-fab],[data-newside],[data-voiceside]');
    if (!t || t.closest('.page,.sheet,.acts')) return;
    if (t.dataset.plus !== undefined || t.dataset.newside !== undefined) quickAdd();
    else if (t.dataset.fab !== undefined || t.dataset.voiceside !== undefined) openVoice();
    else go(t.dataset.go);
  };
}

function webShell() {
  const staff = can.staff(), boss = can.boss();
  // Sidebar in the order the owner asked for: headings with their pages underneath; everything else under "More".
  const G = [
    ['home', 'Dashboard', 'grid'],
    [boss ? 'approvals' : 'myrequests', 'Worker Orders', 'cart'],
    { k: 'products', l: 'Products', i: 'cube', items: [['products', 'Products & Stock'], ['reorder', 'Reorder List'], ...(boss ? [['productprofit', 'Product Profit']] : [])] },
    { k: 'sales', l: 'Sales', i: 'cart', items: [['bills', 'Sales Invoices'], ['parties/C', 'Customers'], ['ledgers/C', 'Party Statement'], ...(staff ? [['bills/returns', 'Sales Returns']] : [])] },
    ...(staff ? [{ k: 'purchases', l: 'Purchases', i: 'bag', items: [['bills/purchase', 'Purchase Bills'], ['parties/V', 'Vendors']] },
      { k: 'accounts', l: 'Accounts', i: 'ledger', items: [['vouchers/bp', 'Bank Payment Vouchers'], ['vouchers/br', 'Bank Receipt Vouchers'], ['vouchers/cp', 'Cash Payment Vouchers'], ['vouchers/cr', 'Cash Receipt Vouchers'], ['vouchers/jv', 'Journal Vouchers'],
        ['ledgers/expense', 'Expenses'], ['ledgers/cash', 'Bank Accounts'], ['cheques', 'Bank Cheques'], ['cheques/cancelled', 'Cancel Bank Cheques'], ['accounts', 'Chart Of Accounts']] },
      { k: 'reports', l: 'Reports', i: 'chart', items: [['report/tb', 'Trial Balance'], ['report/pl', 'Profit & Loss'], ['report/bs', 'Balance Sheet'], ['report/cashflow', 'Cash Flow'], ['gl', 'General Ledger'], ['aging', 'Receivables Ageing'],
        ['stock', 'Stock Valuation'], ['expiry', 'Expiry Report'], ['report/daybook', 'Day Book'], ['partysum', 'Customer Sales']] }] : []),
    { k: 'more', l: 'More', i: 'more', items: [['recovery', 'Recovery & Reminders'], ...(staff ? [['finance', 'Money In / Out & Transfer'], ['loans', 'Loans'], ['bankrec', 'Bank Reconciliation'], ['assets', 'Fixed Assets'], ['payroll', 'Payroll & Staff'],
      ['ledgers', 'All Ledgers (Khata)'], ['cashbook', 'Cash Book'], ['moneyreg', 'Payments Register'], ['payables', 'Payables'], ['aging/V', 'Payables Ageing'], ['ledgers/staff', 'Staff Ledgers'], ['ledgers/commission', 'Commission Ledgers'], ['ledgers/partners', 'Partners (Capital / Drawings)']] : []),
      ['register', 'Invoices Register'], ['itemsales', 'Item-wise Sales'], ...(staff ? [['partysum/V', 'Supplier Summary'], ['expenses', 'Expense Report'], ['loanrec', 'Loan Recovery'], ['report/insights', 'What Moved This Month'], ['report/tax', 'Sales Tax & FBR'], ['reports', 'All Reports']] : []),
      ['notices', 'Notifications'], ...(boss ? [['users', 'Team & Roles'], ['audit', 'Activity Log']] : []), ['more', 'App Settings & Profile']] },
  ];
  let open = new Set(); try { open = new Set(JSON.parse(localStorage.getItem('qt.wg') || '[]')); } catch {}
  const item = ([h, l, i]) => `<button class="wl" data-wl="${h}" data-go="${h}">${ic(i)}<span>${l}</span></button>`;
  const group = g => `<div class="wg ${open.has(g.k) ? 'open' : ''}" data-g="${g.k}"><button class="wgh" data-gt="${g.k}">${ic(g.i)}<span>${g.l}</span><i class="pm"></i></button>
    <div class="wgi">${g.items.map(([h, l]) => `<button class="wl sub" data-wl="${h}" data-go="${h}">${l}</button>`).join('')}</div></div>`;
  const first = String(S.user.name).split(' ')[0];
  $('#app').innerHTML = `<div class="wshell"><aside class="wside"><div class="wbrand">${LOGO}<div><b>${esc(nice(S.boot.company.name))}</b><small>Dairy distribution ERP</small></div></div>
      <nav class="wnav">${G.map(g => (Array.isArray(g) ? item(g) : group(g))).join('')}</nav>
      <div class="wsecure">${item(['security', 'Backup & Security', 'lock'])}</div>
      <div class="wfoot"><span class="av">${esc(first.slice(0, 1))}</span><div><b>${esc(S.user.name)}</b><small>${esc(ROLE_LABEL[S.user.role] || S.user.role)}</small></div></div></aside>
    <div class="wmain"><header class="wtop"><button class="wsearch" data-gsearch>${ic('search')}<span>Kuch bhi dhoondein — product, barcode, customer, bill, voucher, loan…</span><kbd>Ctrl K</kbd></button><span style="flex:1"></span>
      <button class="wicon bellw" data-go="notices" aria-label="Notifications" title="Notifications">${ic('bell')}<span class="dot" data-dot hidden></span></button><button class="wicon" data-voiceside aria-label="Voice entry" title="Voice entry">${ic('mic')}</button><button class="wbtn" data-newside>${ic('plus')}New</button></header>
      <main id="view"></main></div></div>
    <nav class="tabbar" aria-label="Tabs"><div class="tabbar-in">${[['home', 'Home', 'home'], ['bills', 'Bills', 'doc'], ['+', '', 'plus'], ['parties', 'Parties', 'people'], ['more', 'More', 'more']].map(([k, l, i]) => k === '+' ? `<button class="tab plus" data-plus aria-label="Add new"><span class="pl">${ic(i)}</span></button>` : `<button class="tab" data-tab="${k}" data-go="${k}">${ic(i)}<span>${l}</span></button>`).join('')}</div></nav>`;
  document.body.onclick = e => {
    const g = e.target.closest('[data-gt]');
    if (g) { const w = g.parentElement, on = !w.classList.contains('open'); w.classList.toggle('open', on); if (on) open.add(g.dataset.gt); else open.delete(g.dataset.gt); try { localStorage.setItem('qt.wg', JSON.stringify([...open])); } catch {} return; }
    const t = e.target.closest('[data-go],[data-plus],[data-newside],[data-voiceside]');
    if (!t || t.closest('.page,.sheet,.acts')) return;
    if (t.dataset.plus !== undefined || t.dataset.newside !== undefined) quickAdd();
    else if (t.dataset.voiceside !== undefined) openVoice();
    else go(t.dataset.go);
  };
  markNav();
}
// highlight the page you are on (exact link first, then its parent page) and open its section
const NAV_ALIAS = { bill: 'bills', party: 'parties/C', parties: 'parties/C', product: 'products', account: 'accounts', voucher: 'moneyreg', loan: 'loans', employee: 'payroll', 'report/stock': 'stock', 'report/aging': 'aging', report: 'reports' };
function markNav() {
  if (UI !== 'web' || !$('.wnav')) return;
  const raw = location.hash.slice(1) || 'home', kind = (raw.match(/^register\?.*kind=(\w+)/) || [])[1];
  const h = kind ? ({ sale: 'bills', purchase: 'bills/purchase', returns: 'bills/returns' }[kind] || 'register') : raw.split('?')[0], base = h.split('/')[0];
  const links = $$('[data-wl]'); links.forEach(x => x.classList.toggle('on', false));
  const hit = links.find(x => x.dataset.wl === h) || links.find(x => x.dataset.wl === NAV_ALIAS[h]) || links.find(x => x.dataset.wl === NAV_ALIAS[base]) || links.find(x => x.dataset.wl.split('/')[0] === base);
  if (!hit) return;
  hit.classList.add('on');
  const g = hit.closest('.wg'); if (g) g.classList.add('open');
  const r = hit.getBoundingClientRect(); if (r.bottom > innerHeight || r.top < 0) hit.scrollIntoView({ block: 'nearest' });
}
addEventListener('hashchange', markNav);
function F() {}

async function start() {
  let cached = null; try { cached = JSON.parse(localStorage.getItem('qt.boot')); } catch {}
  if (cached && cached.user?.id === auth.user?.id) { S.boot = cached; S.user = cached.user; shell(); render(); reloadBoot().then(() => { if (S.user.role !== cached.user.role) { shell(); render(); } $('.side h1') && ($('.side h1').textContent = S.boot.company.name); }).catch(() => {}); }
  else { $('#app').innerHTML = '<div class="loading" style="min-height:100vh"><span class="spin"></span></div>'; await reloadBoot(); shell(); render(); }
  startPolling();
  if (S.user.must_change || auth.user?.must_change) setTimeout(() => passwordForm(true), 600);
}

addEventListener('hashchange', () => { if (S.boot) render(); });
const net = () => { let b = $('.offline'); if (navigator.onLine) { b && b.remove(); return; } if (!b) { b = document.createElement('div'); b.className = 'offline'; b.textContent = 'Offline: internet nahi hai'; document.body.append(b); } };
addEventListener('online', net); addEventListener('offline', net); net();
if ('serviceWorker' in navigator && !window.Capacitor?.isNativePlatform?.()) navigator.serviceWorker.register('/sw.js').catch(() => {});

(async () => {
  if (!auth.token) return loginScreen();
  try { await start(); }
  catch (e) { if (e.status === 401) loginScreen(); else { $('#app').innerHTML = `<div class="login"><div class="appicon">${LOGO}</div><h1>Can't connect</h1><p>${esc(e.message)}</p><button class="btn" data-reload>Try again</button></div>`; $('[data-reload]').onclick = () => location.reload(); } }
})();
window.addEventListener('unhandledrejection', e => { if (e.reason?.message) hud(e.reason.message, 'err', 2400); });
