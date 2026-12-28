package com.annajohnson.flooring.request;

import java.math.BigDecimal;
import java.time.Instant;

/**
 * One line in a list of a client's quote requests (their dashboard, and the admin client page), with where the
 * project stands: the total of the quote waiting for their answer, the order's status and installation date, and
 * what's still owed on its invoice. Those are null until the project gets that far; dates are yyyy-mm-dd text.
 * {@code unreadMessages}: Anna's messages the client hasn't seen.
 */
public record RequestSummary(long id, String status, Instant createdAt, int roomCount, BigDecimal totalArea,
		String roomNames, BigDecimal openQuoteTotal, String openQuoteValidUntil, Long orderId, String orderStatus, String installDate,
		Long invoiceId, BigDecimal balanceDue, String invoiceDueDate, int unreadMessages) {
}
