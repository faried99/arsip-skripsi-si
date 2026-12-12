// Dibuat otomatis dari Pemeriksa.gs. Jangan diedit langsung.
function teksDariByte_(b) {
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i] & 255);
  return s;
}

function cekMagic_(ekst, awal, akhir) {
  const a = teksDariByte_(awal.slice(0, 600));
  const z = teksDariByte_(akhir);
  const mulai = s => a.indexOf(s) === 0;
  const zip = mulai('PK\x03\x04');
  switch (ekst) {
    case 'pdf':
      if (!mulai('%PDF')) return 'bukan berkas PDF';
      return z.indexOf('%%EOF') >= 0 ? '' : 'PDF terpotong atau rusak';
    case 'png': return mulai('\x89PNG') ? '' : 'bukan gambar PNG';
    case 'jpg': case 'jpeg': return mulai('\xFF\xD8\xFF') ? '' : 'bukan gambar JPG';
    case 'docx': return zip && z.indexOf('word/') >= 0 ? '' : 'bukan dokumen Word (.docx) yang valid';
    case 'xlsx': return zip && z.indexOf('xl/') >= 0 ? '' : 'bukan berkas Excel (.xlsx) yang valid';
    case 'doc': case 'xls': return mulai('\xD0\xCF\x11\xE0') ? '' : 'bukan berkas Office lama yang valid';
    case 'zip': return zip ? '' : (mulai('PK\x05\x06') ? 'arsip ZIP kosong' : 'bukan arsip ZIP');
    case 'rar': return mulai('Rar!') ? '' : 'bukan arsip RAR';
    case '7z': return mulai('7z\xBC\xAF\x27\x1C') ? '' : 'bukan arsip 7z';
    case 'gz': return mulai('\x1F\x8B') ? '' : 'bukan arsip gzip';
    case 'tar': return a.substr(257, 5) === 'ustar' ? '' : 'bukan arsip tar';
    case 'parquet': return mulai('PAR1') && z.slice(-4) === 'PAR1' ? '' : 'bukan berkas Parquet yang valid';
    case 'sav': return mulai('$FL2') || mulai('$FL3') ? '' : 'bukan berkas SPSS (.sav)';
    default:
      if (/^(\xFF\xFE|\xFE\xFF)/.test(a)) return '';
      return a.indexOf('\x00') >= 0 ? 'berisi data biner, bukan teks' : '';
  }
}

function jenisTeks_(kategori, ekst) {
  if (ekst === 'ipynb') return 'notebook';
  if (ekst === 'py') return 'python';
  if (kategori === 'dataset' && (ekst === 'csv' || ekst === 'tsv')) return 'tabel';
  if (ekst === 'json') return 'json';
  return '';
}

function bacaTeksBatas_(jenis, ukuran) {
  if (!jenis) return 0;
  if (jenis === 'notebook' || jenis === 'json') return ukuran <= 20971520 ? ukuran : 0;
  return Math.min(ukuran, 1048576);
}

function sumberSel_(c) {
  return Array.isArray(c.source) ? c.source.join('') : String(c.source || '');
}

function cekNotebook_(teks) {
  const g = [], p = [];
  let nb;
  try { nb = JSON.parse(teks); } catch (e) { return { g: ['bukan notebook Jupyter yang valid (JSON rusak)'], p: p }; }
  if (!nb || !Array.isArray(nb.cells)) return { g: ['struktur notebook tidak dikenali (tidak ada daftar sel)'], p: p };
  if ((nb.nbformat || 0) < 4) p.push('format notebook lama (nbformat ' + nb.nbformat + ')');
  const kode = nb.cells.filter(c => c.cell_type === 'code' && sumberSel_(c).trim());
  if (!kode.length) return { g: ['notebook tidak berisi sel kode'], p: p };
  // Notebook kosong atau contoh bawaan: kode sangat sedikit, atau notebook sambutan Colab.
  const isiKode = kode.map(c => sumberSel_(c).split('\n').filter(b => b.trim() && !/^\s*#/.test(b)).join('\n')).join('\n');
  if (isiKode.replace(/\s/g, '').length < 200) return { g: ['isi kode terlalu sedikit (' + isiKode.replace(/\s/g, '').length + ' karakter); kemungkinan notebook kosong atau contoh'], p: p };
  const semua = nb.cells.map(sumberSel_).join('\n');
  if (/Welcome to Colab|Selamat datang di Colab|What is Colab\?|Apa itu Colab\?/i.test(semua)) return { g: ['ini notebook contoh bawaan Colab, bukan kode skripsi'], p: p };
  const jalan = kode.filter(c => c.execution_count != null || (c.outputs && c.outputs.length));
  if (!jalan.length) p.push('notebook belum dijalankan (tidak ada output); jalankan semua sel lalu simpan');
  else if (jalan.length < kode.length / 2) p.push('baru ' + jalan.length + ' dari ' + kode.length + ' sel kode yang dijalankan');
  const err = kode.reduce((n, c) => n + (c.outputs || []).filter(o => o.output_type === 'error').length, 0);
  if (err) p.push(err + ' sel berakhir dengan error');
  const md = nb.metadata || {};
  const bahasa = (md.kernelspec && md.kernelspec.language) || (md.language_info && md.language_info.name) || '';
  if (bahasa && !/python/i.test(bahasa)) p.push('kernel notebook ' + bahasa + ', bukan Python');
  return { g: g, p: p, info: kode.length + ' sel kode, ' + jalan.length + ' sudah dijalankan' };
}

function cekPython_(teks) {
  if (teks.indexOf('\u0000') >= 0) return { g: ['berisi data biner, bukan kode Python'], p: [] };
  const t = teks.trim();
  if (t.charAt(0) === '{' && t.indexOf('"cells"') >= 0) return { g: [], p: ['isinya notebook Jupyter; sebaiknya diberi akhiran .ipynb'] };
  const baris = teks.split(/\r?\n/).filter(b => b.trim() && !/^\s*#/.test(b));
  if (baris.length < 3) return { g: ['isi kode terlalu sedikit (' + baris.length + ' baris)'], p: [] };
  const p = [];
  if (!/^\s*(import|from|def|class)\s/m.test(teks) && !/=/.test(teks)) p.push('tidak terlihat seperti kode Python');
  return { g: [], p: p, info: baris.length + ' baris kode' };
}

function pisahKolom_(baris, pemisah) {
  const out = [];
  let cur = '', kutip = false;
  for (let i = 0; i < baris.length; i++) {
    const ch = baris.charAt(i);
    if (ch === '"') { if (kutip && baris.charAt(i + 1) === '"') { cur += '"'; i++; } else kutip = !kutip; }
    else if (ch === pemisah && !kutip) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

function cekTabel_(teks, terpotong) {
  if (teks.indexOf('\u0000') >= 0) return { g: ['berisi data biner, bukan tabel teks'], p: [] };
  let baris = teks.replace(/^﻿/, '').split(/\r?\n/);
  if (terpotong) baris.pop();
  baris = baris.filter(b => b.trim());
  if (baris.length < 2) return { g: ['tabel kosong atau hanya berisi judul kolom'], p: [] };
  let pemisah = ',', maks = -1;
  [',', ';', '\t', '|'].forEach(s => { const n = baris[0].split(s).length; if (n > maks) { maks = n; pemisah = s; } });
  const kolom = pisahKolom_(baris[0], pemisah).map(s => s.trim());
  const p = [];
  if (kolom.length < 2) p.push('hanya 1 kolom terbaca; periksa pemisah kolom');
  const beda = baris.slice(1).filter(b => pisahKolom_(b, pemisah).length !== kolom.length).length;
  if (beda > Math.max(1, (baris.length - 1) * 0.05)) p.push(beda + ' baris jumlah kolomnya tidak sama dengan judul kolom');
  return { g: [], p: p, kolom: kolom, info: kolom.length + ' kolom, ' + (baris.length - 1) + (terpotong ? '+' : '') + ' baris data' };
}

function cekJson_(teks, terpotong) {
  if (terpotong) return { g: [], p: ['berkas JSON terlalu besar untuk diperiksa isinya'] };
  let j;
  try { j = JSON.parse(teks); } catch (e) { return { g: ['JSON rusak, tidak bisa dibaca'], p: [] }; }
  const kosong = j == null || (Array.isArray(j) ? !j.length : (typeof j === 'object' && !Object.keys(j).length));
  return kosong ? { g: ['JSON kosong'], p: [] } : { g: [], p: [], info: Array.isArray(j) ? j.length + ' entri' : 'objek JSON' };
}

function periksaIsi_(kategori, ekst, ukuran, awal, akhir, teks, terpotong) {
  const m = cekMagic_(ekst, awal, akhir);
  if (m) return { g: [m], p: [] };
  const j = jenisTeks_(kategori, ekst);
  if (!j) return { g: [], p: [] };
  if (teks == null) return { g: [], p: ['berkas terlalu besar untuk diperiksa isinya'] };
  if (j === 'notebook') return cekNotebook_(teks);
  if (j === 'python') return cekPython_(teks);
  if (j === 'tabel') return cekTabel_(teks, terpotong);
  return cekJson_(teks, terpotong);
}
