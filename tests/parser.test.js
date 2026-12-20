// Uji parser lokal: node tests/parser.test.js
const { defaultMenu } = require('../js/data.js');
const { parse } = require('../js/parser.js');
const menu = defaultMenu();
const cases = [
  ['bang mie ayam pangsit 2 pedes, es teh 2', [['Mie Ayam Pangsit Rebus', 2, 'Porsi Penuh'], ['Es Teh Manis / Teh Manis Hangat', 2]]],
  ['[16/12 11:05] Budi: Kak pesan mie-ayam pangsit-goreng x2 sm esteh 3 ya, bks', [['Mie Ayam Pangsit Goreng', 2], ['Es Teh Manis / Teh Manis Hangat', 3]]],
  ['mie ayam komplit 1 tdk pake sawi\nmi ayam bakso eko 2\njeruk panas 1', [['Mie Ayam Komplit 3 Macam', 1], ['Mie Ayam Bakso', 2, 'Porsi Ekonomis'], ['Es Jeruk / Jeruk Panas', 1]]],
  ['2 mie ayam bihun, 1 pangsit goreng porsi, atas nama Rina', [['Mie Ayam Polos', 2], ['Pangsit Goreng (10 biji)', 1]]],
  ['mau mie ayam pangsit + bakso dua sama es jeruk', [['Mie Ayam Pangsit Rebus + Bakso', 2], ['Es Jeruk / Jeruk Panas', 1]]],
  ['mie ayam pangsit rebus dan goreng 1, kerupuk 2', [['Mie Ayam Pangsit Rebus + P. Goreng', 1]]],
];
let pass = 0;
cases.forEach(([txt, exp], i) => {
  const r = parse(txt, menu);
  const got = r.items.map(it => [it.nama, it.qty, it.kategori]);
  const ok = exp.length === got.length && exp.every((e, k) => got[k][0] === e[0] && got[k][1] === e[1] && (!e[2] || got[k][2] === e[2]));
  if (ok) pass++;
  console.log(`${ok ? 'LULUS' : 'GAGAL'} #${i + 1}: ${JSON.stringify(txt)}`);
  r.items.forEach(it => console.log(`   - ${it.qty}x ${it.nama} [${it.kategori}]${it.mie && it.mie !== 'Mie' ? ' ' + it.mie : ''}${it.catatan ? ' | catatan: ' + it.catatan : ''}${it.perluCek ? ' | PERLU DICEK: ' + it.alasan : ''}`));
  if (r.nama) console.log('   nama:', r.nama);
  if (r.tidakDikenali.length) console.log('   tidak dikenali:', r.tidakDikenali);
});
console.log(`\n${pass}/${cases.length} skenario lulus`);
process.exitCode = pass === cases.length ? 0 : 1;
