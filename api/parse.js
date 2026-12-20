// Vercel Serverless Function: membaca chat pesanan WhatsApp dengan Generative AI (Google Gemini)
// dan mengembalikan pesanan terstruktur (JSON). API key disimpan di Environment Variable Vercel:
//   GEMINI_API_KEY  (wajib)   — buat gratis di https://aistudio.google.com/apikey
//   GEMINI_MODEL    (opsional) — bawaan: gemini-3.5-flash-lite (jika tidak tersedia, otomatis mencoba gemini-flash-latest)

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    nama_pemesan: { type: 'STRING', description: 'Nama pemesan jika disebut, kosongkan jika tidak ada' },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          menu_id: { type: 'STRING', description: 'ID menu dari daftar menu' },
          jumlah: { type: 'INTEGER' },
          jenis_mie: { type: 'STRING', description: 'Isi Mie, Bihun, atau Mie Lebar. Kosongkan untuk menu selain mie ayam' },
          catatan: { type: 'STRING', description: 'Catatan khusus item, misal pedas, tanpa sawi, bungkus' },
          perlu_dicek: { type: 'BOOLEAN' },
          alasan: { type: 'STRING', description: 'Alasan perlu dicek, kosongkan jika yakin' },
          teks_asli: { type: 'STRING' }
        },
        required: ['menu_id', 'jumlah', 'perlu_dicek']
      }
    },
    tidak_dikenali: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Potongan teks pesanan yang tidak cocok dengan menu mana pun' }
  },
  required: ['items', 'tidak_dikenali']
};

const ATURAN = `Kamu adalah asisten kasir warung Mie Ayam Pangsit Bangka "NANDO" di Palembang.
Tugasmu mengubah chat pesanan pelanggan (bahasa sehari-hari, singkatan, salah ketik) menjadi daftar pesanan terstruktur.
Aturan:
- Hanya gunakan menu_id dari DAFTAR MENU. Jangan mengarang menu atau harga.
- "mie ayam pangsit" tanpa keterangan berarti Pangsit Rebus. "mie ayam" saja berarti Polos dan tandai perlu_dicek.
- Kata "eko", "ekonomis", "kecil", "hemat" berarti Porsi Ekonomis dari menu yang sama.
- "bihun" atau "mie lebar" mengisi jenis_mie; selain itu jenis_mie "Mie" untuk menu mie ayam dan kosong untuk menu lain.
- Jumlah bisa ditulis angka atau kata (dua, tiga). Jika tidak disebut, jumlah 1.
- Catatan seperti pedas, tidak pakai sawi, kuah pisah, bungkus dimasukkan ke catatan item terkait.
- Jika ragu atau ada yang ambigu, isi perlu_dicek true dan jelaskan singkat di alasan (bahasa Indonesia).
- Item yang tidak ada di menu (misal kerupuk) masukkan ke tidak_dikenali, jangan dipaksakan.
- Jangan menyimpan atau mengulang data pribadi selain nama pemesan.`;

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET') return res.status(200).json({ ai: Boolean(process.env.GEMINI_API_KEY), model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite' });
  if (req.method !== 'POST') return res.status(405).json({ error: 'Gunakan metode POST' });

  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(501).json({ error: 'AI_NOT_CONFIGURED' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const text = String(body?.text || '').slice(0, 2000);
  const menu = Array.isArray(body?.menu) ? body.menu.slice(0, 80) : [];
  if (!text.trim() || !menu.length) return res.status(400).json({ error: 'Teks chat dan daftar menu wajib diisi' });

  const daftar = menu.map(m => `${m.id} | ${m.nama} | ${m.kategori} | singkatan: ${(m.alias || []).join(', ')}`).join('\n');
  const models = [...new Set([process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-latest'].filter(Boolean))];
  const payload = {
    systemInstruction: { parts: [{ text: ATURAN + '\nBalas hanya JSON: {"nama_pemesan": "", "items": [{"menu_id", "jumlah", "jenis_mie", "catatan", "perlu_dicek", "alasan", "teks_asli"}], "tidak_dikenali": []}' }] },
    contents: [{ role: 'user', parts: [{ text: `DAFTAR MENU (id | nama | kategori | singkatan):\n${daftar}\n\nCHAT PESANAN:\n${text}` }] }]
  };
  const ask = (model, pakaiSkema) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const generationConfig = pakaiSkema ? { responseMimeType: 'application/json', responseSchema: SCHEMA } : { responseMimeType: 'application/json' };
    const body = JSON.stringify({ ...payload, generationConfig });
    return fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, signal: controller.signal, body
    }).then(async r => ({ status: r.status, ok: r.ok, data: await r.json().catch(() => ({})) }))
      .finally(() => clearTimeout(timer));
  };
  const bacaJSON = data => {
    const out = (data?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
    const bersih = out.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    const hasil = JSON.parse(bersih || '{}');
    if (!Array.isArray(hasil.items)) hasil.items = [];
    if (!Array.isArray(hasil.tidak_dikenali)) hasil.tidak_dikenali = [];
    return hasil;
  };
  const kunciSalah = (status, msg) => status === 401 || status === 403 || /api key|API_KEY/i.test(msg);

  let last = { status: 0, detail: 'AI tidak merespons' };
  for (const model of models) {
    for (const pakaiSkema of [true, false]) {
      try {
        const r = await ask(model, pakaiSkema);
        const msg = r.data?.error?.message || '';
        if (r.ok) return res.status(200).json({ ok: true, model, data: bacaJSON(r.data) });
        last = { status: r.status, detail: msg || `HTTP ${r.status}`, model };
        if (kunciSalah(r.status, msg)) return res.status(502).json({ error: 'AI_KEY_INVALID', ...last });
        if (r.status === 400 && pakaiSkema) continue;   // skema ditolak: ulangi tanpa skema
        break;                                           // 404/429/5xx: coba model berikutnya
      } catch (e) {
        last = { status: 0, detail: e.name === 'AbortError' ? 'Waktu habis (15 detik)' : String(e.message || e), model };
        break;
      }
    }
  }
  return res.status(502).json({ error: last.status === 429 ? 'AI_QUOTA' : 'AI_ERROR', ...last });
};
