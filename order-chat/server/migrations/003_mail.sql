CREATE TABLE IF NOT EXISTS mail_received (fingerprint BINARY(32) PRIMARY KEY, record_id CHAR(32) NOT NULL, FOREIGN KEY(record_id) REFERENCES records(f_id)) ENGINE=InnoDB;
