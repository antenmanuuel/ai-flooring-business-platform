package com.annajohnson.flooring.project;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

/**
 * An itemized quote for a request. {@code status}: sent (waiting for the client), accepted, declined, countered
 * (the client asked for changes), replaced (a newer version was sent) or withdrawn. Dates are plain yyyy-mm-dd text.
 */
public record Quote(long id, int version, String status, String message, String validUntil, BigDecimal taxRate,
		BigDecimal subtotal, BigDecimal tax, BigDecimal total, String responseMessage, Instant respondedAt,
		Instant createdAt, List<QuoteItem> items) {
}
