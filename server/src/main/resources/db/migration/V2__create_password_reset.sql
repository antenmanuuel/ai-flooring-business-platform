-- V2: "Forgot password?" links. Each row is one emailed reset link. Only a SHA-256 hash of the link's
-- token is stored, so someone who reads this table can't use the links. A link works once, for 30 minutes;
-- asking for a new one replaces the old ones.
CREATE TABLE PasswordReset (
  token_hash CHAR(64)     NOT NULL PRIMARY KEY,  -- hex SHA-256 of the token in the link
  client_id  INT UNSIGNED NOT NULL,
  expires_at TIMESTAMP    NOT NULL,
  created_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- Deleting a client deletes their reset links.
  CONSTRAINT fk_reset_client FOREIGN KEY (client_id) REFERENCES Client (client_id) ON DELETE CASCADE
);
