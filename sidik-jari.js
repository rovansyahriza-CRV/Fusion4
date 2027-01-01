// ============ SIDIK JARI (WebAuthn) - Fusion4 SmartGate ============
// Dipakai digital-badge.html (daftar) & attendance-fusion4.html (absen). Butuh library
// @simplewebauthn/browser (global SimpleWebAuthnBrowser). Online-only.
// Sidik jari tidak pernah keluar dari HP: sensor HP membuka kunci, server (Edge Function
// "sidik-jari") cuma mengecek tanda tangan kunci itu + sesi Badge + aturan 1 orang 1 HP.

const SJ_URL = 'https://nhmpwjriextmbotmvvbu.supabase.co/functions/v1/sidik-jari';

// Istilah sesuai HP. Web tidak bisa memilih jari atau wajah -- HP yang menentukan:
// iPhone X ke atas = Face ID, iPhone SE/8 ke bawah = Touch ID, Android & lainnya = sidik jari.
const SJ_ISTILAH = (function () {
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const jari = { nama: 'Sidik Jari', kecil: 'sidik jari', ikon: '', ikonNama: 'finger', aksi: 'Tempel jari Anda', lokasi: 'di sensor HP',
                 tombolDaftar: 'Lanjut Tempel Jari', menunggu: 'Menunggu sidik jari...' };
  if (!ios) return jari;
  const layarKecil = typeof screen !== 'undefined' && Math.max(screen.width, screen.height) <= 667;
  if (/iPhone|iPod/.test(ua) && layarKecil) {
    return Object.assign({}, jari, { nama: 'Touch ID', kecil: 'Touch ID', lokasi: 'di tombol Home',
                                     tombolDaftar: 'Lanjut Touch ID', menunggu: 'Menunggu Touch ID...' });
  }
  return { nama: 'Face ID', kecil: 'Face ID', ikon: '', ikonNama: 'face', aksi: 'Lihat ke layar HP', lokasi: 'Face ID akan memindai wajah Anda',
           tombolDaftar: 'Lanjut Face ID', menunggu: 'Menunggu Face ID...' };
})();

// ---- Ikon garis formal (dipakai Absensi & Digital Badge; pengganti emoji) ----
const F4_IKON = {
  face: 'M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M9 10v1.5M15 10v1.5M12 10v3.5h-.8M9 16c1.7 1.3 4.3 1.3 6 0',
  finger: 'M12 11v4a6 6 0 0 1-1 3M8 14v1a10 10 0 0 0 1.5 5M16 15c0 2-.3 3.7-1 5.2M5 11a7 7 0 0 1 14 0M3 8a10 10 0 0 1 18 0M8.5 9.5a4 4 0 0 1 7 0',
  cam: 'M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  qr: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM20 14v3M14 20h3M20 20v1',
  truck: 'M1 6h13v10H1zM14 10h4l3 3v3h-7zM5.5 19a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM17.5 19a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
  refresh: 'M21 12a9 9 0 0 1-15.5 6.2M3 12A9 9 0 0 1 18.5 5.8M18.5 2v4h-4M5.5 22v-4h4',
  check: 'M20 6L9 17l-5-5',
  x: 'M18 6L6 18M6 6l12 12',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  door: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  pin: 'M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12zM12 11.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  warn: 'M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  swap: 'M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4'
};
// Ikon SVG (string HTML). Warna ikut warna teks (currentColor); ukuran via argumen (px) atau gaya .ik.
function f4Ikon(nama, ukuran) {
  const d = F4_IKON[nama];
  if (!d) return '';
  const u = ukuran ? ' style="width:' + ukuran + 'px;height:' + ukuran + 'px"' : '';
  return '<svg class="ik" viewBox="0 0 24 24" aria-hidden="true"' + u + '><path d="' + d + '"/></svg>';
}
// Titik status berwarna: ok (hijau), fail (merah), warn (kuning), info (emas).
function f4Titik(jenis) { return '<span class="ik-dot ik-dot-' + (jenis || 'info') + '" aria-hidden="true"></span>'; }
const F4_EMOJI_TITIK = { '✅': 'ok', '🟢': 'ok', '❌': 'fail', '🔴': 'fail', '⛔': 'fail', '⚠️': 'warn', '⚠': 'warn', '📴': 'warn',
  '🔒': 'warn', '💡': 'warn', '📡': 'warn', '🔄': 'info', '📍': 'info', '🛰️': 'info', '🛰': 'info' };
function f4Esc(t) {
  return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
// Teks polos (boleh berawalan emoji status) -> HTML aman: emoji di awal jadi titik warna, baris baru jadi <br>.
function f4Teks(teks) {
  let s = String(teks == null ? '' : teks);
  let titik = '';
  const m = s.match(/^(✅|🟢|❌|🔴|⛔|⚠️|⚠|📴|🔒|💡|📡|🔄|📍|🛰️|🛰)\s*/);
  if (m) { titik = f4Titik(F4_EMOJI_TITIK[m[1]]); s = s.slice(m[0].length); }
  return titik + f4Esc(s).replace(/\n/g, '<br>');
}
// Ganti <i data-ik="nama"></i> dengan ikon SVG-nya.
function f4PasangIkon(akar) {
  (akar || document).querySelectorAll('[data-ik]').forEach(function (el) {
    el.outerHTML = f4Ikon(el.getAttribute('data-ik'), el.getAttribute('data-ukuran'));
  });
}
(function () {
  if (typeof document === 'undefined' || document.getElementById('f4IkonGaya')) return;
  const st = document.createElement('style');
  st.id = 'f4IkonGaya';
  st.textContent =
    '.ik{width:20px;height:20px;flex-shrink:0;vertical-align:-4px;margin-right:9px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}' +
    '.ik-dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:10px;vertical-align:1px;flex-shrink:0}' +
    '.ik-dot-ok{background:#7FE0B8;box-shadow:0 0 0 3px rgba(127,224,184,.22)}' +
    '.ik-dot-fail{background:#FF8A80;box-shadow:0 0 0 3px rgba(255,138,128,.22)}' +
    '.ik-dot-warn{background:#F2C063;box-shadow:0 0 0 3px rgba(242,192,99,.22)}' +
    '.ik-dot-info{background:#E8B95E;box-shadow:0 0 0 3px rgba(232,185,94,.22)}';
  (document.head || document.documentElement).appendChild(st);
})();

// Ganti kata "sidik jari" (termasuk pesan dari server) sesuai istilah HP ini.
function sjTeks(teks) {
  const s = String(teks == null ? '' : teks);
  if (SJ_ISTILAH.nama === 'Sidik Jari') return s;
  return s.replace(/Sidik Jari/g, SJ_ISTILAH.nama).replace(/[Ss]idik jari/g, SJ_ISTILAH.kecil)
          .replace(/tempel jari/gi, SJ_ISTILAH.nama).replace(/👆\s*/g, '');
}

// Terapkan sjTeks ke semua teks di dalam elemen (popup, kartu, baris status).
function sjTerapkanIstilah(el) {
  if (!el || SJ_ISTILAH.nama === 'Sidik Jari' || typeof document === 'undefined') return;
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const baru = sjTeks(n.nodeValue);
    if (baru !== n.nodeValue) n.nodeValue = baru;
  }
}

// HP punya sensor (sidik jari / kunci layar) yang bisa dipakai browser ini?
async function sjDidukung() {
  try {
    if (typeof SimpleWebAuthnBrowser === 'undefined' || !window.PublicKeyCredential) return false;
    if (!PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) return false;
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch (e) { return false; }
}

// Kode diagnosa singkat: kenapa sidik jari / Face ID dianggap tidak didukung (buat ditunjukkan ke admin).
async function sjDiagnosa() {
  const o = [];
  o.push('lib=' + (typeof SimpleWebAuthnBrowser !== 'undefined' ? 'ok' : 'tidak'));
  o.push('PKC=' + (window.PublicKeyCredential ? 'ada' : 'tidak'));
  try {
    o.push('UVPAA=' + (window.PublicKeyCredential && PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable
      ? await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable() : 'tidak-ada'));
  } catch (e) { o.push('UVPAA=error:' + ((e && e.name) || '?')); }
  o.push('aman=' + (window.isSecureContext ? 'ya' : 'tidak'));
  o.push('mode=' + sjNamaBrowser());
  return o.join(' | ');
}

// Nama HP buat ditampilkan (mis. "SM-A155F" / "iPhone"). Cuma label, bukan pengaman.
async function sjNamaPerangkat() {
  try {
    if (navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
      const v = await navigator.userAgentData.getHighEntropyValues(['model', 'platform']);
      if (v.model) return (v.platform ? v.platform + ' ' : '') + v.model;
    }
  } catch (e) {}
  const ua = navigator.userAgent || '';
  const m = ua.match(/Android [\d.]+; ([^;)]+)/);
  if (m && m[1] && m[1].trim() !== 'K') return 'Android ' + m[1].trim();
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  return (navigator.platform || 'Perangkat').slice(0, 40);
}

// Nama browser / aplikasi yang sedang dipakai (ikut dicatat saat daftar, supaya pesan "terdaftar di
// browser lain" bisa menyebut browser yang benar). Cuma label, bukan pengaman.
function sjNamaBrowser() {
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  const standalone = (typeof navigator !== 'undefined' && navigator.standalone) ||
    (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  if (standalone) return 'Aplikasi layar utama';
  if (/FBAN|FBAV|FB_IAB|Instagram|Line\/|WhatsApp|Telegram|TikTok|musical_ly|Snapchat|; wv\)/i.test(ua)) return 'Browser dalam aplikasi';
  if (/EdgiOS|EdgA|Edg\//.test(ua)) return 'Edge';
  if (/FxiOS|Firefox/.test(ua)) return 'Firefox';
  if (/SamsungBrowser/.test(ua)) return 'Samsung Internet';
  if (/OPR\/|OPiOS/.test(ua)) return 'Opera';
  if (/CriOS|Chrome/.test(ua)) return 'Chrome';
  if (/Safari/.test(ua)) return 'Safari';
  return 'Browser';
}

// "iPhone · Safari" -> simpan ini sebagai label perangkat. Label lama cuma "iPhone" (tanpa browser).
async function sjLabelPerangkat() { return (await sjNamaPerangkat()) + ' · ' + sjNamaBrowser(); }
function sjModelDariLabel(label) { return String(label || '').split(' · ')[0].trim(); }
function sjBrowserDariLabel(label) { const a = String(label || '').split(' · '); return a.length > 1 ? a.slice(1).join(' · ').trim() : ''; }

async function sjPanggil(body) {
  const res = await fetch(SJ_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error('Server sidik jari tidak merespon (' + res.status + ').');
  return res.json();
}

function sjPesanError(e) {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'AbortError') return sjTeks('Sidik jari tidak dikenali / dibatalkan.');
  if (n === 'InvalidStateError') return sjTeks('Sidik jari untuk aplikasi ini sudah ada di HP ini. Minta reset ke HR/PIC.');
  if (n === 'NotSupportedError' || n === 'SecurityError') return sjTeks('HP / browser ini belum mendukung sidik jari. Pakai Scan Wajah.');
  return (e && e.message) || 'Sidik jari gagal.';
}

// Daftar: sesi Badge -> tantangan -> popup sidik jari HP -> server cek & simpan kunci publik.
async function sjDaftar(token, device) {
  const r = await sjPanggil({ aksi: 'daftar_opsi', token, device });
  if (!r || r.status !== 'OK') return r || { status: 'ERROR', message: 'Gagal memulai pendaftaran.' };
  let respon;
  try {
    respon = await SimpleWebAuthnBrowser.startRegistration({ optionsJSON: r.options });
  } catch (e) {
    return { status: 'BATAL', message: sjPesanError(e) };
  }
  return sjPanggil({ aksi: 'daftar_verifikasi', token, device, label: await sjLabelPerangkat(), respon });
}

// Absen: hasil OK = { status:'OK', nama, qrCodeId, perangkat }.
async function sjVerifikasi(token, device) {
  const r = await sjPanggil({ aksi: 'absen_opsi', token, device });
  if (!r || r.status !== 'OK') return r || { status: 'ERROR', message: 'Gagal memulai verifikasi.' };
  let respon;
  try {
    respon = await SimpleWebAuthnBrowser.startAuthentication({ optionsJSON: r.options });
  } catch (e) {
    return { status: 'BATAL', message: sjPesanError(e) };
  }
  return sjPanggil({ aksi: 'absen_verifikasi', token, device, respon });
}

// Buka Badge: tanpa sesi. Server mencari kunci lewat ID HP ini; kalau tanda tangan sah, keluar
// token sesi Badge (sama seperti login PIN). Hasil OK = payload Badge + { token }.
async function sjLogin(device) {
  const r = await sjPanggil({ aksi: 'login_opsi', device });
  if (!r || r.status !== 'OK') return r || { status: 'ERROR', message: 'Gagal memulai.' };
  let respon;
  try {
    respon = await SimpleWebAuthnBrowser.startAuthentication({ optionsJSON: r.options });
  } catch (e) {
    return { status: 'BATAL', message: sjPesanError(e) };
  }
  return sjPanggil({ aksi: 'login_verifikasi', device, respon });
}
