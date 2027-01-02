// Inti "kirim-pin": PIN hanya dikirim ke email yang SUDAH terdaftar, tidak pernah ke browser.
export const ORIGIN_SAH = ["https://fusion4app.com", "https://www.fusion4app.com"];

export function samarkan(email) {
  const [nama, domain] = String(email).split("@");
  return nama.slice(0, 2) + "***@" + domain;
}

const PESAN = {
  TIDAK_ADA: "Data karyawan tidak ditemukan. Hubungi HR.",
  TANPA_EMAIL: "Email kamu belum terdaftar. Hubungi HR untuk mendapatkan PIN.",
  TERLALU_SERING: "PIN sudah dikirim. Cek kotak masuk dan folder spam, atau coba lagi nanti.",
  PENUH: "Layanan kirim PIN sedang penuh. Hubungi HR.",
};

export function buatHandler({ db, kirimEmail }) {
  return async function (body, origin) {
    if (!ORIGIN_SAH.includes(origin)) return { status: "DITOLAK", message: "Halaman ini tidak diizinkan." };
    const qr = typeof body?.qrCodeId === "string" ? body.qrCodeId.trim().slice(0, 64) : "";
    if (!qr) return { status: "TIDAK_ADA", message: PESAN.TIDAK_ADA };

    const r = await db("pin_email_minta", [qr]);
    if (!r || r.status !== "OK") {
      const s = (r && r.status) || "ERROR";
      return { status: s, message: PESAN[s] || "PIN gagal dikirim. Coba lagi nanti." };
    }
    let terkirim = false;
    try {
      await kirimEmail({
        to: r.email,
        subject: "PIN Digital Badge Anda",
        body: `Halo ${r.nama},\n\nPIN Digital Badge Anda: ${r.pin}\n\nBuka Badge di https://fusion4app.com/digital-badge.html\n\nJangan bagikan PIN ini kepada siapa pun. Jika Anda tidak meminta email ini, PIN Anda tetap aman, tetapi beri tahu HR.\n\nFusion4 SmartGate - PT Bilal Mitra Aryatama`,
      });
      terkirim = true;
    } catch (e) {
      console.error("kirim-pin: email gagal:", e && e.message);
    }
    await db("pin_email_hasil", [r.log, terkirim]);
    return terkirim
      ? { status: "OK", message: `PIN dikirim ke ${samarkan(r.email)}. Cek juga folder spam.` }
      : { status: "ERROR", message: "Email gagal dikirim. Coba lagi atau hubungi HR." };
  };
}
