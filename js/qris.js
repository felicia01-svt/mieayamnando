/* QRIS bernominal: menambahkan nominal (tag 54) ke payload QRIS statis toko sesuai standar EMVCo + CRC16-CCITT */
(function (root) {
  'use strict';
  const pad2 = n => String(n).padStart(2, '0');
  function crc16(str) {
    let crc = 0xFFFF;
    for (let i = 0; i < str.length; i++) {
      crc ^= str.charCodeAt(i) << 8;
      for (let j = 0; j < 8; j++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF;
    }
    return crc.toString(16).toUpperCase().padStart(4, '0');
  }
  const tlv = (tag, val) => tag + pad2(val.length) + val;
  function parseTLV(s) {
    const out = []; let i = 0;
    while (i + 4 <= s.length) {
      const tag = s.slice(i, i + 2), len = parseInt(s.slice(i + 2, i + 4), 10);
      if (isNaN(len)) throw new Error('format');
      out.push([tag, s.slice(i + 4, i + 4 + len)]); i += 4 + len;
    }
    if (i !== s.length) throw new Error('format');
    return out;
  }
  function valid(p) {
    p = (p || '').trim();
    if (p.length < 30 || !p.startsWith('000201')) return false;
    const body = p.slice(0, -4);
    if (!body.endsWith('6304')) return false;
    try { parseTLV(p); } catch { return false; }
    return crc16(body) === p.slice(-4).toUpperCase();
  }
  function withAmount(payload, amount) {
    const tags = parseTLV(payload.trim()).filter(([t]) => t !== '63' && t !== '54');
    const i01 = tags.findIndex(([t]) => t === '01');
    if (i01 >= 0) tags[i01][1] = '12';
    const pos = tags.findIndex(([t]) => parseInt(t, 10) > 54);
    tags.splice(pos < 0 ? tags.length : pos, 0, ['54', String(Math.round(amount))]);
    const body = tags.map(([t, v]) => tlv(t, v)).join('') + '6304';
    return body + crc16(body);
  }
  function demo() {
    const body = tlv('00', '01') + tlv('01', '11') +
      tlv('51', tlv('00', 'ID.CO.QRIS.WWW') + tlv('02', 'ID2026DEMO00001') + tlv('03', 'UMI')) +
      tlv('52', '5812') + tlv('53', '360') + tlv('58', 'ID') + tlv('59', 'MIE AYAM NANDO DEMO') +
      tlv('60', 'PALEMBANG') + tlv('61', '30111') + '6304';
    return body + crc16(body);
  }
  const api = { crc16, valid, withAmount, demo };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NandoQris = api;
})(typeof self !== 'undefined' ? self : this);
