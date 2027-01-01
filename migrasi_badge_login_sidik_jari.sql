-- =====================================================================
-- Login Digital Badge pakai Sidik Jari / Face ID + menu "Lihat PIN saya"
-- =====================================================================
-- Tujuan: karyawan tidak wajib menghafal PIN. PIN sistem tetap ada (cadangan,
-- HP pinjaman, HP belum aktif sidik jari), tapi di HP pribadinya yang sudah
-- aktif sidik jari, Badge dibuka lewat sidik jari / Face ID.
--
-- Aturan tidak berubah: 1 orang = 1 sidik jari = 1 HP (operational.sidik_jari).
-- Login sidik jari memakai kunci yang sama dengan absen. Server mencari kunci
-- berdasarkan ID HP (fusion4BadgeDevice); yang bisa menerbitkan sesi hanya
-- tanda tangan sah dari kunci di HP itu (dicek Edge Function "sidik-jari").
--
-- Yang ditambahkan:
--   * tantangan jenis 'login' (tabel sidik_jari_tantangan)
--   * operational.sj_login_mulai / sj_login_tantangan_pakai / sj_login_ok /
--     sj_login_catat_gagal  -> hanya dipanggil Edge Function (bukan browser)
--   * public.badge_sidik_jari_aktif(p_device) -> apakah HP ini punya sidik jari aktif
--   * public.badge_lihat_pin(p_token)          -> PIN milik pemilik sesi Badge
-- Sesi yang diterbitkan sama dengan badge_login (token, 12 jam, simpan hash).
-- =====================================================================

ALTER TABLE operational.sidik_jari_tantangan DROP CONSTRAINT IF EXISTS sidik_jari_tantangan_jenis_check;
ALTER TABLE operational.sidik_jari_tantangan
    ADD CONSTRAINT sidik_jari_tantangan_jenis_check CHECK (jenis IN ('daftar', 'absen', 'login'));

-- ---------- Dipanggil Edge Function ----------
-- Mulai login: cari kunci di HP ini, simpan tantangan 3 menit.
CREATE OR REPLACE FUNCTION operational.sj_login_mulai(p_device text, p_challenge text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    v_device text := left(btrim(COALESCE(p_device, '')), 64);
    v_key    text := 'badge-sj:' || v_device;
    v_cred   operational.sidik_jari;
    v_gagal  integer;
BEGIN
    IF v_device = '' OR length(COALESCE(p_challenge, '')) < 32 THEN
        RETURN jsonb_build_object('status', 'INVALID', 'message', 'Permintaan tidak lengkap.');
    END IF;
    DELETE FROM operational.setlokasi_pin_attempts WHERE window_start < now() - interval '15 minutes';
    SELECT attempts INTO v_gagal FROM operational.setlokasi_pin_attempts WHERE device_id = v_key;
    IF COALESCE(v_gagal, 0) >= 10 THEN
        RETURN jsonb_build_object('status', 'LOCKED', 'message', 'Terlalu banyak percobaan gagal. Masuk pakai PIN atau coba lagi 15 menit lagi.');
    END IF;

    SELECT s.* INTO v_cred
    FROM operational.sidik_jari s
    JOIN public."karyawanTbl" k ON k."Id" = s.employee_id
    WHERE s.device = v_device AND COALESCE(k."IsActive", true);
    IF v_cred.employee_id IS NULL THEN
        RETURN jsonb_build_object('status', 'BELUM_AKTIF', 'message', 'Sidik jari belum aktif di HP ini. Masuk pakai PIN.');
    END IF;

    DELETE FROM operational.sidik_jari_tantangan WHERE expires_at < now() OR (employee_id = v_cred.employee_id AND jenis = 'login');
    INSERT INTO operational.sidik_jari_tantangan (employee_id, jenis, challenge, device, expires_at)
    VALUES (v_cred.employee_id, 'login', p_challenge, v_device, now() + interval '3 minutes');

    RETURN jsonb_build_object('status', 'OK', 'credentialId', v_cred.credential_id, 'transports', v_cred.transports);
END;
$$;

-- Ambil tantangan (sekali pakai) + kunci publik milik HP ini.
CREATE OR REPLACE FUNCTION operational.sj_login_tantangan_pakai(p_device text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    v_device text := left(btrim(COALESCE(p_device, '')), 64);
    v_cred   operational.sidik_jari;
    v_t      operational.sidik_jari_tantangan;
BEGIN
    SELECT * INTO v_cred FROM operational.sidik_jari WHERE device = v_device;
    IF v_cred.employee_id IS NULL THEN
        RETURN jsonb_build_object('status', 'BELUM_AKTIF', 'message', 'Sidik jari belum aktif di HP ini. Masuk pakai PIN.');
    END IF;
    DELETE FROM operational.sidik_jari_tantangan WHERE employee_id = v_cred.employee_id AND jenis = 'login' RETURNING * INTO v_t;
    IF v_t.employee_id IS NULL OR v_t.expires_at < now() OR v_t.device <> v_device THEN
        RETURN jsonb_build_object('status', 'TANTANGAN_HABIS', 'message', 'Waktu habis. Silakan coba lagi.');
    END IF;
    RETURN jsonb_build_object('status', 'OK', 'challenge', v_t.challenge, 'credentialId', v_cred.credential_id,
        'publicKey', v_cred.public_key, 'counter', v_cred.sign_count, 'transports', v_cred.transports);
END;
$$;

-- Tanda tangan sah -> perbarui counter, catat LOGIN, terbitkan sesi Badge (sama dengan badge_login).
CREATE OR REPLACE FUNCTION operational.sj_login_ok(p_credential_id text, p_counter bigint, p_device text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    v_device text := left(btrim(COALESCE(p_device, '')), 64);
    v_cred   operational.sidik_jari;
    v_token  text;
BEGIN
    UPDATE operational.sidik_jari
    SET sign_count = GREATEST(sign_count, COALESCE(p_counter, 0)), last_used_at = now()
    WHERE credential_id = p_credential_id AND device = v_device
    RETURNING * INTO v_cred;
    IF v_cred.employee_id IS NULL THEN
        RETURN jsonb_build_object('status', 'INVALID', 'message', 'Sidik jari tidak terdaftar untuk HP ini.');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public."karyawanTbl" k WHERE k."Id" = v_cred.employee_id AND COALESCE(k."IsActive", true)) THEN
        RETURN jsonb_build_object('status', 'INVALID', 'message', 'Akun tidak aktif.');
    END IF;

    DELETE FROM operational.setlokasi_pin_attempts WHERE device_id = 'badge-sj:' || v_device;
    v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
    DELETE FROM operational.badge_sessions WHERE expires_at < now();
    INSERT INTO operational.badge_sessions (token_hash, employee_id, device, expires_at)
    VALUES (sha256(convert_to(v_token, 'UTF8')), v_cred.employee_id, v_device, now() + interval '12 hours');
    INSERT INTO operational.sidik_jari_log (employee_id, aksi, device, device_label, info)
    VALUES (v_cred.employee_id, 'LOGIN', v_device, v_cred.device_label, 'buka Badge');

    RETURN operational.badge_payload(v_cred.employee_id)
        || jsonb_build_object('status', 'OK', 'token', v_token, 'expiresAt', now() + interval '12 hours');
END;
$$;

CREATE OR REPLACE FUNCTION operational.sj_login_catat_gagal(p_device text, p_info text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    v_device text := left(btrim(COALESCE(p_device, '')), 64);
    v_emp    bigint;
BEGIN
    SELECT employee_id INTO v_emp FROM operational.sidik_jari WHERE device = v_device;
    INSERT INTO operational.setlokasi_pin_attempts VALUES ('badge-sj:' || v_device, 1, now())
    ON CONFLICT (device_id) DO UPDATE SET attempts = operational.setlokasi_pin_attempts.attempts + 1;
    INSERT INTO operational.sidik_jari_log (employee_id, aksi, device, info)
    VALUES (v_emp, 'GAGAL', v_device, left(COALESCE(p_info, ''), 300));
END;
$$;

REVOKE ALL ON FUNCTION operational.sj_login_mulai(text, text), operational.sj_login_tantangan_pakai(text),
    operational.sj_login_ok(text, bigint, text), operational.sj_login_catat_gagal(text, text)
    FROM PUBLIC, anon, authenticated;

-- ---------- Dipanggil browser ----------
-- Apakah HP ini punya sidik jari aktif? (ID HP acak; tidak membuka nama siapa pun.)
CREATE OR REPLACE FUNCTION public.badge_sidik_jari_aktif(p_device text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
    SELECT jsonb_build_object('aktif', EXISTS (
        SELECT 1
        FROM operational.sidik_jari s
        JOIN public."karyawanTbl" k ON k."Id" = s.employee_id
        WHERE s.device = left(btrim(COALESCE(p_device, '')), 64) AND COALESCE(k."IsActive", true)));
$$;

-- "Lihat PIN saya": hanya untuk pemilik sesi Badge yang sedang masuk.
CREATE OR REPLACE FUNCTION public.badge_lihat_pin(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    v_id  bigint := operational.badge_sesi(p_token);
    v_pin text;
BEGIN
    IF v_id IS NULL THEN
        RETURN jsonb_build_object('status', 'SESSION_EXPIRED', 'message', 'Sesi Badge habis. Masuk lagi dulu.');
    END IF;
    SELECT COALESCE(NULLIF(btrim(k."DigitalPin"), ''), lpad(k."DigitalPIN"::text, 6, '0'))
    INTO v_pin FROM public."karyawanTbl" k WHERE k."Id" = v_id;
    IF v_pin IS NULL THEN
        RETURN jsonb_build_object('status', 'NOT_FOUND', 'message', 'PIN belum diatur. Hubungi HR.');
    END IF;
    RETURN jsonb_build_object('status', 'OK', 'pin', v_pin);
END;
$$;

REVOKE ALL ON FUNCTION public.badge_sidik_jari_aktif(text), public.badge_lihat_pin(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.badge_sidik_jari_aktif(text), public.badge_lihat_pin(text) TO anon, authenticated;

-- ---------------------------------------------------------------------
-- ROLLBACK: DROP FUNCTION public.badge_sidik_jari_aktif(text), public.badge_lihat_pin(text),
--   operational.sj_login_mulai(text,text), operational.sj_login_tantangan_pakai(text),
--   operational.sj_login_ok(text,bigint,text), operational.sj_login_catat_gagal(text,text);
--   DELETE FROM operational.sidik_jari_tantangan WHERE jenis='login';
--   lalu kembalikan constraint jenis ke ('daftar','absen').
-- ---------------------------------------------------------------------
