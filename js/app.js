/* NANDO Pintar — Penjualan, Pembaca Pesanan WA, Stok Bahan, dan Laporan untuk Mie Ayam Pangsit Bangka "NANDO".
   Data disimpan di perangkat (localStorage). Pembacaan chat memakai AI lewat /api/parse, dengan parser lokal sebagai cadangan. */
(() => {
  'use strict';
  const { KATEGORI, JENIS_MIE, defaultMenu, defaultBahan } = window.NandoData;
  const Parser = window.NandoParser, Qris = window.NandoQris;

  // ---------- Utilitas ----------
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => Math.round(n).toLocaleString('id-ID');
  const rp = n => (n < 0 ? '−Rp' : 'Rp') + fmt(Math.abs(n));
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const ym = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const tgl = d => `${d.getDate()} ${BULAN[d.getMonth()]} ${d.getFullYear()}`;
  const jam = d => `${pad(d.getHours())}.${pad(d.getMinutes())}`;
  const ic = (id, cls = '') => `<svg class="i ${cls}"><use href="#i-${id}"/></svg>`;
  const DAY = 864e5;

  // ---------- Penyimpanan ----------
  const KEY = 'np_';
  const load = (k, d) => { try { const v = localStorage.getItem(KEY + k); return v ? JSON.parse(v) : d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(KEY + k, JSON.stringify(v)); return true; } catch { toast('Memori perangkat penuh. Cadangkan data lalu hapus transaksi lama.'); return false; } };
  const defaultSettings = () => ({ nama: 'Mie Ayam Pangsit Bangka "NANDO"', alamat: 'Plaju, Palembang', qris: Qris.demo(), pinKasir: '1111', pinPemilik: '9999', aiOnline: true });

  const db = {
    menu: load('menu', null) || defaultMenu(),
    bahan: load('bahan', null) || defaultBahan(),
    trx: load('trx', []),
    log: load('log', []),
    settings: Object.assign(defaultSettings(), load('settings', {})),
    meta: load('meta', {})
  };
  const persist = (...keys) => keys.every(k => save(k, db[k]));
  db.bahan.forEach(b => { b.stok = Math.round(b.stok); });   // data lama: stok desimal dibulatkan
  persist('menu', 'bahan', 'settings');

  const menuById = id => db.menu.find(m => m.id === id);
  const bahanById = id => db.bahan.find(b => b.id === id);
  const fmtQty = (q, b) => `${fmt(q)} ${b ? b.satuan : ''}`.trim();
  // Angka bulat format Indonesia: "120", "1250", "1.250" (titik ribuan). "1.23" / "1,5" ditolak agar tidak salah baca.
  function parseQty(str) {
    const t = String(str || '').trim().replace(/\s/g, '');
    if (/^\d+$/.test(t)) return parseInt(t, 10);
    if (/^\d{1,3}(\.\d{3})+$/.test(t)) return parseInt(t.replace(/\./g, ''), 10);
    return null;
  }

  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2800); }

  // ---------- Resep, HPP, stok ----------
  const MIE_BAHAN = { 'Mie': 'mie', 'Bihun': 'bihun', 'Mie Lebar': 'mielebar' };
  function recipeOf(menu, mie) {
    return (menu?.resep || []).map(r => ({ bahanId: r.bahanId === 'mie' && menu.pakaiMie ? (MIE_BAHAN[mie] || 'mie') : r.bahanId, qty: r.qty }));
  }
  function needFor(items) {
    const need = new Map();
    items.forEach(it => recipeOf(menuById(it.menuId), it.mie).forEach(r => need.set(r.bahanId, (need.get(r.bahanId) || 0) + r.qty * it.qty)));
    return need;
  }
  function shortages(items) {
    const out = [];
    needFor(items).forEach((q, id) => { const b = bahanById(id); if (b && q > b.stok) out.push({ b, kurang: q - Math.max(b.stok, 0) }); });
    return out;
  }
  const shortageText = s => `Stok ${s.b.nama.toLowerCase()} kurang ${fmtQty(s.kurang, s.b)}`;
  function hppOf(menu, mie) { return recipeOf(menu, mie).reduce((a, r) => a + r.qty * (bahanById(r.bahanId)?.harga || 0), 0); }
  function canMake(menu, mie, extraItems) {
    const need = needFor(extraItems.concat([{ menuId: menu.id, mie, qty: 1 }]));
    for (const [id, q] of need) { const b = bahanById(id); if (b && q > b.stok) return false; }
    return true;
  }
  const lunas = () => db.trx.filter(t => t.status === 'Lunas');
  function avgDailyUse(days = 7) {
    const since = Date.now() - days * DAY;
    const items = lunas().filter(t => t.waktu >= since).flatMap(t => t.items);
    const need = needFor(items); const out = new Map();
    db.bahan.forEach(b => out.set(b.id, (need.get(b.id) || 0) / days));
    return out;
  }
  function restockPlan() {
    const avg = avgDailyUse(7);
    return db.bahan.map(b => {
      const a = avg.get(b.id) || 0;
      const target = Math.ceil(a * 1.2 + b.min);
      const beli = Math.max(0, target - b.stok);
      return { b, avg: a, target, beli, hari: a > 0 ? b.stok / a : null };
    });
  }
  const stockStatus = b => b.stok <= 0 ? ['bad', 'Habis'] : b.stok <= b.min ? ['warn', 'Menipis'] : ['ok', 'Aman'];

  // ---------- Menu terlaris ----------
  function bestSellers(limit = 6) {
    const since = Date.now() - 30 * DAY; const count = new Map();
    lunas().filter(t => t.waktu >= since).forEach(t => t.items.forEach(i => count.set(i.menuId, (count.get(i.menuId) || 0) + i.qty)));
    const ranked = [...count].map(([id, q]) => ({ m: menuById(id), q })).filter(x => x.m && x.m.aktif && x.m.kategori !== 'Minuman').sort((a, b) => b.q - a.q);
    const list = ranked.slice(0, limit);
    db.menu.filter(m => m.unggulan && m.aktif && !list.some(x => x.m.id === m.id)).forEach(m => { if (list.length < limit) list.push({ m, q: count.get(m.id) || 0, pilihan: true }); });
    return { list, adaRiwayat: ranked.length > 0 };
  }

  // ---------- Sesi & navigasi ----------
  let role = sessionStorage.getItem('np_role');
  let loginRole = 'kasir';
  const NAV = [
    { v: 'kasir', label: 'Transaksi Penjualan', short: 'Transaksi', icon: 'cash' },
    { v: 'stok', label: 'Stok Bahan Baku', short: 'Stok', icon: 'box' },
    { v: 'laporan', label: 'Laporan Penjualan', short: 'Laporan', icon: 'chart', labelKasir: 'Riwayat Hari Ini', shortKasir: 'Riwayat' },
    { v: 'kelola', label: 'Kelola Menu & Resep', short: 'Menu', icon: 'book', owner: true },
    { v: 'atur', label: 'Pengaturan', short: 'Atur', icon: 'gear', owner: true }
  ];
  let view = 'kasir';
  const isOwner = () => role === 'pemilik';

  $$('#roleSeg button').forEach(b => b.addEventListener('click', () => { loginRole = b.dataset.role; $$('#roleSeg button').forEach(x => x.classList.toggle('on', x === b)); $('#pin').focus(); }));
  $('#loginForm').addEventListener('submit', e => {
    e.preventDefault();
    const pin = $('#pin').value.trim();
    const ok = pin === (loginRole === 'pemilik' ? db.settings.pinPemilik : db.settings.pinKasir);
    $('#pinErr').hidden = ok; if (!ok) { $('#pin').select(); return; }
    role = loginRole; sessionStorage.setItem('np_role', role); $('#pin').value = ''; enter();
  });
  const logout = () => {
    if (order.items.length && !confirm('Pesanan yang belum disimpan akan dihapus. Tetap keluar?')) return;
    role = null; sessionStorage.removeItem('np_role'); resetOrder(); clearChat(); fMetode = ''; fMenu = ''; query = ''; $('#search').value = ''; setMode('menu'); closeModal();
    $('#shell').hidden = true; $('#login').hidden = false;
  };
  $('#logoutBtn').addEventListener('click', logout); $('#logoutBtnM').addEventListener('click', logout);

  function enter() {
    $('#login').hidden = true; $('#shell').hidden = false;
    $('#whoName').textContent = isOwner() ? 'Pemilik' : 'Kasir'; $('#avatar').textContent = isOwner() ? 'P' : 'K';
    $('#nav').innerHTML = NAV.filter(n => !n.owner || isOwner()).map(n => `<button class="nav-btn" data-v="${n.v}">${ic(n.icon)}<span class="full">${navLabel(n)}</span></button>`).join('');
    fitNavLabels();
    show('kasir');
  }
  const navLabel = (n, short) => short ? (!isOwner() && n.shortKasir) || n.short : (!isOwner() && n.labelKasir) || n.label;
  function fitNavLabels() {
    const small = matchMedia('(max-width: 1180px)').matches;
    $$('#nav .nav-btn').forEach(b => { const n = NAV.find(x => x.v === b.dataset.v); b.querySelector('span').textContent = navLabel(n, small); });
  }
  addEventListener('resize', fitNavLabels);
  $('#nav').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) show(b.dataset.v); });

  function show(v) {
    view = v;
    $$('#nav .nav-btn').forEach(b => b.classList.toggle('on', b.dataset.v === v));
    $$('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
    const n = NAV.find(x => x.v === v);
    $('#pageTitle').textContent = navLabel(n);
    const d = new Date();
    $('#pageSub').textContent = `${HARI[d.getDay()]}, ${tgl(d)}`;
    $('#topActions').innerHTML = '';
    ({ kasir: renderKasir, stok: renderStok, laporan: renderLaporan, kelola: renderKelola, atur: renderAtur })[v]();
    scrollTo(0, 0);
  }

  // ---------- Pesanan (keranjang) ----------
  let order;
  function resetOrder() { order = { items: [], nama: '', tipe: 'Makan di sini', sumber: 'Kasir', metode: 'Tunai', bayar: 0, startedAt: null }; }
  resetOrder();
  let cat = KATEGORI[0], jenisMie = 'Mie', mode = 'menu', query = '';

  function addItem(m, opt = {}) {
    if (!order.startedAt) order.startedAt = Date.now();
    const mie = m.pakaiMie ? (opt.mie || jenisMie) : '';
    const catatan = (opt.catatan || '').trim();
    const key = `${m.id}|${mie}|${catatan}`;
    const ex = order.items.find(i => i.key === key);
    if (ex) ex.qty += opt.qty || 1;
    else order.items.push({ key, menuId: m.id, nama: m.nama, kategori: m.kategori, harga: m.harga, qty: opt.qty || 1, mie, catatan });
    renderOrder(); renderCatalog(); renderBest();
  }
  const orderTotal = () => order.items.reduce((a, i) => a + i.harga * i.qty, 0);
  const orderCount = () => order.items.reduce((a, i) => a + i.qty, 0);

  // ---------- Tab 1: Kasir ----------
  function renderKasir() {
    $('#catChips').innerHTML = KATEGORI.map(k => `<button class="chip ${k === cat && !query ? 'on' : ''}" data-cat="${esc(k)}">${esc(k)}</button>`).join('');
    $('#mieChips').innerHTML = JENIS_MIE.map(j => `<button class="chip ${j === jenisMie ? 'on' : ''}" data-mie="${esc(j)}">${esc(j)}</button>`).join('');
    $('#examples').innerHTML = ['bang mie ayam pangsit 2 pedes, es teh 2', '[16/12 11.05] Rina: kak pesan mie-ayam komplit 1 tdk pake sawi, mi ayam bakso eko 2, jeruk panas 1. bks ya', 'mau mie ayam pangsit + bakso dua sama es jeruk, kerupuk 2']
      .map(t => `<button type="button" data-ex="${esc(t)}">${esc(t.length > 42 ? t.slice(0, 40) + '…' : t)}</button>`).join('');
    renderBest(); renderCatalog(); renderOrder(); updateAiStatus();
  }
  function renderBest() {
    const { list, adaRiwayat } = bestSellers(6);
    $('#bestNote').textContent = adaRiwayat ? 'Diurutkan dari penjualan 30 hari terakhir' : 'Belum ada riwayat penjualan, menampilkan pilihan pemilik';
    $('#bestRow').innerHTML = list.map((x, i) => {
      const q = order.items.filter(it => it.menuId === x.m.id).reduce((a, it) => a + it.qty, 0);
      return `<button class="best-card" data-add="${x.m.id}"><span class="rank">${i + 1}</span>
        <b>${esc(x.m.nama)}${x.m.kategori === 'Porsi Ekonomis' ? ' <span class="muted" style="font-weight:500">(Ekonomis)</span>' : ''}</b>
        <span class="meta"><span class="price money">${rp(x.m.harga)}</span><small>${x.pilihan && !x.q ? 'Pilihan pemilik' : fmt(x.q) + ' porsi terjual'}</small></span>
        ${q ? `<span class="qty-dot">${q}</span>` : ''}</button>`;
    }).join('') || '<p class="muted">Tandai menu unggulan di menu Kelola Menu & Resep.</p>';
  }
  function renderCatalog() {
    const q = query.trim().toLowerCase();
    const list = db.menu.filter(m => m.aktif && (q ? (m.nama + ' ' + (m.alias || []).join(' ') + ' ' + m.kategori).toLowerCase().includes(q) : m.kategori === cat));
    const showMie = q ? list.some(m => m.pakaiMie) : ['Porsi Penuh', 'Porsi Ekonomis'].includes(cat);
    $('#miePick').hidden = !showMie;
    $('#menuGrid').innerHTML = list.length ? `<div class="menu-grid">${list.map(m => {
      const q2 = order.items.filter(it => it.menuId === m.id).reduce((a, it) => a + it.qty, 0);
      const ok = canMake(m, m.pakaiMie ? jenisMie : '', order.items);
      return `<button class="menu-card ${q2 ? 'in' : ''} ${ok ? '' : 'out'}" data-add="${m.id}">
        <b>${esc(m.nama)}${q && m.kategori === 'Porsi Ekonomis' ? ' (Ekonomis)' : ''}</b>
        <span class="row" style="justify-content:space-between"><span class="price money">${rp(m.harga)}</span>${ok ? '' : '<span class="low">Stok kurang</span>'}</span>
        ${q2 ? `<span class="qty-dot">${q2}</span>` : ''}</button>`;
    }).join('')}</div>` : `<div class="empty">Tidak ada menu yang cocok dengan "${esc(query)}".</div>`;
  }
  $('#catChips').addEventListener('click', e => { const b = e.target.closest('[data-cat]'); if (!b) return; cat = b.dataset.cat; query = ''; $('#search').value = ''; renderKasir(); });
  $('#mieChips').addEventListener('click', e => { const b = e.target.closest('[data-mie]'); if (!b) return; jenisMie = b.dataset.mie; renderKasir(); });
  $('#search').addEventListener('input', e => { query = e.target.value; if (mode !== 'menu') setMode('menu'); renderKasir(); });
  const onAdd = e => { const b = e.target.closest('[data-add]'); if (b) addItem(menuById(b.dataset.add)); };
  $('#menuGrid').addEventListener('click', onAdd); $('#bestRow').addEventListener('click', onAdd);
  function setMode(m) {
    mode = m; $$('#modeSeg button').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
    $('#modeMenu').hidden = m !== 'menu'; $('#modeChat').hidden = m !== 'chat'; $('#searchWrap').hidden = m !== 'menu';
    if (m === 'chat') $('#chatText').focus();
  }
  $('#modeSeg').addEventListener('click', e => { const b = e.target.closest('[data-mode]'); if (b) setMode(b.dataset.mode); });

  function renderOrder() {
    const items = order.items, total = orderTotal();
    $('#custName').value = order.nama;
    $$('#typeSeg button').forEach(b => b.classList.toggle('on', b.dataset.type === order.tipe));
    $('#orderItems').innerHTML = items.length ? items.map((it, i) => `
      <div class="line">
        <div><div class="name">${esc(it.nama)}</div>
          <div class="sub">${it.kategori === 'Porsi Ekonomis' ? 'Porsi ekonomis, ' : ''}${it.mie && it.mie !== 'Mie' ? esc(it.mie) + ', ' : ''}<span class="money">${rp(it.harga)}</span></div></div>
        <div class="sum money">${rp(it.harga * it.qty)}</div>
        <div class="ctrl">
          ${it.catatan ? `<button class="note link" data-note="${i}" style="color:inherit">${esc(it.catatan)}</button>` : `<button class="link" data-note="${i}">+ Catatan</button>`}
          <div class="stepper"><button data-dq="${i}" data-d="-1" aria-label="Kurangi">−</button><b class="num">${it.qty}</b><button data-dq="${i}" data-d="1" aria-label="Tambah">+</button></div>
        </div>
      </div>`).join('') : `<div class="empty">${ic('cash')}<p style="margin-top:8px">Belum ada pesanan.<br>Pilih dari menu terlaris, katalog, atau tempel chat WA.</p></div>`;

    const short = shortages(items);
    const kembali = order.bayar - total;
    const canSave = items.length && (order.metode === 'QRIS' || order.bayar >= total);
    const quick = [...new Set([total, Math.ceil(total / 5000) * 5000, Math.ceil(total / 10000) * 10000, Math.ceil(total / 50000) * 50000, 100000])].filter(v => total > 0 && v >= total).sort((a, b) => a - b).slice(0, 4);
    $('#orderFoot').innerHTML = `
      ${short.length ? `<div class="notice bad">${ic('alert')}<div><b>Stok tidak cukup</b><br>${short.map(s => esc(shortageText(s))).join('<br>')}</div></div>` : ''}
      <div class="total-row"><span>Total (${orderCount()} porsi)</span><b class="money">${rp(total)}</b></div>
      <div class="seg pay-tabs" id="paySeg"><button data-pay="Tunai" class="${order.metode === 'Tunai' ? 'on' : ''}">Tunai</button><button data-pay="QRIS" class="${order.metode === 'QRIS' ? 'on' : ''}">QRIS</button></div>
      ${order.metode === 'Tunai' ? `<div class="cash">
          <label class="sr-only" for="cashIn">Uang diterima</label>
          <input class="input money" id="cashIn" inputmode="numeric" placeholder="Uang diterima" value="${order.bayar ? fmt(order.bayar) : ''}" ${items.length ? '' : 'disabled'}>
          <div class="quick">${quick.map(v => `<button type="button" data-cash="${v}">${v === total ? 'Uang pas' : fmt(v / 1000) + 'rb'}</button>`).join('')}</div>
          <div class="change"><span>Kembalian</span><b class="money ${kembali < 0 && order.bayar ? 'neg' : ''}" id="changeOut">${order.bayar ? (kembali >= 0 ? rp(kembali) : 'Kurang ' + rp(-kembali)) : 'Rp0'}</b></div>
        </div>` : `<p class="help">QR berisi nominal ${rp(total)} akan ditampilkan untuk dipindai pelanggan.</p>`}
      <button class="btn primary lg block" id="confirmBtn" ${canSave ? '' : 'disabled'}>${ic('check')}${order.metode === 'QRIS' ? 'Tampilkan QRIS & konfirmasi' : 'Konfirmasi & simpan'}</button>`;
    // bar bawah (HP)
    $('#sheetBar').hidden = !items.length || $('#order').classList.contains('open');
    $('#sheetTotal').textContent = rp(total); $('#sheetCount').textContent = `${orderCount()} porsi`;
  }
  $('#orderItems').addEventListener('click', e => {
    const s = e.target.closest('[data-dq]'), n = e.target.closest('[data-note]');
    if (s) { const it = order.items[+s.dataset.dq]; it.qty += +s.dataset.d; if (it.qty <= 0) order.items.splice(+s.dataset.dq, 1); if (!order.items.length) order.startedAt = null; renderOrder(); renderCatalog(); renderBest(); }
    if (n) {
      const it = order.items[+n.dataset.note];
      modal(`<div class="modal-head"><h3>Catatan untuk ${esc(it.nama)}</h3><button class="icon-btn" data-close>${ic('x')}</button></div>
        <form class="modal-body" id="noteForm"><input class="input" id="noteIn" maxlength="80" value="${esc(it.catatan)}" placeholder="Contoh: pedas, tanpa sawi, kuah pisah">
        <div class="chips" style="margin-top:10px">${['pedas', 'tidak pedas', 'tanpa sawi', 'kuah pisah', 'bungkus'].map(c => `<button type="button" class="chip" data-c="${c}">${c}</button>`).join('')}</div>
        <div class="row end" style="margin-top:16px"><button class="btn primary">Simpan catatan</button></div></form>`);
      $$('[data-c]').forEach(b => b.onclick = () => { const v = $('#noteIn').value.trim(); $('#noteIn').value = v ? v + ', ' + b.dataset.c : b.dataset.c; });
      $('#noteForm').onsubmit = ev => { ev.preventDefault(); it.catatan = $('#noteIn').value.trim(); it.key = `${it.menuId}|${it.mie}|${it.catatan}`; closeModal(); renderOrder(); };
      $('#noteIn').focus();
    }
  });
  $('#custName').addEventListener('input', e => { order.nama = e.target.value; });
  $('#typeSeg').addEventListener('click', e => { const b = e.target.closest('[data-type]'); if (b) { order.tipe = b.dataset.type; renderOrder(); } });
  $('#clearBtn').addEventListener('click', () => { if (order.items.length && confirm('Kosongkan pesanan ini?')) { resetOrder(); renderKasir(); } });
  $('#orderFoot').addEventListener('click', e => {
    const p = e.target.closest('[data-pay]'), c = e.target.closest('[data-cash]');
    if (p) { order.metode = p.dataset.pay; renderOrder(); }
    if (c) { order.bayar = +c.dataset.cash; renderOrder(); }
    if (e.target.closest('#confirmBtn')) confirmOrder();
  });
  $('#orderFoot').addEventListener('input', e => {
    if (e.target.id !== 'cashIn') return;
    const v = parseInt(e.target.value.replace(/\D/g, ''), 10) || 0; order.bayar = v;
    e.target.value = v ? fmt(v) : '';
    const k = v - orderTotal(); const out = $('#changeOut');
    out.textContent = v ? (k >= 0 ? rp(k) : 'Kurang ' + rp(-k)) : 'Rp0'; out.classList.toggle('neg', k < 0 && v > 0);
    $('#confirmBtn').disabled = !(order.items.length && v >= orderTotal());
  });
  // Bottom sheet di HP
  const sheetMode = () => matchMedia('(max-width: 1023px)').matches;
  function openSheet() { $('#order').classList.add('open'); $('#sheetBar').hidden = true; if (!$('.scrim')) { const d = document.createElement('div'); d.className = 'scrim'; d.onclick = closeSheet; $('#v-kasir').appendChild(d); } }
  function closeSheet() { $('#order').classList.remove('open'); $('.scrim')?.remove(); renderOrder(); }
  $('#sheetBar').addEventListener('click', openSheet);
  $('.order-head').addEventListener('click', e => { if (!e.target.closest('input,button') && $('#order').classList.contains('open')) closeSheet(); });

  // Konfirmasi: kontrol manusia — stok & laporan hanya berubah setelah tombol ini
  function confirmOrder() {
    if (!order.items.length) return;
    const short = shortages(order.items);
    if (short.length) {
      modal(`<div class="modal-head"><h3>Pesanan belum bisa disimpan</h3><button class="icon-btn" data-close>${ic('x')}</button></div>
        <div class="modal-body"><div class="notice bad">${ic('alert')}<div>${short.map(s => esc(shortageText(s))).join('<br>')}</div></div>
        <p class="help" style="margin-top:12px">Kurangi jumlah pesanan, ganti menu, atau minta pemilik mencatat belanja bahan di tab Stok Bahan Baku.</p></div>
        <div class="modal-foot"><button class="btn" data-close>Kembali ke pesanan</button></div>`);
      return;
    }
    const total = orderTotal();
    if (order.metode === 'Tunai') { if (order.bayar < total) return toast('Uang diterima kurang dari total.'); return saveOrder(); }
    let payload = Qris.valid(db.settings.qris) ? db.settings.qris : Qris.demo();
    const demo = payload === Qris.demo();
    payload = Qris.withAmount(payload, total);
    const qr = qrcode(0, 'M'); qr.addData(payload); qr.make();
    modal(`<div class="modal-head"><h3>Pembayaran QRIS</h3><button class="icon-btn" data-close>${ic('x')}</button></div>
      <div class="modal-body qr-wrap">
        <span class="muted">Total tagihan</span><span class="big-total money">${rp(total)}</span>
        <div class="qr-frame">${qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true })}</div>
        <p class="help">Nominal sudah tertanam di QR. Setelah pelanggan membayar, cek notifikasi masuk lalu konfirmasi.</p>
        ${demo ? '<div class="notice warn" style="text-align:left">' + ic('alert') + '<span>QRIS demo untuk uji coba. Pasang QRIS toko asli di Pengaturan agar bisa dibayar.</span></div>' : ''}
      </div>
      <div class="modal-foot"><button class="btn" data-close>Batal</button><button class="btn qris" id="qrisOk">${ic('check')}Pembayaran masuk, simpan</button></div>`);
    $('#qrisOk').onclick = () => { order.bayar = total; saveOrder(); };
  }

  function nextId(d = new Date()) {
    const k = 'TRX-' + ymd(d).replace(/-/g, '');
    return `${k}-${String(db.trx.filter(t => t.id.startsWith(k)).length + 1).padStart(4, '0')}`;
  }
  function saveOrder() {
    const total = orderTotal(); const now = Date.now();
    const items = order.items.map(i => { const m = menuById(i.menuId); const hpp = Math.round(hppOf(m, i.mie)); return { menuId: i.menuId, nama: i.nama, kategori: i.kategori, harga: i.harga, qty: i.qty, mie: i.mie, catatan: i.catatan, hpp }; });
    const t = {
      id: nextId(), waktu: now, nama: order.nama.trim().slice(0, 40), tipe: order.tipe, sumber: order.sumber, metode: order.metode,
      total, bayar: order.metode === 'Tunai' ? order.bayar : total, kembali: order.metode === 'Tunai' ? order.bayar - total : 0,
      hpp: items.reduce((a, i) => a + i.hpp * i.qty, 0), items, status: 'Lunas', kasir: role,
      durasi: order.startedAt ? Math.round((now - order.startedAt) / 1000) : null
    };
    const need = needFor(t.items);
    need.forEach((q, id) => { const b = bahanById(id); if (b) { b.stok -= q; db.log.push({ waktu: now, bahanId: id, ubah: -q, jenis: 'Penjualan', ref: t.id }); } });
    db.trx.push(t); trimLog();
    if (!persist('trx', 'bahan', 'log')) return;
    resetOrder(); closeModal(); $('#order').classList.remove('open'); $('.scrim')?.remove(); renderKasir();
    toast('Transaksi tersimpan. Stok dan menu terlaris diperbarui.');
    receiptModal(t, true);
  }
  const trimLog = () => { if (db.log.length > 2000) db.log = db.log.slice(-2000); };

  // ---------- Struk ----------
  function receiptHtml(t) {
    const d = new Date(t.waktu);
    return `<div class="receipt">
      <div class="c"><b>${esc(db.settings.nama)}</b><br>${esc(db.settings.alamat)}</div><hr>
      <div class="rw"><span>${t.id}</span></div><div class="rw"><span>${tgl(d)}</span><span>${jam(d)}</span></div>
      ${t.nama ? `<div class="rw"><span>Pemesan</span><span>${esc(t.nama)}</span></div>` : ''}<div class="rw"><span>${esc(t.tipe)}</span><span>${esc(t.sumber)}</span></div><hr>
      ${t.items.map(i => `<div>${esc(i.nama)}${i.kategori === 'Porsi Ekonomis' ? ' (Eko)' : ''}${i.mie && i.mie !== 'Mie' ? ' - ' + esc(i.mie) : ''}</div>
        ${i.catatan ? `<div style="padding-left:8px">* ${esc(i.catatan)}</div>` : ''}<div class="rw"><span>${i.qty} x ${fmt(i.harga)}</span><span>${fmt(i.qty * i.harga)}</span></div>`).join('')}
      <hr><div class="rw"><b>TOTAL</b><b>${fmt(t.total)}</b></div><div class="rw"><span>${t.metode}</span><span>${fmt(t.bayar)}</span></div>
      ${t.metode === 'Tunai' ? `<div class="rw"><span>Kembali</span><span>${fmt(t.kembali)}</span></div>` : ''}
      ${t.status === 'Batal' ? '<hr><div class="c"><b>*** DIBATALKAN ***</b></div>' : ''}<hr><div class="c">Terima kasih, selamat menikmati!</div></div>`;
  }
  function receiptText(t) {
    const d = new Date(t.waktu); const L = [];
    L.push(`*${db.settings.nama}*`, db.settings.alamat, '', `${t.id}`, `${tgl(d)} ${jam(d)}${t.nama ? ' | ' + t.nama : ''}`, '');
    t.items.forEach(i => L.push(`${i.qty}x ${i.nama}${i.kategori === 'Porsi Ekonomis' ? ' (Eko)' : ''}${i.mie && i.mie !== 'Mie' ? ' - ' + i.mie : ''}  ${rp(i.qty * i.harga)}${i.catatan ? `\n   (${i.catatan})` : ''}`));
    L.push('', `*Total: ${rp(t.total)}*`, `Bayar ${t.metode}: ${rp(t.bayar)}${t.metode === 'Tunai' ? ` | Kembali ${rp(t.kembali)}` : ''}`, '', 'Terima kasih!');
    return L.join('\n');
  }
  function receiptModal(t, fresh) {
    modal(`<div class="modal-head"><h3>${fresh ? 'Transaksi tersimpan' : 'Struk ' + t.id}</h3><button class="icon-btn" data-close>${ic('x')}</button></div>
      <div class="modal-body">${fresh ? `<div class="done-icon">${ic('check')}</div><p class="muted" style="text-align:center;margin-bottom:12px">${t.metode}${t.metode === 'Tunai' ? ', kembalian ' + rp(t.kembali) : ''}</p>` : ''}
      ${receiptHtml(t)}${t.alasanBatal ? `<p class="help" style="margin-top:10px">Alasan batal: ${esc(t.alasanBatal)}</p>` : ''}</div>
      <div class="modal-foot"><button class="btn" id="rPrint">${ic('print')}Cetak</button><button class="btn" id="rWa">${ic('wa')}Kirim WA</button>${fresh ? `<button class="btn primary" data-close>Pesanan baru</button>` : ''}</div>`);
    $('#rPrint').onclick = () => { $('#receiptPrint').innerHTML = receiptHtml(t); document.body.classList.add('print-receipt'); print(); setTimeout(() => document.body.classList.remove('print-receipt'), 400); };
    $('#rWa').onclick = () => open('https://wa.me/?text=' + encodeURIComponent(receiptText(t)), '_blank', 'noopener');
  }

  // ---------- Chat WA + AI ----------
  let aiAvailable = null;
  async function checkAi() {
    if (!db.settings.aiOnline || !navigator.onLine || location.protocol === 'file:') { aiAvailable = false; return false; }
    try { const r = await fetch('/api/parse', { cache: 'no-store' }); const j = await r.json(); aiAvailable = !!j.ai; return j; } catch { aiAvailable = false; return false; }
  }
  function updateAiStatus() {
    const el = $('#aiStatus');
    if (!db.settings.aiOnline) el.textContent = 'AI online dimatikan, memakai pembaca lokal';
    else if (aiAvailable === true) el.textContent = 'AI Gemini aktif';
    else if (aiAvailable === false) el.textContent = navigator.onLine ? 'AI belum terhubung, memakai pembaca lokal' : 'Offline, memakai pembaca lokal';
    else el.textContent = 'Memeriksa koneksi AI…';
  }
  function aiNote(j) {
    if (j.error === 'AI_NOT_CONFIGURED') return 'AI belum dipasang, dibaca di perangkat';
    if (j.error === 'AI_KEY_INVALID') return 'API key Gemini ditolak, dibaca di perangkat';
    if (j.error === 'AI_QUOTA') return 'Kuota AI gratis habis, dibaca di perangkat';
    return 'AI tidak tersedia, dibaca di perangkat';
  }
  let parsed = null, aiSeq = 0;
  const RESULT_EMPTY = '<div class="empty">Hasil bacaan muncul di sini. Kasir memeriksa dulu sebelum dimasukkan ke pesanan.</div>';
  function clearChat() { parsed = null; aiSeq++; $('#chatText').value = ''; $('#parseResult').innerHTML = RESULT_EMPTY; const b = $('#parseBtn'); b.disabled = false; b.innerHTML = `${ic('spark')}Baca pesanan`; }
  const confident = r => r.items.length && !r.tidakDikenali.length && r.items.every(i => !i.perluCek);
  const asParsed = (res, note) => ({ ...res, note, cek: res.items.map(i => !i.perluCek), pending: false, edited: false });
  $('#examples').addEventListener('click', e => { const b = e.target.closest('[data-ex]'); if (b) { $('#chatText').value = b.dataset.ex; $('#chatText').focus(); } });
  $('#parseBtn').addEventListener('click', async () => {
    const text = $('#chatText').value.trim();
    if (!text) return toast('Tempel chat pesanan terlebih dahulu.');
    const seq = ++aiSeq;
    // 1) Pembaca lokal: hasil langsung muncul tanpa menunggu internet
    const lokal = Parser.parse(text, db.menu);
    const aiOn = db.settings.aiOnline && navigator.onLine && location.protocol !== 'file:' && aiAvailable !== false;
    if (confident(lokal) || !aiOn) {
      parsed = asParsed(lokal, confident(lokal) ? 'Dibaca langsung di perangkat' : navigator.onLine ? 'Dibaca di perangkat' : 'Offline, dibaca di perangkat');
      return renderParsed();
    }
    // 2) Chat kurang jelas: tampilkan hasil lokal dulu, AI memeriksa ulang di belakang
    parsed = asParsed(lokal, 'Hasil sementara'); parsed.pending = true; renderParsed();
    const active = db.menu.filter(m => m.aktif);
    let res = null, note = '';
    try {
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 10000);
      const r = await fetch('/api/parse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctl.signal,
        body: JSON.stringify({ text, menu: active.map(m => ({ id: m.id, nama: m.nama, kategori: m.kategori, alias: m.alias || [] })) }) });
      clearTimeout(tm);
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) { res = Parser.sanitizeAI(j.data, db.menu); note = 'Diperiksa ulang oleh AI'; aiAvailable = true; }
      else { note = aiNote(j); aiAvailable = false; console.warn('AI gagal:', j); }
    } catch { note = 'AI tidak merespons, dibaca di perangkat'; aiAvailable = false; }
    if (seq !== aiSeq || !parsed) return;            // chat sudah diganti / dibatalkan
    updateAiStatus();
    if (parsed.edited) { parsed.pending = false; renderParsed(); if (res) toast('Hasil AI tidak dipakai karena hasil sudah Anda ubah.'); return; }
    parsed = res ? asParsed(res, note) : { ...parsed, note, pending: false };
    renderParsed();
  });
  function renderParsed() {
    const box = $('#parseResult'); const p = parsed;
    if (!p) return;
    const opts = (sel, kosong) => (kosong ? '<option value="">Pilih menu…</option>' : '') + KATEGORI.map(k => `<optgroup label="${esc(k)}">${db.menu.filter(m => m.aktif && m.kategori === k).map(m => `<option value="${m.id}" ${m.id === sel ? 'selected' : ''}>${esc(m.nama)}</option>`).join('')}</optgroup>`).join('');
    const perlu = p.cek.filter(c => !c).length;
    box.innerHTML = `<div class="card-head"><h3>Hasil bacaan</h3><span class="badge ${p.sumber === 'ai' ? 'ai' : 'tunai'}">${esc(p.note)}</span></div>
      ${p.pending ? `<div class="card-pad" style="padding-bottom:0"><div class="notice info">${ic('spark')}<span>Chat kurang jelas, AI sedang memeriksa ulang. Hasil di bawah sudah bisa diperiksa.</span></div></div>` : ''}
      <div class="card-pad" style="padding-bottom:4px"><label class="field"><span>Nama pemesan</span><input class="input" id="pName" value="${esc(p.nama)}" placeholder="Tidak disebut di chat"></label></div>
      <div class="parse-result">${p.items.map((it, i) => {
        const m = menuById(it.menuId);
        return `<div class="item ${p.cek[i] ? '' : 'check'}" data-i="${i}">
          <div style="display:grid;gap:6px">
            <select class="select" data-f="menuId">${opts(it.menuId)}</select>
            <div class="row">${m?.pakaiMie ? `<select class="select" data-f="mie" style="width:auto">${JENIS_MIE.map(j => `<option ${j === it.mie ? 'selected' : ''}>${j}</option>`).join('')}</select>` : ''}
              <input class="input" data-f="catatan" value="${esc(it.catatan)}" placeholder="Catatan" style="flex:1;min-width:120px"></div>
          </div>
          <div style="display:grid;gap:6px;justify-items:end;align-content:start">
            <div class="stepper"><button data-q="-1">−</button><b class="num">${it.qty}</b><button data-q="1">+</button></div>
            <button class="link red" data-rm>Hapus</button>
          </div>
          ${!p.cek[i] ? `<div class="why">${ic('alert')}<span><b>Perlu dicek:</b> ${esc(it.alasan)}</span> <button class="btn sm" data-ok>Sudah benar</button></div>` : ''}
          ${it.teks ? `<div class="src">Dari chat: "${esc(it.teks)}"</div>` : ''}
        </div>`;
      }).join('') || '<div class="empty">Belum ada menu yang dikenali dari chat ini.</div>'}</div>
      ${p.tidakDikenali.length ? `<div class="card-pad unknown"><div class="notice warn" style="margin-bottom:10px">${ic('alert')}<span><b>Tidak dikenali.</b> Jika Anda tahu maksud pelanggan, pilih menunya. Jika bukan menu (misal kerupuk), abaikan saja.</span></div>
        ${p.tidakDikenali.map((t, k) => `<div class="unk-row" data-u="${k}"><span class="unk-text">"${esc(t)}"</span><select class="select" data-upick>${opts('', true)}</select><button class="btn sm" data-uadd>Tambahkan</button><button class="link" data-uskip>Abaikan</button></div>`).join('')}</div>` : ''}
      <div class="card-pad" style="border-top:1px solid var(--line);display:grid;gap:10px">
        <button class="btn sm" id="pMore" style="justify-self:start">${ic('plus')}Tambah menu lain</button>
        <button class="btn primary block" id="pAdd" ${p.items.length && !perlu ? '' : 'disabled'}>${perlu ? `${perlu} item perlu dicek dulu` : p.items.length ? `Masukkan ${p.items.length} item ke pesanan` : 'Belum ada item'}</button></div>`;
  }
  const newItem = (m, teks = '') => ({ menuId: m.id, nama: m.nama, kategori: m.kategori, qty: 1, mie: m.pakaiMie ? 'Mie' : '', catatan: '', perluCek: false, alasan: '', teks });
  $('#parseResult').addEventListener('click', e => {
    if (!parsed) return;
    const row = e.target.closest('[data-i]'); const i = row ? +row.dataset.i : -1;
    const touch = () => { parsed.edited = true; renderParsed(); };
    if (e.target.closest('[data-q]')) { const it = parsed.items[i]; it.qty = Math.max(1, it.qty + +e.target.closest('[data-q]').dataset.q); touch(); }
    if (e.target.closest('[data-rm]')) { parsed.items.splice(i, 1); parsed.cek.splice(i, 1); touch(); }
    if (e.target.closest('[data-ok]')) { parsed.cek[i] = true; touch(); }
    const u = e.target.closest('[data-u]');
    if (u && e.target.closest('[data-uadd]')) {
      const m = menuById(u.querySelector('[data-upick]').value); if (!m) return toast('Pilih menunya dulu.');
      const k = +u.dataset.u; parsed.items.push(newItem(m, parsed.tidakDikenali[k])); parsed.cek.push(true); parsed.tidakDikenali.splice(k, 1); touch();
    }
    if (u && e.target.closest('[data-uskip]')) { parsed.tidakDikenali.splice(+u.dataset.u, 1); touch(); }
    if (e.target.closest('#pMore')) { const m = bestSellers(1).list[0]?.m || db.menu.find(x => x.aktif); parsed.items.push(newItem(m)); parsed.cek.push(false); parsed.items[parsed.items.length - 1].alasan = 'Pilih menu yang dimaksud'; touch(); }
    if (e.target.closest('#pAdd')) {
      parsed.items.forEach(it => addItem(menuById(it.menuId), { qty: it.qty, mie: it.mie, catatan: it.catatan }));
      order.nama = $('#pName').value.trim() || order.nama; order.sumber = 'WhatsApp'; order.tipe = 'Bungkus';
      clearChat();
      $('#parseResult').innerHTML = '<div class="empty">Pesanan dari chat sudah masuk ke panel pesanan. Tambah menu lain dari katalog bila perlu, lalu konfirmasi pembayaran.</div>';
      setMode('menu'); renderOrder(); toast('Pesanan dari chat masuk. Katalog menu dibuka untuk tambahan.');
      if (sheetMode()) openSheet();
    }
  });
  $('#parseResult').addEventListener('change', e => {
    if (!parsed) return;
    const row = e.target.closest('[data-i]'); if (!row || !e.target.dataset.f) return;
    const it = parsed.items[+row.dataset.i]; const f = e.target.dataset.f; parsed.edited = true;
    if (f === 'menuId') { const m = menuById(e.target.value); it.menuId = m.id; it.nama = m.nama; it.kategori = m.kategori; it.mie = m.pakaiMie ? (it.mie || 'Mie') : ''; parsed.cek[+row.dataset.i] = true; renderParsed(); }
    else it[f] = e.target.value;
  });
  $('#parseResult').addEventListener('input', e => { if (e.target.id === 'pName' && parsed) parsed.nama = e.target.value; });

  // ---------- Tab 2: Stok ----------
  function renderStok() {
    const plan = restockPlan();
    const menipis = db.bahan.filter(b => b.stok > 0 && b.stok <= b.min).length, habis = db.bahan.filter(b => b.stok <= 0).length;
    if (isOwner()) $('#topActions').innerHTML = `<button class="btn" id="addBahan">${ic('plus')}Tambah bahan</button>`;
    $('#v-stok').innerHTML = `
      <div class="stock-sum">
        <div class="stat ${habis ? 'hero' : ''}"><small>Bahan habis</small><b>${habis}</b><span class="foot">dari ${db.bahan.length} bahan</span></div>
        <div class="stat"><small>Bahan menipis</small><b>${menipis}</b><span class="foot">di bawah batas minimum</span></div>
        <div class="stat"><small>Perlu dibeli untuk besok</small><b>${plan.filter(p => p.beli > 0).length}</b><span class="foot">lihat rekomendasi di bawah</span></div>
      </div>
      ${isOwner() ? '' : `<div class="notice info" style="margin-bottom:16px">${ic('alert')}<span>Stok berkurang otomatis setiap transaksi dikonfirmasi. Penambahan dan koreksi stok dilakukan oleh pemilik.</span></div>`}
      <div class="card" style="margin-bottom:16px"><div class="card-head"><h3>Sisa stok bahan</h3><span class="help">Batas minimum memicu status Menipis</span></div>
      <div class="table-wrap"><table class="t"><thead><tr><th>Bahan</th><th class="r">Sisa</th><th class="hide-sm">Persediaan</th><th>Status</th><th class="hide-sm">Perkiraan habis</th>${isOwner() ? '<th class="r hide-sm">Harga/satuan</th><th class="r"></th>' : ''}</tr></thead><tbody>
      ${db.bahan.map(b => {
        const [cls, label] = stockStatus(b); const p = plan.find(x => x.b === b);
        const pct = Math.max(0, Math.min(100, b.stok / (b.min * 4) * 100));
        return `<tr><td><b>${esc(b.nama)}</b></td><td class="r num">${fmtQty(b.stok, b)}</td>
          <td class="hide-sm"><div class="meter"><i class="${cls === 'ok' ? '' : cls}" style="width:${pct}%"></i></div></td>
          <td><span class="badge ${cls}">${label}</span></td>
          <td class="hide-sm muted">${p.hari === null ? 'Belum ada data' : p.hari < 1 ? 'Hari ini' : '± ' + Math.floor(p.hari) + ' hari'}</td>
          ${isOwner() ? `<td class="r num hide-sm">${rp(b.harga)}</td><td class="actions"><button class="link" data-buy="${b.id}">Catat belanja</button><button class="link" data-adj="${b.id}">Koreksi</button><button class="link" data-edit-b="${b.id}">Ubah</button></td>` : ''}</tr>`;
      }).join('')}</tbody></table></div></div>
      ${isOwner() ? restockCard(plan) : ''}
      <div class="card"><div class="card-head"><h3>Pergerakan stok terakhir</h3></div>
      <div class="table-wrap"><table class="t"><thead><tr><th>Waktu</th><th>Bahan</th><th>Jenis</th><th class="r">Perubahan</th><th class="hide-sm">Referensi</th></tr></thead><tbody>
      ${db.log.slice(-25).reverse().map(l => { const b = bahanById(l.bahanId); const d = new Date(l.waktu);
        return `<tr><td class="num">${d.getDate()}/${d.getMonth() + 1} ${jam(d)}</td><td>${esc(b?.nama || l.bahanId)}</td><td>${esc(l.jenis)}</td><td class="r num" style="color:${l.ubah < 0 ? 'var(--cabai)' : 'var(--hijau)'}">${l.ubah > 0 ? '+' : ''}${fmtQty(l.ubah, b)}</td><td class="hide-sm muted">${esc(l.ref || '')}</td></tr>`; }).join('') || '<tr><td colspan="5" class="empty">Belum ada pergerakan stok.</td></tr>'}
      </tbody></table></div></div>`;
    $('#addBahan')?.addEventListener('click', () => bahanForm(null));
  }
  function restockCard(plan) {
    const rows = plan.filter(p => p.beli > 0);
    return `<div class="card" style="margin-bottom:16px"><div class="card-head"><h3>Rekomendasi belanja untuk besok</h3><span class="help">Rata-rata pemakaian 7 hari + 20% cadangan + batas minimum</span></div>
      <div class="table-wrap"><table class="t"><thead><tr><th>Bahan</th><th class="r">Sisa</th><th class="r hide-sm">Pemakaian/hari</th><th class="r">Saran beli</th><th class="r hide-sm">Perkiraan biaya</th></tr></thead><tbody>
      ${rows.map(p => `<tr><td><b>${esc(p.b.nama)}</b></td><td class="r num">${fmtQty(p.b.stok, p.b)}</td><td class="r num hide-sm">${fmtQty(Math.round(p.avg), p.b)}</td><td class="r num"><b>${fmtQty(p.beli, p.b)}</b></td><td class="r num hide-sm">${rp(p.beli * p.b.harga)}</td></tr>`).join('')
        || `<tr><td colspan="5"><div class="notice ok">${ic('check')}<span>Stok cukup untuk besok. Belum perlu belanja.</span></div></td></tr>`}
      ${rows.length ? `<tr><td colspan="4"><b>Total perkiraan belanja</b></td><td class="r num"><b>${rp(rows.reduce((a, p) => a + p.beli * p.b.harga, 0))}</b></td></tr>` : ''}</tbody></table></div></div>`;
  }
  $('#v-stok').addEventListener('click', e => {
    const buy = e.target.closest('[data-buy]'), adj = e.target.closest('[data-adj]'), ed = e.target.closest('[data-edit-b]');
    if (buy || adj) {
      const b = bahanById((buy || adj).dataset.buy || (adj && adj.dataset.adj)); const isBuy = !!buy;
      modal(`<div class="modal-head"><h3>${isBuy ? 'Catat belanja' : 'Koreksi stok'}: ${esc(b.nama)}</h3><button class="icon-btn" data-close>${ic('x')}</button></div>
        <form class="modal-body" id="stokForm"><p class="help" style="margin-bottom:12px">Sisa di sistem: <b>${fmtQty(b.stok, b)}</b>.${isBuy ? '' : ' Isi jumlah hasil hitung fisik, bukan selisihnya.'}</p>
        <label class="field"><span>${isBuy ? `Jumlah dibeli (${b.satuan})` : `Jumlah sebenarnya setelah dihitung (${b.satuan})`}</span><input class="input num" id="sqIn" inputmode="numeric" autocomplete="off" required placeholder="Angka bulat, contoh 120"></label>
        <div class="stok-preview" id="sqPrev" aria-live="polite"></div>
        ${isBuy ? '' : '<label class="field"><span>Alasan koreksi</span><input class="input" id="sAlasan" placeholder="Contoh: hitung ulang akhir hari, bahan rusak" required></label>'}
        <div class="row end"><button class="btn primary" id="sqSave" disabled>${isBuy ? 'Simpan belanja' : 'Simpan koreksi'}</button></div></form>`);
      const inp = $('#sqIn'); inp.focus();
      const preview = () => {
        const v = parseQty(inp.value); const out = $('#sqPrev');
        if (v === null) { out.innerHTML = inp.value.trim() ? `<span class="error-text">Gunakan angka bulat tanpa koma, misalnya 120 atau 1.250 (seribu dua ratus lima puluh).</span>` : ''; $('#sqSave').disabled = true; return null; }
        const akhir = isBuy ? b.stok + v : v, ubah = akhir - b.stok;
        out.innerHTML = `<div class="sp-row"><span>Sebelum</span><b class="num">${fmtQty(b.stok, b)}</b></div><div class="sp-row"><span>Sesudah</span><b class="num">${fmtQty(akhir, b)}</b></div>
          <div class="sp-row"><span>Perubahan</span><b class="num" style="color:${ubah < 0 ? 'var(--cabai)' : 'var(--hijau)'}">${ubah > 0 ? '+' : ubah < 0 ? '−' : ''}${fmtQty(Math.abs(ubah), b)}</b></div>
          ${!isBuy && b.stok > 0 && ubah < -0.5 * b.stok ? `<div class="notice warn" style="margin-top:8px">${ic('alert')}<span>Stok turun lebih dari setengah. Pastikan angkanya benar.</span></div>` : ''}`;
        $('#sqSave').disabled = !isBuy && ubah === 0 ? true : false; return v;
      };
      inp.oninput = preview;
      $('#stokForm').onsubmit = ev => {
        ev.preventDefault(); const v = preview();
        if (v === null) return toast('Isi jumlah dengan angka bulat.');
        const ubah = isBuy ? v : v - b.stok; if (!isBuy && ubah === 0) return toast('Jumlahnya sama dengan sisa di sistem.');
        b.stok = isBuy ? b.stok + v : v;
        db.log.push({ waktu: Date.now(), bahanId: b.id, ubah, jenis: isBuy ? 'Belanja' : 'Koreksi', ref: isBuy ? '' : $('#sAlasan').value.trim() });
        trimLog(); persist('bahan', 'log'); closeModal(); renderStok(); toast(isBuy ? `Belanja tercatat. Stok ${b.nama.toLowerCase()} sekarang ${fmtQty(b.stok, b)}.` : `Stok ${b.nama.toLowerCase()} dikoreksi menjadi ${fmtQty(b.stok, b)}.`);
      };
    }
    if (ed) bahanForm(bahanById(ed.dataset.editB));
  });
  function bahanForm(b) {
    modal(`<div class="modal-head"><h3>${b ? 'Ubah bahan' : 'Tambah bahan'}</h3><button class="icon-btn" data-close>${ic('x')}</button></div>
      <form class="modal-body" id="bForm">
        <label class="field"><span>Nama bahan</span><input class="input" id="bNama" value="${esc(b?.nama || '')}" required></label>
        <div class="grid-2"><label class="field"><span>Satuan</span><input class="input" id="bSat" value="${esc(b?.satuan || 'gram')}" required></label>
        <label class="field"><span>Harga per satuan (Rp)</span><input class="input" id="bHarga" inputmode="decimal" value="${b?.harga ?? ''}" required></label></div>
        <div class="grid-2"><label class="field"><span>Batas minimum</span><input class="input" id="bMin" inputmode="numeric" value="${b?.min ?? ''}" required></label>
        ${b ? '' : '<label class="field"><span>Stok awal</span><input class="input" id="bStok" inputmode="numeric" value="0" required></label>'}</div>
        <div class="row end"><button class="btn primary">Simpan bahan</button></div></form>`);
    $('#bForm').onsubmit = ev => {
      ev.preventDefault();
      const min = parseQty($('#bMin').value), stok = b ? 0 : parseQty($('#bStok').value);
      if (min === null || stok === null) return toast('Batas minimum dan stok awal diisi angka bulat, contoh 120.');
      const data = { nama: $('#bNama').value.trim(), satuan: $('#bSat').value.trim(), harga: parseFloat($('#bHarga').value.replace(',', '.')) || 0, min };
      if (b) Object.assign(b, data); else db.bahan.push({ id: 'B' + Date.now(), stok, ...data });
      persist('bahan'); closeModal(); renderStok(); toast('Bahan tersimpan.');
    };
  }

  // ---------- Tab 3: Laporan (pemilik) / Riwayat hari ini (kasir) ----------
  let txLimit = 50, period = 'harian', pDate = ymd(new Date()), pMonth = ym(new Date()), pYear = new Date().getFullYear();
  let fMetode = '', fMenu = '';      // filter laporan: metode bayar dan nama menu
  function periodRange() {
    if (!isOwner() || period === 'harian') { const d = new Date((isOwner() ? pDate : ymd(new Date())) + 'T00:00'); return { a: d.getTime(), b: d.getTime() + DAY, label: `${HARI[d.getDay()]}, ${tgl(d)}`, unit: 'jam' }; }
    if (period === 'bulanan') { const [y, m] = pMonth.split('-').map(Number); return { a: new Date(y, m - 1, 1).getTime(), b: new Date(y, m, 1).getTime(), label: `${BULAN[m - 1]} ${y}`, unit: 'hari', y, m }; }
    return { a: new Date(pYear, 0, 1).getTime(), b: new Date(pYear + 1, 0, 1).getTime(), label: `Tahun ${pYear}`, unit: 'bulan' };
  }
  // Item yang dihitung pada sebuah transaksi sesuai filter menu
  const itemsOf = t => fMenu ? t.items.filter(i => i.nama === fMenu) : t.items;
  const nilai = t => itemsOf(t).reduce((a, i) => a + i.harga * i.qty, 0);
  const hppTrx = t => fMenu ? itemsOf(t).reduce((a, i) => a + (i.hpp || 0) * i.qty, 0) : (t.hpp || 0);
  const lolosFilter = t => (!fMetode || t.metode === fMetode) && (!fMenu || t.items.some(i => i.nama === fMenu));
  function txTable(list, limit, owner) {
    return `<div class="table-wrap"><table class="t"><thead><tr><th>No. transaksi</th><th>Waktu</th><th class="hide-sm">Pemesan</th><th class="hide-sm">Pesanan</th><th>Bayar</th><th class="r">Total</th><th>Status</th><th></th></tr></thead><tbody>
      ${list.slice().sort((a, b) => b.waktu - a.waktu).slice(0, limit).map(t => { const d = new Date(t.waktu);
        return `<tr class="${t.status === 'Batal' ? 'void' : ''}"><td class="num"><span class="strike">${t.id}</span></td><td class="num">${owner && period !== 'harian' ? d.getDate() + '/' + (d.getMonth() + 1) + ' ' : ''}${jam(d)}</td>
        <td class="hide-sm">${esc(t.nama || '–')}${t.sumber === 'WhatsApp' ? ' <span class="badge ai">WA</span>' : ''}</td>
        <td class="hide-sm">${esc(t.items.map(i => i.qty + 'x ' + i.nama).join(', ')).slice(0, 80)}</td>
        <td><span class="badge ${t.metode === 'QRIS' ? 'qris' : 'tunai'}">${t.metode}</span></td><td class="r num"><span class="strike">${rp(t.total)}</span></td>
        <td><span class="badge ${t.status === 'Lunas' ? 'ok' : 'bad'}">${t.status}</span></td>
        <td class="actions"><button class="link" data-rc="${t.id}">Struk</button>${owner && t.status === 'Lunas' ? `<button class="link red" data-void="${t.id}">Batalkan</button>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="8" class="empty">Belum ada transaksi.</td></tr>'}
      </tbody></table></div>`;
  }
  function renderLaporan() { return isOwner() ? renderLaporanPemilik() : renderRiwayatKasir(); }

  // Kasir: hanya transaksi hari ini untuk cetak ulang struk. Omzet, laba, dan grafik khusus pemilik.
  function renderRiwayatKasir() {
    const R = periodRange();
    const list = db.trx.filter(t => t.waktu >= R.a && t.waktu < R.b);
    $('#topActions').innerHTML = '';
    $('#v-laporan').innerHTML = `
      <div class="notice info" style="margin-bottom:14px">${ic('alert')}<span>Riwayat transaksi hari ini untuk mengecek pesanan dan mencetak ulang struk. Rekap omzet dan laporan lengkap hanya bisa dilihat pemilik.</span></div>
      <div class="stats"><div class="stat"><small>Transaksi hari ini</small><b>${fmt(list.filter(t => t.status === 'Lunas').length)}</b><span class="foot">${esc(R.label)}</span></div>
        <div class="stat"><small>Pesanan dari WhatsApp</small><b>${fmt(list.filter(t => t.status === 'Lunas' && t.sumber === 'WhatsApp').length)}</b><span class="foot">dibaca dari chat</span></div></div>
      <div class="card" id="txCard"><div class="card-head"><h3>Transaksi hari ini</h3><span class="help">${list.length} transaksi</span></div>${txTable(list, 200, false)}</div>`;
  }

  function renderLaporanPemilik() {
    const R = periodRange();
    const inP = db.trx.filter(t => t.waktu >= R.a && t.waktu < R.b);
    const shown = inP.filter(lolosFilter);
    const ok = shown.filter(t => t.status === 'Lunas'), batal = shown.length - ok.length;
    const omzet = ok.reduce((a, t) => a + nilai(t), 0), tunai = ok.filter(t => t.metode === 'Tunai').reduce((a, t) => a + nilai(t), 0);
    const hpp = ok.reduce((a, t) => a + hppTrx(t), 0), laba = omzet - hpp;
    const porsi = ok.reduce((a, t) => a + itemsOf(t).reduce((x, i) => x + i.qty, 0), 0);
    const dur = ok.filter(t => t.durasi).map(t => t.durasi); const avgDur = dur.length ? dur.reduce((a, b) => a + b, 0) / dur.length : null;
    let buckets;
    if (R.unit === 'jam') buckets = Array.from({ length: 15 }, (_, i) => ({ l: pad(i + 7), f: t => Math.min(Math.max(new Date(t.waktu).getHours(), 7), 21) === i + 7 }));
    else if (R.unit === 'hari') { const n = new Date(R.y, R.m, 0).getDate(); buckets = Array.from({ length: n }, (_, i) => ({ l: String(i + 1), f: t => new Date(t.waktu).getDate() === i + 1 })); }
    else buckets = BULAN.map((b, i) => ({ l: b.slice(0, 3), f: t => new Date(t.waktu).getMonth() === i }));
    buckets.forEach(b => (b.v = ok.filter(b.f).reduce((a, t) => a + nilai(t), 0)));
    const max = Math.max(0, ...buckets.map(b => b.v)); const top = buckets.reduce((a, b) => (b.v > a.v ? b : a), { v: -1 });
    const agg = new Map(); ok.forEach(t => itemsOf(t).forEach(i => { const k = i.menuId; const a = agg.get(k) || { n: i.nama + (i.kategori === 'Porsi Ekonomis' ? ' (Eko)' : ''), q: 0, v: 0 }; a.q += i.qty; a.v += i.qty * i.harga; agg.set(k, a); }));
    const rank = [...agg.values()].sort((a, b) => b.q - a.q).slice(0, 8);
    const backupOld = db.trx.length && (!db.meta.lastBackup || Date.now() - db.meta.lastBackup > DAY);
    const namaMenu = [...new Set(KATEGORI.flatMap(k => db.menu.filter(m => m.kategori === k).map(m => m.nama)).concat(db.trx.flatMap(t => t.items.map(i => i.nama))))];
    const judul = fMenu ? `Penjualan ${fMenu}` : 'Total omzet';
    const filterLabel = [fMetode && `bayar ${fMetode}`, fMenu && `menu ${fMenu} (semua porsi)`].filter(Boolean).join(', ');

    $('#topActions').innerHTML = `<button class="btn" id="csvBtn">${ic('down')}Ekspor CSV</button><button class="btn" id="printBtn">${ic('print')}Cetak</button>`;
    $('#v-laporan').innerHTML = `
      ${backupOld ? `<div class="notice warn" style="margin-bottom:14px">${ic('alert')}<span>Data belum dicadangkan dalam 24 jam terakhir. <button class="link" id="goBackup">Cadangkan sekarang</button></span></div>` : ''}
      <div class="report-tools">
        <div class="seg" id="perSeg">${['harian', 'bulanan', 'tahunan'].map(p => `<button data-p="${p}" class="${p === period ? 'on' : ''}">${p[0].toUpperCase() + p.slice(1)}</button>`).join('')}</div>
        ${period === 'harian' ? `<input type="date" class="input" id="pDate" value="${pDate}">` : period === 'bulanan' ? `<input type="month" class="input" id="pMonth" value="${pMonth}">` : `<select class="select" id="pYear">${[0, 1, 2].map(k => new Date().getFullYear() - k).map(y => `<option ${y === pYear ? 'selected' : ''}>${y}</option>`).join('')}</select>`}
        <span class="muted">${esc(R.label)}</span>
      </div>
      <div class="report-tools filter-tools">
        <label class="sr-only" for="fMetode">Metode bayar</label>
        <select class="select" id="fMetode"><option value="">Semua metode bayar</option>${['Tunai', 'QRIS'].map(m => `<option ${m === fMetode ? 'selected' : ''}>${m}</option>`).join('')}</select>
        <label class="sr-only" for="fMenu">Menu</label>
        <select class="select" id="fMenu"><option value="">Semua menu</option>${namaMenu.map(n => `<option ${n === fMenu ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
        ${filterLabel ? `<span class="badge ai">Filter: ${esc(filterLabel)}</span><button class="link" id="fReset">Hapus filter</button>` : ''}
      </div>
      <div class="stats">
        <div class="stat hero"><small>${esc(judul)}</small><b class="money">${rp(omzet)}</b><span class="foot">${fMenu ? `${fmt(porsi)} porsi dari ${fmt(ok.length)} transaksi` : `${fmt(ok.length)} transaksi`}${batal ? `, ${batal} dibatalkan` : ''}</span></div>
        ${fMetode ? '' : `<div class="stat"><small>Tunai</small><b class="money">${rp(tunai)}</b><span class="foot">${omzet ? Math.round(tunai / omzet * 100) : 0}% dari ${fMenu ? 'penjualan menu ini' : 'omzet'}</span></div>
        <div class="stat"><small>QRIS</small><b class="money">${rp(omzet - tunai)}</b><span class="foot">${omzet ? Math.round((omzet - tunai) / omzet * 100) : 0}% dari ${fMenu ? 'penjualan menu ini' : 'omzet'}</span></div>`}
        ${fMenu ? '' : `<div class="stat"><small>Rata-rata waktu catat</small><b>${avgDur === null ? '–' : avgDur < 60 ? Math.round(avgDur) + ' detik' : (avgDur / 60).toFixed(1).replace('.', ',') + ' menit'}</b><span class="foot">target di bawah 1 menit per pesanan</span></div>`}
        <div class="stat"><small>Estimasi biaya bahan (HPP)</small><b class="money">${rp(hpp)}</b><span class="foot">dari takaran resep</span></div>
        <div class="stat"><small>Laba kotor</small><b class="money" style="color:${laba >= 0 ? 'var(--hijau)' : 'var(--cabai)'}">${rp(laba)}</b><span class="foot">margin ${omzet ? Math.round(laba / omzet * 100) : 0}%</span></div>
      </div>
      <div class="rep-grid">
        <div class="card chart"><div class="row" style="justify-content:space-between;margin-bottom:8px"><h3 style="font-size:1rem">${fMenu ? 'Penjualan menu' : 'Omzet'} per ${R.unit}</h3>${max ? `<span class="help">Tertinggi: ${R.unit} ${esc(top.l)}, ${rp(top.v)}</span>` : ''}</div>
          ${max ? `<div class="bars">${buckets.map(b => `<div class="b ${b === top ? 'hi' : ''}" title="${esc(b.l)}: ${rp(b.v)}"><i style="height:${(b.v / max * 100).toFixed(1)}%"></i></div>`).join('')}</div>
          <div class="bar-x">${buckets.map((b, i) => `<span>${buckets.length > 16 && i % 3 ? '' : esc(b.l)}</span>`).join('')}</div>` : '<div class="empty">Belum ada transaksi pada periode dan filter ini.</div>'}</div>
        <div class="card"><div class="card-head"><h3>${fMenu ? 'Rincian porsi' : 'Menu terlaris periode ini'}</h3></div>
          ${rank.length ? `<ol class="rank-list">${rank.map((r, i) => `<li><span class="n">${i + 1}</span><span>${esc(r.n)}</span><span class="q num">${fmt(r.q)} porsi</span></li>`).join('')}</ol>` : '<div class="empty">Belum ada data.</div>'}</div>
      </div>
      ${restockCard(restockPlan())}
      <div class="card" id="txCard"><div class="card-head"><h3>Riwayat transaksi</h3><span class="help">${shown.length > txLimit ? `Menampilkan ${txLimit} dari ${fmt(shown.length)} transaksi` : `${shown.length} transaksi`}${filterLabel ? ' sesuai filter' : ''}</span></div>
      ${txTable(shown, txLimit, true)}${shown.length > txLimit ? '<div class="card-pad" style="text-align:center;border-top:1px solid var(--line)"><button class="btn" id="moreTx">Tampilkan 50 transaksi lagi</button></div>' : ''}</div>`;
    $('#moreTx')?.addEventListener('click', () => { txLimit += 50; renderLaporan(); });
    $('#csvBtn').onclick = () => exportCsv(shown, R.label + (filterLabel ? ' ' + filterLabel : ''));
    $('#printBtn').onclick = () => { document.body.classList.add('print-report'); print(); setTimeout(() => document.body.classList.remove('print-report'), 400); };
    $('#goBackup')?.addEventListener('click', backup);
    $('#fReset')?.addEventListener('click', () => { fMetode = ''; fMenu = ''; txLimit = 50; renderLaporan(); });
  }
  $('#v-laporan').addEventListener('click', e => {
    const p = e.target.closest('[data-p]'), rc = e.target.closest('[data-rc]'), vd = e.target.closest('[data-void]');
    if (p) { period = p.dataset.p; txLimit = 50; renderLaporan(); }
    if (rc) receiptModal(db.trx.find(t => t.id === rc.dataset.rc));
    if (vd) voidForm(db.trx.find(t => t.id === vd.dataset.void));
  });
  $('#v-laporan').addEventListener('change', e => {
    if (e.target.id === 'pDate') pDate = e.target.value || pDate;
    if (e.target.id === 'pMonth') pMonth = e.target.value || pMonth;
    if (e.target.id === 'pYear') pYear = +e.target.value;
    if (e.target.id === 'fMetode') fMetode = e.target.value;
    if (e.target.id === 'fMenu') fMenu = e.target.value;
    if (['pDate', 'pMonth', 'pYear', 'fMetode', 'fMenu'].includes(e.target.id)) { txLimit = 50; renderLaporan(); }
  });
  function voidForm(t) {
    if (!isOwner()) return toast('Pembatalan hanya bisa dilakukan pemilik.');
    modal(`<div class="modal-head"><h3>Batalkan ${t.id}</h3><button class="icon-btn" data-close>${ic('x')}</button></div>
      <form class="modal-body" id="voidForm"><p class="help" style="margin-bottom:12px">Transaksi tetap tercatat dengan status Batal beserta alasannya.</p>
      <label class="field"><span>Alasan pembatalan</span><input class="input" id="vAlasan" required placeholder="Contoh: salah input menu, pelanggan batal"></label>
      <label class="row" style="margin-bottom:16px"><input type="checkbox" id="vRestock" checked> Kembalikan bahan ke stok (makanan belum dibuat)</label>
      <div class="row end"><button type="button" class="btn" data-close>Kembali</button><button class="btn primary">Batalkan transaksi</button></div></form>`);
    $('#voidForm').onsubmit = ev => {
      ev.preventDefault();
      t.status = 'Batal'; t.alasanBatal = $('#vAlasan').value.trim(); t.waktuBatal = Date.now();
      if ($('#vRestock').checked && !t.contoh) needFor(t.items).forEach((q, id) => { const b = bahanById(id); if (b) { b.stok += q; db.log.push({ waktu: Date.now(), bahanId: id, ubah: q, jenis: 'Batal', ref: t.id }); } });
      persist('trx', 'bahan', 'log'); closeModal(); renderLaporan(); toast('Transaksi dibatalkan dan tercatat.');
    };
  }
  function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
  function exportCsv(list, label) {
    const head = ['No Transaksi', 'Tanggal', 'Jam', 'Pemesan', 'Tipe', 'Sumber', 'Pesanan', 'Metode', 'Total', 'HPP', 'Laba Kotor', 'Status', 'Alasan Batal'];
    const rows = list.map(t => { const d = new Date(t.waktu); return [t.id, ymd(d), jam(d), t.nama || '', t.tipe, t.sumber, t.items.map(i => `${i.qty}x ${i.nama}${i.catatan ? ' (' + i.catatan + ')' : ''}`).join('; '), t.metode, t.total, isOwner() ? t.hpp : '', isOwner() ? t.total - t.hpp : '', t.status, t.alasanBatal || '']; });
    download(`Laporan NANDO Pintar ${label.replace(/[^\w\s-]/g, '')}.csv`, '﻿' + [head, ...rows].map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n'), 'text/csv');
  }

  // ---------- Tab 4: Kelola Menu & Resep ----------
  let kq = '';
  function renderKelola() {
    $('#topActions').innerHTML = `<button class="btn primary" id="addMenu">${ic('plus')}Tambah menu</button>`;
    $('#addMenu').onclick = () => menuForm(null);
    const list = db.menu.filter(m => !kq || (m.nama + ' ' + (m.alias || []).join(' ')).toLowerCase().includes(kq.toLowerCase()));
    $('#v-kelola').innerHTML = `
      <div class="notice info" style="margin-bottom:14px">${ic('spark')}<span>Bintang menandai menu unggulan yang selalu tampil di Menu Terlaris. Kamus singkatan dipakai AI dan parser lokal untuk mengenali chat seperti "map", "mie pangsit", atau "esteh".</span></div>
      <div class="row" style="margin-bottom:12px"><label class="search" style="max-width:320px"><svg class="i"><use href="#i-search"/></svg><input class="input" id="kq" type="search" placeholder="Cari menu atau singkatan…" value="${esc(kq)}"></label></div>
      <div class="card menu-admin"><div class="table-wrap"><table class="t"><thead><tr><th style="width:44px"><span class="sr-only">Unggulan</span></th><th>Menu</th><th class="hide-sm">Kategori</th><th class="r">Harga</th><th class="r hide-sm">HPP</th><th class="r hide-sm">Margin</th><th>Status</th><th></th></tr></thead><tbody>
      ${KATEGORI.flatMap(k => list.filter(m => m.kategori === k)).map(m => { const h = hppOf(m, 'Mie'); const mg = m.harga ? Math.round((m.harga - h) / m.harga * 100) : 0;
        return `<tr><td><button class="star ${m.unggulan ? 'on' : ''}" data-star="${m.id}" aria-label="Tandai unggulan">${ic('star')}</button></td>
          <td><b>${esc(m.nama)}</b>${m.kategori === 'Porsi Ekonomis' ? '' : `<div class="help">${(m.alias || []).length} singkatan, ${(m.resep || []).length} bahan</div>`}</td>
          <td class="hide-sm">${esc(m.kategori)}</td><td class="r num">${rp(m.harga)}</td><td class="r num hide-sm">${rp(h)}</td>
          <td class="r num hide-sm"><span class="badge ${mg >= 50 ? 'ok' : mg >= 30 ? 'warn' : 'bad'}">${mg}%</span></td>
          <td><button class="link" data-act="${m.id}">${m.aktif ? '<span class="badge ok">Dijual</span>' : '<span class="badge bad">Habis</span>'}</button></td>
          <td class="actions"><button class="link" data-edit="${m.id}">Ubah</button></td></tr>`; }).join('') || '<tr><td colspan="8" class="empty">Tidak ada menu yang cocok.</td></tr>'}
      </tbody></table></div></div>`;
    $('#kq').oninput = e => { kq = e.target.value; const pos = e.target.selectionStart; renderKelola(); const n = $('#kq'); n.focus(); n.setSelectionRange(pos, pos); };
  }
  $('#v-kelola').addEventListener('click', e => {
    const s = e.target.closest('[data-star]'), a = e.target.closest('[data-act]'), ed = e.target.closest('[data-edit]');
    if (s) { const m = menuById(s.dataset.star); m.unggulan = !m.unggulan; persist('menu'); renderKelola(); toast(m.unggulan ? 'Ditandai sebagai unggulan.' : 'Tanda unggulan dilepas.'); }
    if (a) { const m = menuById(a.dataset.act); m.aktif = !m.aktif; persist('menu'); renderKelola(); }
    if (ed) menuForm(menuById(ed.dataset.edit));
  });
  function menuForm(m) {
    const draft = m ? JSON.parse(JSON.stringify(m)) : { id: 'M' + Date.now(), nama: '', kategori: KATEGORI[0], harga: 0, aktif: true, unggulan: false, pakaiMie: true, alias: [], resep: [] };
    const bahanOpts = sel => db.bahan.map(b => `<option value="${b.id}" ${b.id === sel ? 'selected' : ''}>${esc(b.nama)}</option>`).join('');
    const draw = () => {
      const h = hppOf(draft, 'Mie');
      $('#modalBox').className = 'modal-box wide';
      $('#modalBox').innerHTML = `<div class="modal-head"><h3>${m ? 'Ubah menu' : 'Tambah menu'}</h3><button class="icon-btn" data-close>${ic('x')}</button></div>
        <div class="modal-body">
          <label class="field"><span>Nama menu</span><input class="input" id="fNama" value="${esc(draft.nama)}" required></label>
          <div class="grid-2"><label class="field"><span>Kategori</span><select class="select" id="fKat">${KATEGORI.map(k => `<option ${k === draft.kategori ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
          <label class="field"><span>Harga jual (Rp)</span><input class="input" id="fHarga" inputmode="numeric" value="${draft.harga || ''}"></label></div>
          <div class="row" style="margin-bottom:14px;gap:18px">
            <label class="row"><input type="checkbox" id="fAktif" ${draft.aktif ? 'checked' : ''}> Dijual</label>
            <label class="row"><input type="checkbox" id="fUng" ${draft.unggulan ? 'checked' : ''}> Menu unggulan</label>
            <label class="row"><input type="checkbox" id="fMie" ${draft.pakaiMie ? 'checked' : ''}> Bisa pilih jenis mie</label></div>
          <div class="field"><span>Kamus singkatan (alias) untuk AI</span>
            <div class="alias-box" id="aliasBox">${draft.alias.map((a, i) => `<span class="tag">${esc(a)}<button type="button" data-ra="${i}" aria-label="Hapus">×</button></span>`).join('')}<input id="aliasIn" placeholder="Ketik singkatan lalu Enter"></div>
            <small>Contoh: "map", "mie pangsit", "mie ayam pg". Untuk porsi ekonomis cukup isi di varian porsi penuh; kata "eko" atau "kecil" di chat otomatis memilih porsi ekonomis.</small></div>
          <div class="field"><span>Takaran bahan per porsi (resep)</span>
            ${draft.resep.map((r, i) => { const b = bahanById(r.bahanId); return `<div class="recipe-row"><select class="select" data-rb="${i}">${bahanOpts(r.bahanId)}</select><input class="input" data-rq="${i}" inputmode="decimal" value="${r.qty}"><span class="muted">${esc(b?.satuan || '')}</span><button type="button" class="icon-btn" data-rr="${i}" aria-label="Hapus bahan">${ic('x')}</button></div>`; }).join('') || '<p class="help">Belum ada bahan. Tanpa resep, stok tidak terpotong untuk menu ini.</p>'}
            <div class="row" style="justify-content:space-between"><button type="button" class="btn sm" id="addR">${ic('plus')}Tambah bahan</button>
            <span class="help">HPP per porsi <b class="money">${rp(h)}</b>, margin <b>${draft.harga ? Math.round((draft.harga - h) / draft.harga * 100) : 0}%</b></span></div></div>
        </div>
        <div class="modal-foot">${m ? '<button class="btn danger" id="delMenu" style="margin-right:auto">Hapus menu</button>' : ''}<button class="btn" data-close>Batal</button><button class="btn primary" id="saveMenu">Simpan menu</button></div>`;
    };
    const sync = () => { draft.nama = $('#fNama').value; draft.kategori = $('#fKat').value; draft.harga = parseInt($('#fHarga').value.replace(/\D/g, ''), 10) || 0; draft.aktif = $('#fAktif').checked; draft.unggulan = $('#fUng').checked; draft.pakaiMie = $('#fMie').checked; };
    modal(''); draw();
    const box = $('#modalBox');
    box.onclick = e => {
      if (e.target.closest('[data-ra]')) { sync(); draft.alias.splice(+e.target.closest('[data-ra]').dataset.ra, 1); draw(); }
      if (e.target.closest('[data-rr]')) { sync(); draft.resep.splice(+e.target.closest('[data-rr]').dataset.rr, 1); draw(); }
      if (e.target.closest('#addR')) { sync(); draft.resep.push({ bahanId: db.bahan[0].id, qty: 1 }); draw(); }
      if (e.target.closest('#delMenu') && confirm(`Hapus menu "${m.nama}"? Riwayat transaksi tetap tersimpan.`)) { db.menu = db.menu.filter(x => x.id !== m.id); persist('menu'); closeModal(); renderKelola(); }
      if (e.target.closest('#saveMenu')) {
        sync(); if (!draft.nama.trim() || !draft.harga) return toast('Isi nama dan harga menu.');
        draft.nama = draft.nama.trim();
        if (m) Object.assign(m, draft); else db.menu.push(draft);
        persist('menu'); closeModal(); renderKelola(); toast('Menu tersimpan.');
      }
    };
    box.onchange = e => {
      if (e.target.dataset.rb !== undefined) { sync(); draft.resep[+e.target.dataset.rb].bahanId = e.target.value; draw(); }
      if (e.target.dataset.rq !== undefined) { sync(); draft.resep[+e.target.dataset.rq].qty = parseFloat(e.target.value.replace(',', '.')) || 0; draw(); }
      if (e.target.id === 'fHarga') { sync(); draw(); }
    };
    box.onkeydown = e => {
      if (e.target.id === 'aliasIn' && (e.key === 'Enter' || e.key === ',')) {
        e.preventDefault(); const v = e.target.value.trim().toLowerCase();
        if (v && !draft.alias.includes(v)) { sync(); draft.alias.push(v); draw(); $('#aliasIn').focus(); }
      }
    };
  }

  // ---------- Pengaturan ----------
  function renderAtur() {
    const s = db.settings;
    $('#v-atur').innerHTML = `<div class="section-gap" style="max-width:760px">
      <form class="card card-pad" id="setForm"><h3 style="margin-bottom:14px">Toko dan akses</h3>
        <div class="grid-2"><label class="field"><span>Nama toko</span><input class="input" id="sNama" value="${esc(s.nama)}" required></label>
        <label class="field"><span>Alamat</span><input class="input" id="sAlamat" value="${esc(s.alamat)}"></label></div>
        <div class="grid-2"><label class="field"><span>PIN kasir</span><input class="input" id="sPinK" inputmode="numeric" maxlength="6" value="${esc(s.pinKasir)}" required></label>
        <label class="field"><span>PIN pemilik</span><input class="input" id="sPinP" inputmode="numeric" maxlength="6" value="${esc(s.pinPemilik)}" required></label></div>
        <label class="field"><span>Kode QRIS toko</span><textarea class="textarea" id="sQris" style="min-height:80px;font-family:ui-monospace,monospace;font-size:.82rem" spellcheck="false">${esc(s.qris)}</textarea>
        <small>Tempel teks hasil scan QRIS statis toko. Aplikasi menambahkan nominal ke QR setiap transaksi. Bawaan aplikasi adalah QRIS demo.</small></label>
        <div class="row end"><button class="btn primary">Simpan pengaturan</button></div></form>

      <div class="card card-pad"><h3 style="margin-bottom:6px">Asisten AI</h3>
        <p class="help" style="margin-bottom:12px">Chat pesanan dikirim ke Google Gemini hanya untuk dibaca, tanpa nomor telepon pelanggan. Jika AI tidak tersedia, aplikasi memakai parser lokal di perangkat.</p>
        <label class="row" style="margin-bottom:12px"><input type="checkbox" id="sAi" ${s.aiOnline ? 'checked' : ''}> Gunakan AI online untuk membaca chat WA</label>
        <div class="row"><button class="btn" id="aiTest">${ic('spark')}Cek koneksi AI</button><span class="help" id="aiTestOut"></span></div></div>

      <div class="card card-pad"><h3 style="margin-bottom:6px">Data dan cadangan</h3>
        <p class="help" style="margin-bottom:12px">Semua data tersimpan di perangkat ini. Cadangan terakhir: <b>${db.meta.lastBackup ? tgl(new Date(db.meta.lastBackup)) + ' ' + jam(new Date(db.meta.lastBackup)) : 'belum pernah'}</b>.</p>
        <div class="row"><button class="btn" id="bkBtn">${ic('down')}Cadangkan data (JSON)</button>
        <label class="btn">Pulihkan dari cadangan<input type="file" id="rsFile" accept="application/json" hidden></label>
        <button class="btn" id="demoBtn">Isi data contoh 30 hari</button>
        <button class="btn danger" id="resetBtn">Reset semua data</button></div></div></div>`;
    $('#setForm').onsubmit = e => {
      e.preventDefault();
      const q = $('#sQris').value.trim(), pk = $('#sPinK').value.trim(), pp = $('#sPinP').value.trim();
      if (q && !Qris.valid(q)) return toast('Kode QRIS tidak valid. Salin ulang teks QRIS secara utuh.');
      if (!/^\d{4,6}$/.test(pk) || !/^\d{4,6}$/.test(pp) || pk === pp) return toast('PIN harus 4–6 angka, dan PIN kasir berbeda dari PIN pemilik.');
      Object.assign(s, { nama: $('#sNama').value.trim(), alamat: $('#sAlamat').value.trim(), qris: q || Qris.demo(), pinKasir: pk, pinPemilik: pp });
      persist('settings'); toast('Pengaturan tersimpan.');
    };
    $('#sAi').onchange = e => { s.aiOnline = e.target.checked; persist('settings'); checkAi().then(updateAiStatus); };
    $('#aiTest').onclick = async () => {
      $('#aiTestOut').textContent = 'Memeriksa…';
      const out = $('#aiTestOut');
      if (!s.aiOnline) { out.textContent = 'AI online sedang dimatikan.'; return; }
      const r = await checkAi();
      if (!r) { out.textContent = 'Tidak bisa menghubungi /api/parse. Pastikan aplikasi dibuka dari alamat Vercel dan perangkat online.'; return; }
      if (!r.ai) { out.textContent = 'Server aktif, tetapi GEMINI_API_KEY belum dipasang di Vercel.'; aiAvailable = false; updateAiStatus(); return; }
      // Uji sungguhan: kirim satu contoh pesanan ke Gemini
      out.textContent = 'API key terpasang. Mencoba membaca contoh pesanan…';
      try {
        const menu = db.menu.filter(m => m.aktif).map(m => ({ id: m.id, nama: m.nama, kategori: m.kategori, alias: m.alias || [] }));
        const t = await fetch('/api/parse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'mie ayam pangsit 1, es teh 1', menu }) });
        const j = await t.json().catch(() => ({}));
        if (t.ok && j.ok) { aiAvailable = true; out.textContent = `Berhasil. Gemini membaca contoh pesanan (model ${j.model}).`; }
        else { aiAvailable = false; out.textContent = `Gagal: ${aiNote(j).replace(', dibaca di perangkat', '')}. Pesan Google: ${j.detail || j.error || 'HTTP ' + t.status}`; }
      } catch { aiAvailable = false; out.textContent = 'Gagal menghubungi /api/parse.'; }
      updateAiStatus();
    };
    $('#bkBtn').onclick = backup;
    $('#rsFile').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const d = JSON.parse(await f.text()); if (d.app !== 'nando-pintar') throw 0;
        if (!confirm(`Pulihkan cadangan ${d.dibuat ? 'tanggal ' + d.dibuat : ''}? Data di perangkat ini akan diganti.`)) return;
        ['menu', 'bahan', 'trx', 'log'].forEach(k => (db[k] = d[k] || db[k])); db.settings = Object.assign(defaultSettings(), d.settings);
        persist('menu', 'bahan', 'trx', 'log', 'settings'); toast('Cadangan berhasil dipulihkan.'); renderAtur();
      } catch { toast('File cadangan tidak dikenali.'); }
      e.target.value = '';
    };
    $('#demoBtn').onclick = () => { if (confirm('Tambahkan transaksi contoh 30 hari terakhir untuk demo laporan dan menu terlaris? Stok saat ini tidak berubah.')) demoData(); };
    $('#resetBtn').onclick = () => {
      if (!confirm('Reset SEMUA data (menu, stok, transaksi, pengaturan) ke kondisi awal? Cadangkan data dulu jika perlu.')) return;
      ['menu', 'bahan', 'trx', 'log', 'settings', 'meta'].forEach(k => localStorage.removeItem(KEY + k)); location.reload();
    };
  }
  function backup() {
    const now = new Date();
    download(`Cadangan NANDO Pintar ${ymd(now)}.json`, JSON.stringify({ app: 'nando-pintar', versi: 2, dibuat: tgl(now), menu: db.menu, bahan: db.bahan, trx: db.trx, log: db.log, settings: db.settings }), 'application/json');
    db.meta.lastBackup = Date.now(); persist('meta'); toast('Data dicadangkan.');
    if (view === 'laporan') renderLaporan();
  }
  function demoData() {
    let seed = 2026; const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const weighted = db.menu.filter(m => m.aktif && m.kategori !== 'Minuman').map(m => ({ m, w: ({ 'Mie Ayam Pangsit Goreng': 6, 'Mie Ayam Komplit 3 Macam': 5, 'Mie Ayam Pangsit Rebus': 4, 'Mie Ayam Bakso': 3, 'Mie Ayam Polos': 3 })[m.nama] * (m.kategori === 'Porsi Penuh' ? 1 : .5) || 1 }));
    const totalW = weighted.reduce((a, x) => a + x.w, 0);
    const pickMain = () => { let r = rnd() * totalW; for (const x of weighted) { r -= x.w; if (r <= 0) return x.m; } return weighted[0].m; };
    const drinks = db.menu.filter(m => m.aktif && m.kategori === 'Minuman');
    const today = new Date(); today.setHours(0, 0, 0, 0); const add = [];
    for (let back = 30; back >= 1; back--) {
      const day = new Date(today.getTime() - back * DAY); const wk = day.getDay() === 0 || day.getDay() === 6;
      const n = 45 + Math.floor(rnd() * 40) + (wk ? 25 : 0);
      const hours = Array.from({ length: n }, () => rnd() < .6 ? (rnd() < .5 ? 11 + rnd() * 2.5 : 17 + rnd() * 3) : 9 + rnd() * 12).sort((a, b) => a - b);
      hours.forEach((h, i) => {
        const w = new Date(day); w.setHours(Math.floor(h), Math.floor(h % 1 * 60), Math.floor(rnd() * 60));
        const items = []; const porsi = 1 + Math.floor(rnd() * rnd() * 4);
        for (let k = 0; k < porsi; k++) { const m = pickMain(); const mie = m.pakaiMie ? (rnd() < .82 ? 'Mie' : rnd() < .5 ? 'Bihun' : 'Mie Lebar') : ''; const ex = items.find(x => x.menuId === m.id && x.mie === mie); if (ex) ex.qty++; else items.push({ menuId: m.id, nama: m.nama, kategori: m.kategori, harga: m.harga, qty: 1, mie, catatan: rnd() < .15 ? 'pedas' : '', hpp: Math.round(hppOf(m, mie)) }); }
        if (rnd() < .75) { const d = drinks[rnd() < .65 ? drinks.length - 1 : 0]; items.push({ menuId: d.id, nama: d.nama, kategori: d.kategori, harga: d.harga, qty: porsi, mie: '', catatan: '', hpp: Math.round(hppOf(d, '')) }); }
        const total = items.reduce((a, x) => a + x.harga * x.qty, 0); const metode = rnd() < .5 ? 'QRIS' : 'Tunai';
        const bayar = metode === 'Tunai' ? Math.ceil(total / 10000) * 10000 + (rnd() < .25 ? 50000 : 0) : total;
        add.push({ id: `TRX-${ymd(w).replace(/-/g, '')}-${String(i + 1).padStart(4, '0')}`, waktu: w.getTime(), nama: '', tipe: rnd() < .35 ? 'Bungkus' : 'Makan di sini', sumber: rnd() < .2 ? 'WhatsApp' : 'Kasir', metode, total, bayar, kembali: metode === 'Tunai' ? bayar - total : 0, hpp: items.reduce((a, x) => a + x.hpp * x.qty, 0), items, status: rnd() < .01 ? 'Batal' : 'Lunas', alasanBatal: '', kasir: 'kasir', durasi: 20 + Math.floor(rnd() * 45), contoh: true });
      });
    }
    const ids = new Set(db.trx.map(t => t.id));
    db.trx = db.trx.concat(add.filter(t => !ids.has(t.id))).sort((a, b) => a.waktu - b.waktu);
    if (persist('trx')) toast(`${add.length} transaksi contoh ditambahkan.`);
  }

  // ---------- Modal ----------
  function modal(html) { $('#modalBox').className = 'modal-box'; $('#modalBox').innerHTML = html; $('#modal').hidden = false; $('#modalBox').onclick = null; $('#modalBox').onchange = null; $('#modalBox').onkeydown = null; }
  function closeModal() { $('#modal').hidden = true; $('#modalBox').innerHTML = ''; }
  $('#modal').addEventListener('click', e => { if (e.target.id === 'modal' || e.target.closest('[data-close]')) closeModal(); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });

  // ---------- Status jaringan & PWA ----------
  const net = () => { const on = navigator.onLine; ['#net', '#netM'].forEach(s => { const el = $(s); el.classList.toggle('off', !on); const l = el.querySelector('.net-label'); if (l) l.textContent = on ? 'Online' : 'Offline'; else el.textContent = on ? 'Online' : 'Offline'; }); };
  addEventListener('online', () => { net(); checkAi().then(updateAiStatus); }); addEventListener('offline', () => { net(); aiAvailable = false; updateAiStatus(); }); net();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  checkAi().then(updateAiStatus);

  window.__nando = { db, needFor, shortages, bestSellers, restockPlan, hppOf };
  if (role) enter();
})();
