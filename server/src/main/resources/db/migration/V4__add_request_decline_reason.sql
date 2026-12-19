-- V4: why Anna declined a request (shown to the client), when she does.
ALTER TABLE Request ADD COLUMN decline_reason VARCHAR(1000) NULL;
