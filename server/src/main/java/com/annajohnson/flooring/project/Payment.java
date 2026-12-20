package com.annajohnson.flooring.project;

import java.math.BigDecimal;
import java.time.Instant;

/** Money Anna recorded against an invoice. {@code method}: cash, check, card, bank_transfer or other. */
public record Payment(long id, BigDecimal amount, String method, String paidOn, String note, Instant createdAt) {
}
