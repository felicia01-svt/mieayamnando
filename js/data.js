/* Data awal NANDO Pintar: menu, kamus singkatan (alias), bahan baku, dan takaran resep.
   Takaran dan harga bahan adalah ESTIMASI awal — sesuaikan dengan takaran asli di menu Kelola Menu & Resep. */
(function (root) {
  'use strict';

  const KATEGORI = ['Porsi Penuh', 'Porsi Ekonomis', 'Pangsit & Bakso', 'Minuman'];
  const JENIS_MIE = ['Mie', 'Bihun', 'Mie Lebar'];

  // Bahan baku: stok awal, batas minimum, dan harga per satuan (untuk HPP)
  const BAHAN = [
    { id: 'mie', nama: 'Mie basah', satuan: 'gram', stok: 15000, min: 3000, harga: 15 },
    { id: 'bihun', nama: 'Bihun', satuan: 'gram', stok: 3000, min: 800, harga: 20 },
    { id: 'mielebar', nama: 'Mie lebar', satuan: 'gram', stok: 3000, min: 800, harga: 15 },
    { id: 'ayam', nama: 'Ayam kecap', satuan: 'gram', stok: 5000, min: 1000, harga: 70 },
    { id: 'sawi', nama: 'Sawi', satuan: 'gram', stok: 2500, min: 500, harga: 12 },
    { id: 'pangsit', nama: 'Kulit pangsit', satuan: 'lembar', stok: 400, min: 80, harga: 250 },
    { id: 'bakso', nama: 'Bakso', satuan: 'butir', stok: 300, min: 60, harga: 1000 },
    { id: 'teh', nama: 'Es teh', satuan: 'gelas', stok: 120, min: 25, harga: 1500 },
    { id: 'jeruk', nama: 'Jeruk peras', satuan: 'buah', stok: 80, min: 20, harga: 1500 }
  ];

  // Takaran dasar mie ayam per porsi
  const BASE_PENUH = [['mie', 150], ['ayam', 50], ['sawi', 20]];
  const BASE_EKO = [['mie', 100], ['ayam', 35], ['sawi', 15]];
  const r = (base, extra) => base.concat(extra).map(([bahanId, qty]) => ({ bahanId, qty }));

  const VARIAN = [
    // nama, harga penuh, topping penuh, topping ekonomis, alias
    ['Mie Ayam Polos', 17000, [], [], ['mie ayam polos', 'mie ayam biasa', 'mie ayam original', 'mie ayam']],
    ['Mie Ayam Pangsit Rebus', 22000, [['pangsit', 3]], [['pangsit', 2]], ['mie ayam pangsit rebus', 'mie ayam pangsit', 'mie pangsit rebus', 'mie pangsit', 'map']],
    ['Mie Ayam Pangsit Goreng', 22000, [['pangsit', 3]], [['pangsit', 2]], ['mie ayam pangsit goreng', 'mie pangsit goreng', 'mie ayam goreng', 'mapg']],
    ['Mie Ayam Bakso', 22000, [['bakso', 3]], [['bakso', 2]], ['mie ayam bakso', 'mie bakso', 'mab']],
    ['Mie Ayam Pangsit Rebus + P. Goreng', 27000, [['pangsit', 4]], [['pangsit', 3]], ['mie ayam pangsit rebus goreng', 'mie ayam pangsit campur', 'mie ayam rebus goreng', 'mie pangsit campur']],
    ['Mie Ayam Pangsit Rebus + Bakso', 27000, [['pangsit', 2], ['bakso', 2]], [['pangsit', 2], ['bakso', 1]], ['mie ayam pangsit rebus bakso', 'mie ayam pangsit bakso', 'mie pangsit bakso', 'mie ayam rebus bakso']],
    ['Mie Ayam Pangsit Goreng + Bakso', 27000, [['pangsit', 2], ['bakso', 2]], [['pangsit', 2], ['bakso', 1]], ['mie ayam pangsit goreng bakso', 'mie pangsit goreng bakso', 'mie ayam goreng bakso']],
    ['Mie Ayam Komplit 3 Macam', 32000, [['pangsit', 4], ['bakso', 2]], [['pangsit', 3], ['bakso', 2]], ['mie ayam komplit 3 macam', 'mie ayam komplit', 'mie ayam 3 macam', 'mie komplit', 'komplit']]
  ];

  function defaultMenu() {
    const m = []; let n = 1;
    VARIAN.forEach(([nama, harga, top]) => m.push({ id: 'M' + n++, nama, kategori: 'Porsi Penuh', harga, aktif: true, unggulan: nama === 'Mie Ayam Komplit 3 Macam' || nama === 'Mie Ayam Pangsit Goreng', pakaiMie: true, alias: [], resep: r(BASE_PENUH, top) }));
    VARIAN.forEach(([nama, harga, , top]) => m.push({ id: 'M' + n++, nama, kategori: 'Porsi Ekonomis', harga: harga - 5000, aktif: true, unggulan: false, pakaiMie: true, alias: [], resep: r(BASE_EKO, top) }));
    // alias disimpan di varian porsi penuh; kata "eko/ekonomis/kecil" memilih porsi ekonomis
    VARIAN.forEach(([, , , , alias], i) => { m[i].alias = alias.slice(); });
    m.push({ id: 'M' + n++, nama: 'Pangsit Kuah (10 biji)', kategori: 'Pangsit & Bakso', harga: 22000, aktif: true, unggulan: false, pakaiMie: false, alias: ['pangsit kuah', 'pangsit rebus porsi', 'pangsit rebus saja'], resep: r([], [['pangsit', 10], ['sawi', 10]]) });
    m.push({ id: 'M' + n++, nama: 'Bakso Kuah (10 biji)', kategori: 'Pangsit & Bakso', harga: 22000, aktif: true, unggulan: false, pakaiMie: false, alias: ['bakso kuah', 'bakso porsi', 'bakso'], resep: r([], [['bakso', 10], ['sawi', 10]]) });
    m.push({ id: 'M' + n++, nama: 'Pangsit Goreng (10 biji)', kategori: 'Pangsit & Bakso', harga: 22000, aktif: true, unggulan: false, pakaiMie: false, alias: ['pangsit goreng porsi', 'pangsit goreng'], resep: r([], [['pangsit', 10]]) });
    m.push({ id: 'M' + n++, nama: 'Es Jeruk / Jeruk Panas', kategori: 'Minuman', harga: 8000, aktif: true, unggulan: false, pakaiMie: false, alias: ['es jeruk', 'jeruk panas', 'jeruk hangat', 'jeruk'], resep: r([], [['jeruk', 2]]) });
    m.push({ id: 'M' + n++, nama: 'Es Teh Manis / Teh Manis Hangat', kategori: 'Minuman', harga: 5000, aktif: true, unggulan: false, pakaiMie: false, alias: ['es teh manis', 'teh manis hangat', 'teh manis', 'teh hangat', 'es teh', 'teh'], resep: r([], [['teh', 1]]) });
    return m;
  }

  const api = { KATEGORI, JENIS_MIE, defaultMenu, defaultBahan: () => BAHAN.map(b => ({ ...b })) };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NandoData = api;
})(typeof self !== 'undefined' ? self : this);
