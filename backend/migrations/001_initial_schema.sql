CREATE TABLE users (
    id CHAR(36) NOT NULL PRIMARY KEY,
    full_name VARCHAR(120) NOT NULL,
    phone VARCHAR(32) NOT NULL UNIQUE,
    email VARCHAR(254) NULL UNIQUE,
    role VARCHAR(20) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    approval_status VARCHAR(20) NOT NULL DEFAULT 'pending',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    division VARCHAR(32) NULL,
    zone VARCHAR(120) NULL,
    cooperative_name VARCHAR(160) NULL,
    vehicle_type VARCHAR(80) NULL,
    organization_name VARCHAR(160) NULL,
    job_title VARCHAR(120) NULL,
    access_reason TEXT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT ck_users_role CHECK (role IN ('resident', 'collector', 'organization', 'admin')),
    CONSTRAINT ck_users_approval_status CHECK (approval_status IN ('pending', 'approved', 'rejected'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE pickup_requests (
    id CHAR(36) NOT NULL PRIMARY KEY,
    resident_id CHAR(36) NOT NULL,
    collector_id CHAR(36) NULL,
    waste_category VARCHAR(20) NOT NULL,
    classification_source VARCHAR(20) NOT NULL DEFAULT 'manual',
    confidence FLOAT NULL,
    model_version VARCHAR(80) NULL,
    photo_storage_key VARCHAR(512) NULL,
    address VARCHAR(255) NOT NULL,
    division VARCHAR(32) NOT NULL,
    zone VARCHAR(120) NULL,
    scheduled_at DATETIME NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    resident_note TEXT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_pickup_resident FOREIGN KEY (resident_id) REFERENCES users(id),
    CONSTRAINT fk_pickup_collector FOREIGN KEY (collector_id) REFERENCES users(id),
    CONSTRAINT ck_pickup_category CHECK (waste_category IN ('organic', 'plastic', 'paper', 'glass', 'metal', 'ewaste', 'mixed', 'textile')),
    CONSTRAINT ck_pickup_classification_source CHECK (classification_source IN ('manual', 'demo', 'cnn')),
    CONSTRAINT ck_pickup_status CHECK (status IN ('pending', 'assigned', 'collected', 'issue', 'cancelled')),
    CONSTRAINT ck_pickup_confidence CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
    INDEX ix_pickup_status_created (status, created_at),
    INDEX ix_pickup_resident_created (resident_id, created_at),
    INDEX ix_pickup_collector_status (collector_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE pickup_status_events (
    id CHAR(36) NOT NULL PRIMARY KEY,
    request_id CHAR(36) NOT NULL,
    actor_id CHAR(36) NULL,
    from_status VARCHAR(20) NULL,
    to_status VARCHAR(20) NOT NULL,
    message TEXT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_status_event_request FOREIGN KEY (request_id) REFERENCES pickup_requests(id) ON DELETE CASCADE,
    CONSTRAINT fk_status_event_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL,
    INDEX ix_pickup_status_events_request_created (request_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE pickup_messages (
    id CHAR(36) NOT NULL PRIMARY KEY,
    request_id CHAR(36) NOT NULL,
    sender_id CHAR(36) NOT NULL,
    body TEXT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_message_request FOREIGN KEY (request_id) REFERENCES pickup_requests(id) ON DELETE CASCADE,
    CONSTRAINT fk_message_sender FOREIGN KEY (sender_id) REFERENCES users(id),
    INDEX ix_pickup_messages_request_created (request_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
