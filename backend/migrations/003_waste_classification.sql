ALTER TABLE pickup_requests
    ADD COLUMN predicted_label VARCHAR(80) NULL AFTER classification_source;

ALTER TABLE pickup_requests
    DROP CHECK ck_pickup_category,
    ADD CONSTRAINT ck_pickup_category
        CHECK (waste_category IN ('organic', 'plastic', 'paper', 'glass', 'metal', 'ewaste', 'mixed', 'textile'));
