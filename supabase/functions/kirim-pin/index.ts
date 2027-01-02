// Edge Function "kirim-pin": kirim PIN Badge ke email terdaftar karyawan.
// Deploy dengan verify_jwt = false: pengamannya ada di tujuan email (selalu dari database) dan batas jumlah kirim.
import postgres from "npm:postgres@3.4.5";
import { buatHandler, ORIGIN_SAH } from "./inti.js";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 2, prepare: false });
const EMAIL_URL = "https://script.google.com/macros/s/AKfycbww8VikG_wpAvQro1-9vLC_llnvKFigFotzKXS-T_kaIHKA4q2QGbYXqZObEF5j_1Hr/exec";
const FUNGSI_BOLEH: Record<string, number> = { pin_email_minta: 1, pin_email_hasil: 2 };

async function db(nama: string, args: unknown[]) {
  if (FUNGSI_BOLEH[nama] !== args.length) throw new Error("fungsi tidak diizinkan: " + nama);
  const ph = args.map((_, i) => "$" + (i + 1)).join(", ");
  const rows = await sql.unsafe(`select operational.${nama}(${ph}) as r`, args as never[]);
  return rows[0] && rows[0].r;
}

async function kirimEmail(p: { to: string; subject: string; body: string }) {
  const res = await fetch(EMAIL_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action: "SEND_SIMPLE_EMAIL", ...p }),
    signal: AbortSignal.timeout(25000),
  });
  const teks = await res.text();
  if (!res.ok) throw new Error("HTTP " + res.status);
  if (teks.trim().startsWith("<")) throw new Error("layanan email mengembalikan halaman error"); // Apps Script: error = HTML, tetap HTTP 200
  let j: Record<string, unknown> | null = null;
  try { j = JSON.parse(teks); } catch { /* jawaban teks biasa = berhasil */ }
  const s = String(j?.status ?? "").toLowerCase();
  if (j?.success === false || j?.ok === false || j?.error || ["error", "fail", "failed"].includes(s)) throw new Error("layanan email menolak");
}

const handle = buatHandler({ db, kirimEmail });

function cors(origin: string) {
  return {
    "Access-Control-Allow-Origin": ORIGIN_SAH.includes(origin) ? origin : ORIGIN_SAH[0],
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  let hasil;
  try {
    if (req.method !== "POST") throw new Error("Metode tidak didukung.");
    hasil = await handle(await req.json(), origin);
  } catch (e) {
    console.error("kirim-pin:", (e as Error)?.message);
    hasil = { status: "ERROR", message: "Server bermasalah. Coba lagi atau hubungi HR." };
  }
  return new Response(JSON.stringify(hasil), { headers: { ...cors(origin), "Content-Type": "application/json" } });
});
