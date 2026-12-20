CREATE TABLE notifications (
    id CHAR(36) NOT NULL PRIMARY KEY,
    recipient_id CHAR(36) NOT NULL,
    actor_id CHAR(36) NULL,
    request_id CHAR(36) NULL,
    kind VARCHAR(24) NOT NULL,
    title VARCHAR(160) NOT NULL,
    body TEXT NOT NULL,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_notification_recipient FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_notification_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT fk_notification_request FOREIGN KEY (request_id) REFERENCES pickup_requests(id) ON DELETE CASCADE,
    INDEX ix_notifications_recipient_read_created (recipient_id, is_read, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
