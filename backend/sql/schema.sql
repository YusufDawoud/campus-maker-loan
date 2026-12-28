CREATE DATABASE IF NOT EXISTS campus_maker_loan
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE campus_maker_loan;

CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(254) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('borrower', 'attendant', 'admin') NOT NULL,
  schedule_version BIGINT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS lab_bays (
  id CHAR(36) NOT NULL PRIMARY KEY,
  lab_name VARCHAR(100) NOT NULL,
  bay_name VARCHAR(100) NOT NULL,
  capacity INT UNSIGNED NOT NULL,
  schedule_version BIGINT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_lab_bay (lab_name, bay_name)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS equipment (
  id CHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  description VARCHAR(2000) NOT NULL DEFAULT '',
  category VARCHAR(80) NOT NULL,
  lab_bay_id CHAR(36) NOT NULL,
  attendant_id CHAR(36) NOT NULL,
  stock INT UNSIGNED NOT NULL,
  schedule_version BIGINT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_equipment_name_bay (name, lab_bay_id),
  KEY idx_equipment_category (category),
  KEY idx_equipment_attendant (attendant_id),
  CONSTRAINT fk_equipment_bay FOREIGN KEY (lab_bay_id) REFERENCES lab_bays(id),
  CONSTRAINT fk_equipment_attendant FOREIGN KEY (attendant_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS availability_windows (
  id CHAR(36) NOT NULL PRIMARY KEY,
  equipment_id CHAR(36) NOT NULL,
  starts_at DATETIME(3) NOT NULL,
  ends_at DATETIME(3) NOT NULL,
  KEY idx_windows_equipment (equipment_id, starts_at, ends_at),
  CONSTRAINT fk_windows_equipment FOREIGN KEY (equipment_id) REFERENCES equipment(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS loans (
  id CHAR(36) NOT NULL PRIMARY KEY,
  borrower_id CHAR(36) NOT NULL,
  equipment_id CHAR(36) NOT NULL,
  attendant_id CHAR(36) NOT NULL,
  starts_at DATETIME(3) NOT NULL,
  ends_at DATETIME(3) NOT NULL,
  status ENUM('upcoming', 'active', 'completed') NOT NULL DEFAULT 'upcoming',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_loans_borrower_time (borrower_id, starts_at, ends_at, status),
  KEY idx_loans_equipment_time (equipment_id, starts_at, ends_at, status),
  KEY idx_loans_attendant (attendant_id, starts_at),
  CONSTRAINT fk_loans_borrower FOREIGN KEY (borrower_id) REFERENCES users(id),
  CONSTRAINT fk_loans_equipment FOREIGN KEY (equipment_id) REFERENCES equipment(id),
  CONSTRAINT fk_loans_attendant FOREIGN KEY (attendant_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash CHAR(64) NOT NULL PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_sessions_expiry (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
