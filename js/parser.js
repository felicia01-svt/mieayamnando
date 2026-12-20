/* Parser lokal pesanan chat WhatsApp → pesanan terstruktur.
   Dipakai sebagai cadangan saat AI (Gemini) tidak tersedia, dan untuk memvalidasi hasil AI. */
(function (root) {
  'use strict';

  const ANGKA = { satu: 1, se: 1, seporsi: 1, sebiji: 1, segelas: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, delapan: 8, sembilan: 9, sepuluh: 10 };
  const FILLER = new Set(('bang bg bng kak ka kk mas mbak mba om pak bu bos min halo hai hi permisi assalamualaikum selamat pagi siang sore malam ' +
    'pesan pesen order mau minta tolong ya yah yaa yaaa ok oke okay dong deh sih nya aja saja buat untuk sama dan juga lagi trus terus ' +
    'porsi pcs biji gelas mangkok mangkuk terima kasih makasih makasi tq thanks thx kirim antar ke di yang yg dgn dengan atas nama an ' +
    'x kali tambah plus nah oh iya ini itu kalo kalau').split(/\s+/));
  // singkatan umum → bentuk baku
  const SINGKATAN = [
    [/\bmi\b/g, 'mie'], [/\bmie2\b/g, 'mie'], [/\bmieayam\b/g, 'mie ayam'], [/\bmiayam\b/g, 'mie ayam'], [/\bma\b(?=\s+(pangsit|bakso|polos|komplit))/g, 'mie ayam'],
    [/\bpangs?(it)?\b/g, 'pangsit'], [/\bpgs\b/g, 'pangsit'], [/\bpgst\b/g, 'pangsit'],
    [/\bgrg\b/g, 'goreng'], [/\bgor\b/g, 'goreng'], [/\bgrng\b/g, 'goreng'], [/\brbs\b/g, 'rebus'], [/\brbus\b/g, 'rebus'],
    [/\bbkso\b/g, 'bakso'], [/\bbaso\b/g, 'bakso'], [/\bbks\b/g, 'bungkus'], [/\bbngks\b/g, 'bungkus'], [/\bbgks\b/g, 'bungkus'],
    [/\besteh\b/g, 'es teh'], [/\bes the\b/g, 'es teh'], [/\bteh\s?manis\b/g, 'teh manis'], [/\bjrk\b/g, 'jeruk'], [/\besjeruk\b/g, 'es jeruk'],
    [/\bkmplt\b/g, 'komplit'], [/\bkomplet\b/g, 'komplit'], [/\blengkap\b/g, 'komplit'],
    [/\bpdes\b/g, 'pedas'], [/\bpedes\b/g, 'pedas'], [/\bpds\b/g, 'pedas'], [/\bpedess+\b/g, 'pedas'],
    [/\b(gk|ga|gak|nggak|ngga|enggak|tdk|tak)\b/g, 'tidak'], [/\b(pake|pk|pakek)\b/g, 'pakai'], [/\b(sm|ama|sma)\b/g, 'sama'], [/\bsmbl\b/g, 'sambal'],
    [/\b(ekonomis|eko|ekon|kecil|hemat)\b/g, 'ekonomis'], [/\bbihun\s+ayam\b/g, 'mie ayam bihun'],
    [/\s*\+\s*/g, ' '], [/\brebus\s+(dan|&)\s+goreng\b/g, 'rebus goreng'], [/\bpangsit\s+(dan|&)\s+bakso\b/g, 'pangsit bakso']
  ];
  const CATATAN_KATA = /\b(pedas|tidak|tanpa|pakai|bungkus|sambal|kuah|pisah|extra|ekstra|banyak|sedikit|dikit|level|manis|dingin|hangat|panas|es|sendiri|makan|sini)\b/;

  function norm(s) { return String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, ''); }
  function normalize(text) {
    let t = norm(text)
      .replace(/[\u{1F000}-\u{1FAFF}☀-➿]/gu, ' ')
      .replace(/(\p{L})-(\p{L})/gu, '$1 $2')         // mie-ayam → mie ayam
      .replace(/(\d+)\s*(x|pcs|porsi|bks|bungkus|gls|gelas|mangkok|biji)\b/g, '$1 $2')
      .replace(/\bx\s*(\d+)/g, ' $1 ')                   // x2 → 2
      .replace(/(\p{L})(\d+)/gu, '$1 $2').replace(/(\d+)(\p{L})/gu, '$1 $2')
      .replace(/[*_~"'`]/g, ' ');
    SINGKATAN.forEach(([re, to]) => { t = t.replace(re, to); });
    return t.replace(/[ \t]+/g, ' ').trim();
  }

  function extractName(raw) {
    let nama = '';
    let text = raw;
    const wa = text.match(/^\s*\[[^\]]+\]\s*([^:\n]{1,30}):/m) || text.match(/^\s*\d{1,2}[/.]\d{1,2}[/.]\d{2,4},?\s+\d{1,2}[.:]\d{2}\s*-\s*([^:\n]{1,30}):/m);
    if (wa) { nama = wa[1].trim(); text = text.replace(/^\s*(\[[^\]]+\]|\d{1,2}[/.]\d{1,2}[/.]\d{2,4},?\s+\d{1,2}[.:]\d{2}\s*-)\s*[^:\n]{1,30}:/gm, ''); }
    const an = text.match(/\b(?:atas\s+nama|a\.?\s?n\.?|nama(?:nya)?)\s*[:\-]?\s*([A-Za-z][A-Za-z']*(?:\s+[A-Z][A-Za-z']*)?)/i);
    if (an) { nama = an[1].trim(); text = text.replace(an[0], ' '); }
    return { nama: nama.replace(/\b\w/g, c => c.toUpperCase()), text };
  }

  function buildIndex(menu) {
    const idx = [];
    menu.filter(m => m.aktif !== false && m.kategori !== 'Porsi Ekonomis').forEach(m => {
      const al = new Set([norm(m.nama).replace(/\(.*?\)/g, '').replace(/[+./]/g, ' ').replace(/\s+/g, ' ').trim()].concat((m.alias || []).map(a => normalize(a))));
      al.forEach(a => { if (a) idx.push({ tokens: a.split(' '), menu: m, alias: a }); });
    });
    // alias terpanjang diperiksa lebih dulu
    return idx.sort((a, b) => b.tokens.length - a.tokens.length || b.alias.length - a.alias.length);
  }
  const MODIF = new Set(['ekonomis', 'bihun', 'lebar']);
  const GENERIC = new Set(['mie ayam', 'teh', 'jeruk', 'bakso', 'komplit']);

  function toNumber(tok) {
    if (/^\d{1,3}$/.test(tok)) return parseInt(tok, 10);
    if (tok in ANGKA) return ANGKA[tok];
    return null;
  }

  // Jarak edit (Damerau-Levenshtein sederhana) untuk menebak salah ketik
  function dist(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i].concat(Array(b.length).fill(0)));
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[a.length][b.length];
  }
  function makeCorrector(index) {
    const vocab = [...new Set(index.flatMap(e => e.tokens))].filter(t => t.length >= 3 && !/^\d+$/.test(t));
    return tok => {
      if (tok.length < 3 || FILLER.has(tok) || toNumber(tok) !== null || CATATAN_KATA.test(tok) || vocab.includes(tok)) return tok;
      const max = tok.length <= 4 ? 1 : tok.length <= 7 ? 2 : 3;
      let best = null, bd = 99;
      vocab.forEach(v => {
        let dd = dist(tok, v);
        // kata panjang yang awalannya sama 4 huruf (mis. "bakskaoapa" → "bakso")
        if (dd > max && v.length >= 4 && tok.startsWith(v.slice(0, 4))) dd = max;
        if (dd <= max && (dd < bd || (dd === bd && v.length > (best || '').length))) { best = v; bd = dd; }
      });
      return best || tok;
    };
  }

  function parse(text, menu) {
    const { nama, text: rest } = extractName(text);
    const index = buildIndex(menu);
    const correct = makeCorrector(index);
    const ekoOf = id => { const m = menu.find(x => x.id === id); return menu.find(x => x.kategori === 'Porsi Ekonomis' && x.nama === m.nama && x.aktif !== false); };
    const items = [], tidakDikenali = [];
    const segments = normalize(rest).split(/\n|,|;|\.(?!\d)|\s\/\s|\s&\s|\bdan\b|\bsama\b|\bterus\b/).map(s => s.trim()).filter(Boolean);

    const matchToks = toks => {
      const matches = [];
      for (let i = 0; i < toks.length;) {
        const hit = index.find(e => e.tokens.every((t, k) => toks[i + k] === t));
        if (hit) { matches.push({ s: i, e: i + hit.tokens.length, hit }); i += hit.tokens.length; } else i++;
      }
      return matches;
    };
    segments.forEach(seg => {
      let toks = seg.split(' ').filter(Boolean);
      let matches = matchToks(toks), tebakan = false;
      const fixed = toks.map(correct);
      if (fixed.join(' ') !== toks.join(' ')) {
        const cover = ms => ms.reduce((a, m) => a + m.e - m.s, 0);
        const m2 = matchToks(fixed);
        if (cover(m2) > cover(matches)) { toks = fixed; matches = m2; tebakan = true; }
      }
      if (!matches.length) {
        const sisa = toks.filter(t => !FILLER.has(t) && toNumber(t) === null);
        if (sisa.length && !(sisa.every(t => CATATAN_KATA.test(t)) && items.length)) tidakDikenali.push(seg);
        else if (sisa.length && items.length) { const last = items[items.length - 1]; last.catatan = [last.catatan, sisa.join(' ')].filter(Boolean).join(', '); }
        return;
      }
      const used = new Set();
      matches.forEach((m, mi) => {
        const nextS = mi + 1 < matches.length ? matches[mi + 1].s : toks.length;
        const prevE = mi > 0 ? matches[mi - 1].e : 0;
        let qty = null, alasan = [];
        // jumlah: angka tepat setelah nama menu, atau tepat sebelumnya
        for (let k = m.e; k < nextS; k++) { const n = toNumber(toks[k]); if (n !== null && !used.has(k)) { qty = n; used.add(k); break; } if (!FILLER.has(toks[k]) && !CATATAN_KATA.test(toks[k]) && !MODIF.has(toks[k])) break; }
        if (qty === null) for (let k = m.s - 1; k >= prevE; k--) { const n = toNumber(toks[k]); if (n !== null && !used.has(k)) { qty = n; used.add(k); break; } if (!FILLER.has(toks[k]) && !MODIF.has(toks[k])) break; }
        if (qty === null) qty = 1;
        const window = toks.slice(m.e, nextS).filter((t, k) => !used.has(m.e + k));
        const before = mi === 0 ? toks.slice(0, m.s).filter((t, k) => !used.has(k)) : [];
        const ctx = before.concat(window);
        let menuItem = m.hit.menu;
        const eko = ctx.includes('ekonomis');
        if (eko && menuItem.pakaiMie) { const e = ekoOf(menuItem.id); if (e) menuItem = e; }
        let mie = menuItem.pakaiMie ? 'Mie' : '';
        if (menuItem.pakaiMie && ctx.includes('bihun')) mie = 'Bihun';
        if (menuItem.pakaiMie && ctx.includes('lebar')) mie = 'Mie Lebar';
        const catatan = window.filter(t => !FILLER.has(t) && toNumber(t) === null && !['ekonomis', 'bihun', 'lebar'].includes(t)).join(' ')
          .replace(/\bmie\b(?=\s|$)/, '').trim();
        if (tebakan) alasan.push(`Salah ketik, ditebak dari "${seg}"`);
        if (GENERIC.has(m.hit.alias)) alasan.push(m.hit.alias === 'mie ayam' ? 'Jenis mie ayam tidak disebut, dianggap Polos' : `"${m.hit.alias}" kurang spesifik`);
        if (qty > 20) alasan.push('Jumlah tidak wajar');
        const angkaLain = window.filter((t, k) => toNumber(t) !== null && !used.has(m.e + k)).length;
        if (angkaLain) alasan.push('Ada angka lain di kalimat, cek jumlah');
        items.push({ menuId: menuItem.id, nama: menuItem.nama, kategori: menuItem.kategori, qty, mie, catatan, perluCek: alasan.length > 0, alasan: alasan.join('; '), teks: seg });
      });
    });
    return { nama, items, tidakDikenali, sumber: 'lokal' };
  }

  // Validasi & lengkapi hasil AI agar hanya berisi menu yang ada
  function sanitizeAI(data, menu) {
    const out = { nama: String(data?.nama_pemesan || '').slice(0, 40), items: [], tidakDikenali: (data?.tidak_dikenali || []).map(String).slice(0, 20), sumber: 'ai' };
    (data?.items || []).forEach(it => {
      const m = menu.find(x => x.id === it.menu_id && x.aktif !== false);
      if (!m) { out.tidakDikenali.push(String(it.teks_asli || it.menu_id || 'item tidak dikenal')); return; }
      let qty = parseInt(it.jumlah, 10); const alasan = [];
      if (!(qty >= 1)) { qty = 1; alasan.push('Jumlah tidak terbaca'); }
      if (qty > 20) alasan.push('Jumlah tidak wajar');
      if (it.perlu_dicek) alasan.push(it.alasan || 'Ditandai AI untuk dicek');
      const mie = m.pakaiMie ? (['Mie', 'Bihun', 'Mie Lebar'].includes(it.jenis_mie) ? it.jenis_mie : 'Mie') : '';
      out.items.push({ menuId: m.id, nama: m.nama, kategori: m.kategori, qty, mie, catatan: String(it.catatan || '').slice(0, 80), perluCek: alasan.length > 0, alasan: alasan.join('; '), teks: String(it.teks_asli || '') });
    });
    return out;
  }

  const api = { parse, normalize, sanitizeAI };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NandoParser = api;
})(typeof self !== 'undefined' ? self : this);
