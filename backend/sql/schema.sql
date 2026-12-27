CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(100) NOT NULL,
  role ENUM('admin','staff') NOT NULL DEFAULT 'staff',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS contacts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  phone VARCHAR(20) NOT NULL,              -- E.164 digits only, e.g. 919876543210
  source ENUM('instagram','facebook','website','walk_in','referral','whatsapp','other') NOT NULL DEFAULT 'other',
  stage ENUM('new','contacted','trial_booked','member','lost') NOT NULL DEFAULT 'new',
  opt_in TINYINT(1) NOT NULL DEFAULT 0,    -- consent to receive messages
  notes VARCHAR(1000) NULL,
  last_inbound_at DATETIME NULL,           -- drives the 24-hour WhatsApp service window
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_phone (phone),
  INDEX idx_stage (stage),
  INDEX idx_source (source)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS messages (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  contact_id INT NOT NULL,
  direction ENUM('in','out') NOT NULL,
  body TEXT NOT NULL,
  wa_message_id VARCHAR(128) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_msg_contact FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE CASCADE,
  UNIQUE KEY uq_wa_message (wa_message_id),   -- webhooks can be delivered more than once: dedupe here
  INDEX idx_msg_contact (contact_id, created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS follow_ups (
  id INT AUTO_INCREMENT PRIMARY KEY,
  contact_id INT NOT NULL,
  due_at DATETIME NOT NULL,
  note VARCHAR(255) NOT NULL,
  done TINYINT(1) NOT NULL DEFAULT 0,
  reminded TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_fu_contact FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE CASCADE,
  INDEX idx_fu_due (done, reminded, due_at)
) ENGINE=InnoDB;
