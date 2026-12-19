-- MySQL 8.4. Run in an empty database. The Go service also creates these tables.
CREATE TABLE IF NOT EXISTS `crm_campaigns` (
  `id` varchar(48) NOT NULL,
  `seq` bigint NOT NULL,
  `doc` json NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_seq` (`seq`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `crm_channels` (
  `id` varchar(48) NOT NULL,
  `seq` bigint NOT NULL,
  `doc` json NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_seq` (`seq`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `crm_chats` (
  `id` varchar(48) NOT NULL,
  `seq` bigint NOT NULL,
  `doc` json NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_seq` (`seq`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `crm_contacts` (
  `id` varchar(48) NOT NULL,
  `seq` bigint NOT NULL,
  `doc` json NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_seq` (`seq`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `crm_deliveries` (
  `id` varchar(48) NOT NULL,
  `seq` bigint NOT NULL,
  `doc` json NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_seq` (`seq`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `crm_events` (
  `id` varchar(48) NOT NULL,
  `seq` bigint NOT NULL,
  `doc` json NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_seq` (`seq`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `crm_flows` (
  `id` varchar(48) NOT NULL,
  `seq` bigint NOT NULL,
  `doc` json NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_seq` (`seq`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `crm_items` (
  `id` varchar(48) NOT NULL,
  `seq` bigint NOT NULL,
  `doc` json NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_seq` (`seq`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `crm_members` (
  `id` varchar(48) NOT NULL,
  `seq` bigint NOT NULL,
  `doc` json NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_seq` (`seq`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `crm_messages` (
  `id` varchar(48) NOT NULL,
  `seq` bigint NOT NULL,
  `doc` json NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_seq` (`seq`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `crm_runs` (
  `id` varchar(48) NOT NULL,
  `seq` bigint NOT NULL,
  `doc` json NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_seq` (`seq`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `workspace` (
  `id` smallint NOT NULL,
  `version` bigint NOT NULL,
  `meta` json NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

