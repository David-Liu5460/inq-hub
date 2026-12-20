CREATE TABLE IF NOT EXISTS site (id TINYINT PRIMARY KEY, rev BIGINT UNSIGNED NOT NULL, settings JSON NOT NULL, site_key CHAR(32) NOT NULL, config_rev BIGINT UNSIGNED NOT NULL) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS members (
  seq BIGINT UNSIGNED AUTO_INCREMENT UNIQUE,
  f_rev BIGINT UNSIGNED NOT NULL,
  f_id VARCHAR(64) NOT NULL PRIMARY KEY,
  f_at BIGINT NOT NULL,
  f_name VARCHAR(254) NOT NULL,
  f_email VARCHAR(254) NOT NULL,
  f_role VARCHAR(64) NOT NULL,
  f_group VARCHAR(64) NOT NULL,
  f_shift TEXT NOT NULL,
  f_reply TEXT NOT NULL,
  f_online BOOLEAN NOT NULL,
  f_enabled BOOLEAN NOT NULL,
  f_ai BOOLEAN NOT NULL,
  f_capacity INT NOT NULL,
  f_weight INT NOT NULL,
  f_since BIGINT NOT NULL,
  f_duration BIGINT NOT NULL,
  INDEX(f_at),
  login_name VARCHAR(254) AS (NULLIF(LOWER(f_email),'')) STORED UNIQUE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS channels (
  seq BIGINT UNSIGNED AUTO_INCREMENT UNIQUE,
  f_rev BIGINT UNSIGNED NOT NULL,
  f_id VARCHAR(64) NOT NULL PRIMARY KEY,
  f_at BIGINT NOT NULL,
  f_platform VARCHAR(64) NOT NULL,
  f_name VARCHAR(254) NOT NULL,
  f_enabled BOOLEAN NOT NULL,
  INDEX(f_at),
  INDEX (f_platform,f_enabled)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS contacts (
  seq BIGINT UNSIGNED AUTO_INCREMENT UNIQUE,
  f_rev BIGINT UNSIGNED NOT NULL,
  f_id VARCHAR(64) NOT NULL PRIMARY KEY,
  f_at BIGINT NOT NULL,
  f_name VARCHAR(254) NOT NULL,
  f_one VARCHAR(254) NOT NULL,
  f_external VARCHAR(254) NOT NULL,
  f_channel VARCHAR(64) NOT NULL,
  f_email VARCHAR(254) NOT NULL,
  f_phone TEXT NOT NULL,
  f_country TEXT NOT NULL,
  f_city TEXT NOT NULL,
  f_language TEXT NOT NULL,
  f_note TEXT NOT NULL,
  f_owner VARCHAR(64) NOT NULL,
  f_status VARCHAR(64) NOT NULL,
  f_tags TEXT NOT NULL,
  f_avatar TEXT NOT NULL,
  f_extra JSON NOT NULL,
  INDEX(f_at),
  UNIQUE (f_channel,f_external),
  INDEX (f_one),
  INDEX (f_owner,f_at),
  INDEX (f_email),
  INDEX (f_channel,f_status,f_at),
  FOREIGN KEY(f_channel) REFERENCES channels(f_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS chats (
  seq BIGINT UNSIGNED AUTO_INCREMENT UNIQUE,
  f_rev BIGINT UNSIGNED NOT NULL,
  f_id VARCHAR(64) NOT NULL PRIMARY KEY,
  f_at BIGINT NOT NULL,
  f_contact VARCHAR(64) NOT NULL,
  f_owner VARCHAR(64) NOT NULL,
  f_helper VARCHAR(64) NOT NULL,
  f_tags TEXT NOT NULL,
  f_note TEXT NOT NULL,
  f_unread INT NOT NULL,
  f_pending BOOLEAN NOT NULL,
  f_last BIGINT NOT NULL,
  f_closed BIGINT NOT NULL,
  INDEX(f_at),
  active_contact VARCHAR(64) AS (IF(f_closed=0,f_contact,NULL)) STORED UNIQUE,
  INDEX(f_contact,f_at),
  INDEX(f_owner,f_closed,f_last),
  INDEX(f_closed,f_last),
  INDEX(f_helper,f_closed),
  FOREIGN KEY(f_contact) REFERENCES contacts(f_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS messages (
  seq BIGINT UNSIGNED AUTO_INCREMENT UNIQUE,
  f_rev BIGINT UNSIGNED NOT NULL,
  f_id VARCHAR(64) NOT NULL PRIMARY KEY,
  f_at BIGINT NOT NULL,
  f_chat VARCHAR(64) NOT NULL,
  f_source VARCHAR(64) NOT NULL,
  f_author VARCHAR(64) NOT NULL,
  f_text TEXT NOT NULL,
  INDEX(f_at),
  INDEX(f_chat,seq),
  INDEX(f_at,f_source),
  FOREIGN KEY(f_chat) REFERENCES chats(f_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS campaigns (
  seq BIGINT UNSIGNED AUTO_INCREMENT UNIQUE,
  f_rev BIGINT UNSIGNED NOT NULL,
  f_id VARCHAR(64) NOT NULL PRIMARY KEY,
  f_at BIGINT NOT NULL,
  f_name VARCHAR(254) NOT NULL,
  f_channel VARCHAR(64) NOT NULL,
  f_tag TEXT NOT NULL,
  f_text TEXT NOT NULL,
  f_status VARCHAR(64) NOT NULL,
  f_next BIGINT NOT NULL,
  f_every INT NOT NULL,
  INDEX(f_at),
  INDEX(f_status,f_next),
  FOREIGN KEY(f_channel) REFERENCES channels(f_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS deliveries (
  seq BIGINT UNSIGNED AUTO_INCREMENT UNIQUE,
  f_rev BIGINT UNSIGNED NOT NULL,
  f_id VARCHAR(64) NOT NULL PRIMARY KEY,
  f_at BIGINT NOT NULL,
  f_campaign VARCHAR(64) NOT NULL,
  f_contact VARCHAR(64) NOT NULL,
  f_chat VARCHAR(64) NOT NULL,
  f_error TEXT NOT NULL,
  f_read BIGINT NOT NULL,
  f_replied BIGINT NOT NULL,
  INDEX(f_at),
  INDEX(f_contact,f_at),
  INDEX(f_campaign,f_at),
  FOREIGN KEY(f_contact) REFERENCES contacts(f_id),
  FOREIGN KEY(f_campaign) REFERENCES campaigns(f_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS flows (
  seq BIGINT UNSIGNED AUTO_INCREMENT UNIQUE,
  f_requiredtag TEXT NOT NULL,
  f_elseaction TEXT NOT NULL,
  f_elsevalue TEXT NOT NULL,
  f_rev BIGINT UNSIGNED NOT NULL,
  f_id VARCHAR(64) NOT NULL PRIMARY KEY,
  f_at BIGINT NOT NULL,
  f_name VARCHAR(254) NOT NULL,
  f_category TEXT NOT NULL,
  f_channel VARCHAR(64) NOT NULL,
  f_trigger VARCHAR(64) NOT NULL,
  f_keyword TEXT NOT NULL,
  f_action VARCHAR(64) NOT NULL,
  f_value TEXT NOT NULL,
  f_enabled BOOLEAN NOT NULL,
  INDEX(f_at),
  INDEX(f_enabled,f_channel)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS runs (
  seq BIGINT UNSIGNED AUTO_INCREMENT UNIQUE,
  f_rev BIGINT UNSIGNED NOT NULL,
  f_id VARCHAR(64) NOT NULL PRIMARY KEY,
  f_at BIGINT NOT NULL,
  f_flow VARCHAR(64) NOT NULL,
  f_chat VARCHAR(64) NOT NULL,
  f_contact VARCHAR(64) NOT NULL,
  f_result TEXT NOT NULL,
  INDEX(f_at),
  INDEX(f_flow,f_at),
  FOREIGN KEY(f_flow) REFERENCES flows(f_id),
  FOREIGN KEY(f_chat) REFERENCES chats(f_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS items (
  seq BIGINT UNSIGNED AUTO_INCREMENT UNIQUE,
  f_rev BIGINT UNSIGNED NOT NULL,
  f_id VARCHAR(64) NOT NULL PRIMARY KEY,
  f_at BIGINT NOT NULL,
  f_kind VARCHAR(64) NOT NULL,
  f_name VARCHAR(254) NOT NULL,
  f_owner VARCHAR(64) NOT NULL,
  f_enabled BOOLEAN NOT NULL,
  f_fields JSON NOT NULL,
  INDEX(f_at),
  related_contact VARCHAR(64) AS (f_fields->>'$.Contact') STORED,
  related_chat VARCHAR(64) AS (f_fields->>'$.Chat') STORED,
  order_no VARCHAR(180) AS (IF(f_kind='order',f_name,NULL)) STORED UNIQUE,
  INDEX(f_kind,related_contact),
  INDEX(f_kind,related_chat)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS events (
  seq BIGINT UNSIGNED AUTO_INCREMENT UNIQUE,
  f_rev BIGINT UNSIGNED NOT NULL,
  f_id VARCHAR(64) NOT NULL PRIMARY KEY,
  f_at BIGINT NOT NULL,
  f_actor VARCHAR(64) NOT NULL,
  f_kind VARCHAR(64) NOT NULL,
  f_text TEXT NOT NULL,
  INDEX(f_at),
  INDEX(f_kind,f_at),
  INDEX(f_actor,f_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS credentials (
 member_id VARCHAR(64) PRIMARY KEY, digest VARBINARY(120) NOT NULL, generation INT NOT NULL DEFAULT 1,
 FOREIGN KEY(member_id) REFERENCES members(f_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS contact_tags (
 contact_id VARCHAR(64) NOT NULL, label VARCHAR(128) NOT NULL, PRIMARY KEY(contact_id,label), INDEX(label,contact_id),
 FOREIGN KEY(contact_id) REFERENCES contacts(f_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS guest_sessions (
 token BINARY(32) PRIMARY KEY, contact_id VARCHAR(64) NOT NULL, expires BIGINT NOT NULL, opted BOOLEAN NOT NULL DEFAULT FALSE, INDEX(expires), INDEX(contact_id,expires),
 FOREIGN KEY(contact_id) REFERENCES contacts(f_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS receipts (
 actor VARCHAR(128) NOT NULL, nonce VARCHAR(128) NOT NULL, fingerprint BINARY(32) NOT NULL, result JSON NOT NULL, created BIGINT NOT NULL,
 PRIMARY KEY(actor,nonce), INDEX(created)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS jobs (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, kind VARCHAR(32) NOT NULL, ref VARCHAR(64) NOT NULL,
 dedup VARCHAR(200) NOT NULL UNIQUE, available BIGINT NOT NULL, attempts INT NOT NULL DEFAULT 0,
 state VARCHAR(20) NOT NULL DEFAULT 'pending', detail VARCHAR(220) NOT NULL DEFAULT '', INDEX(state,available), INDEX(ref)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS dispatch (
 msg VARCHAR(64) PRIMARY KEY, delivery VARCHAR(64) NULL, provider_id VARCHAR(254), status VARCHAR(32) NOT NULL, updated BIGINT NOT NULL, INDEX(provider_id), INDEX(delivery),
 FOREIGN KEY(msg) REFERENCES messages(f_id), FOREIGN KEY(delivery) REFERENCES deliveries(f_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS subscriptions (
 contact_id VARCHAR(64) PRIMARY KEY, agreed_at BIGINT NOT NULL, source VARCHAR(128) NOT NULL, revoked_at BIGINT NOT NULL DEFAULT 0,
 FOREIGN KEY(contact_id) REFERENCES contacts(f_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS identities (
 contact_id VARCHAR(64) PRIMARY KEY, channel_id VARCHAR(64) NOT NULL, remote_id VARCHAR(254) COLLATE utf8mb4_bin NOT NULL, last_in BIGINT NOT NULL, replies INT NOT NULL DEFAULT 0,
 UNIQUE(channel_id,remote_id), FOREIGN KEY(contact_id) REFERENCES contacts(f_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS cursors (account VARCHAR(64) PRIMARY KEY, position_value TEXT NOT NULL, hint TEXT NOT NULL) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS provider_accounts (channel_id VARCHAR(64) PRIMARY KEY,remote VARCHAR(240) NOT NULL UNIQUE) ENGINE=InnoDB;
