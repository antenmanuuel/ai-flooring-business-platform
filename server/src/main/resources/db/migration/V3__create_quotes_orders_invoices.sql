-- V3: the rest of a project's life after the quote request.
--   Request -> Quote (Anna's itemized price; revised quotes replace older ones) -> the client accepts, declines or
--   asks for changes -> WorkOrder (the job: installation date and progress) -> Invoice -> Payments Anna records.
-- Request.status keeps summarizing where a project is: pending, quoted, countered, accepted, rejected or canceled.

-- An itemized quote for a request. Each new quote gets the next version number and replaces the open one.
CREATE TABLE Quote (
  quote_id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  request_id       INT UNSIGNED  NOT NULL,
  version          INT UNSIGNED  NOT NULL,
  -- sent: waiting for the client; accepted / declined / countered: their answer; replaced: a newer version was sent;
  -- withdrawn: the request was canceled or declined while this quote was open.
  status           ENUM('sent', 'accepted', 'declined', 'countered', 'replaced', 'withdrawn') NOT NULL DEFAULT 'sent',
  message          TEXT          NULL,          -- Anna's note to the client
  valid_until      DATE          NULL,          -- after this the client can't accept it
  tax_rate         DECIMAL(5,3)  NOT NULL DEFAULT 0,  -- percent, e.g. 6.000
  subtotal         DECIMAL(10,2) NOT NULL,
  tax              DECIMAL(10,2) NOT NULL,
  total            DECIMAL(10,2) NOT NULL,
  response_message TEXT          NULL,          -- the client's reason or requested changes
  responded_at     TIMESTAMP     NULL,
  created_at       TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_quote_request FOREIGN KEY (request_id) REFERENCES Request (request_id),
  CONSTRAINT uq_quote_version UNIQUE (request_id, version),
  CONSTRAINT chk_quote_amounts CHECK (subtotal >= 0 AND tax >= 0 AND total >= 0 AND tax_rate >= 0)
);

-- The lines of a quote, in order.
CREATE TABLE QuoteItem (
  item_id     INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  quote_id    INT UNSIGNED  NOT NULL,
  position    INT UNSIGNED  NOT NULL,
  kind        ENUM('material', 'labor', 'removal', 'other') NOT NULL,
  description VARCHAR(255)  NOT NULL,
  quantity    DECIMAL(10,2) NOT NULL,
  unit        VARCHAR(20)   NOT NULL,           -- sq ft, box, hour, room, item...
  unit_price  DECIMAL(10,2) NOT NULL,
  amount      DECIMAL(10,2) NOT NULL,           -- quantity x unit_price, rounded to cents
  CONSTRAINT fk_item_quote FOREIGN KEY (quote_id) REFERENCES Quote (quote_id) ON DELETE CASCADE,
  CONSTRAINT chk_item_amounts CHECK (quantity > 0 AND unit_price >= 0 AND amount >= 0)
);

-- The job, created when the client accepts a quote. Numbers start at 3001 (shown as O-3001).
-- ("Order" is a reserved word in SQL, hence WorkOrder.)
CREATE TABLE WorkOrder (
  order_id     INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  request_id   INT UNSIGNED NOT NULL,
  quote_id     INT UNSIGNED NOT NULL,
  status       ENUM('unscheduled', 'scheduled', 'in_progress', 'completed', 'canceled') NOT NULL DEFAULT 'unscheduled',
  install_date DATE         NULL,
  notes        TEXT         NULL,               -- Anna's own notes
  created_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TIMESTAMP    NULL,
  CONSTRAINT fk_order_request FOREIGN KEY (request_id) REFERENCES Request (request_id),
  CONSTRAINT fk_order_quote FOREIGN KEY (quote_id) REFERENCES Quote (quote_id),
  CONSTRAINT uq_order_request UNIQUE (request_id)
) AUTO_INCREMENT = 3001;

-- A bill for an order. Numbers start at 5001 (INV-5001). Paid / partly paid / unpaid follow from its payments;
-- only voiding is stored. An order has at most one open (not void) invoice, checked by the server.
CREATE TABLE Invoice (
  invoice_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id   INT UNSIGNED  NOT NULL,
  amount     DECIMAL(10,2) NOT NULL,
  due_date   DATE          NULL,
  voided_at  TIMESTAMP     NULL,
  created_at TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_invoice_order FOREIGN KEY (order_id) REFERENCES WorkOrder (order_id),
  CONSTRAINT chk_invoice_amount CHECK (amount >= 0)
) AUTO_INCREMENT = 5001;

-- Money Anna received against an invoice (no online payments: she records what came in).
CREATE TABLE Payment (
  payment_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  invoice_id INT UNSIGNED  NOT NULL,
  amount     DECIMAL(10,2) NOT NULL,
  method     ENUM('cash', 'check', 'card', 'bank_transfer', 'other') NOT NULL,
  paid_on    DATE          NOT NULL,
  note       VARCHAR(255)  NULL,
  created_at TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_payment_invoice FOREIGN KEY (invoice_id) REFERENCES Invoice (invoice_id),
  CONSTRAINT chk_payment_amount CHECK (amount > 0)
);
