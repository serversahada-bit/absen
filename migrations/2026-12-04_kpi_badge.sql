-- Badge KPI Gamifikasi bulanan per karyawan (menu Report Karyawan).
-- Diisi HC per periode; nanti lewat upload di HRIS (dashboard-hris), tabel yang sama.
-- karyawan_id = karyawan.id (sama seperti pengajuan_legalitas.karyawan_id / session.user_id).
-- Isi data TIDAK disimpan di repo karena rahasia; file ini hanya struktur.

CREATE TABLE IF NOT EXISTS `kpi_badge` (
  `id` int NOT NULL AUTO_INCREMENT,
  `karyawan_id` int NOT NULL,
  `periode` char(7) NOT NULL COMMENT 'Format YYYY-MM, contoh 2026-11',
  `badge` varchar(50) NOT NULL COMMENT 'Teks dari Excel: Platinum / Gold / Silver / Bronze / Di Bawah Standar',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_karyawan_periode` (`karyawan_id`, `periode`),
  KEY `idx_periode` (`periode`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
