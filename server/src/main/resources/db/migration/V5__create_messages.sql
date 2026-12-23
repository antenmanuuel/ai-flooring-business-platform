-- V5: conversations. Messages between a client and Anna on a project, and messages visitors send from the
-- website's contact form (no account needed).

-- One message on a project's thread. read_at is set when the other side opens the project.
CREATE TABLE RequestMessage (
  message_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  request_id INT UNSIGNED NOT NULL,
  author     ENUM('client', 'admin') NOT NULL,
  body       TEXT         NOT NULL,
  created_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  read_at    TIMESTAMP    NULL,
  CONSTRAINT fk_message_request FOREIGN KEY (request_id) REFERENCES Request (request_id),
  INDEX idx_message_request (request_id, created_at)
);

-- A message from the contact form. Anna marks it handled once she has answered (by phone or email).
CREATE TABLE ContactMessage (
  message_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name       VARCHAR(100) NOT NULL,
  email      VARCHAR(255) NOT NULL,
  phone      VARCHAR(20)  NULL,
  body       TEXT         NOT NULL,
  created_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  handled_at TIMESTAMP    NULL
);
