package com.annajohnson.flooring.project;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

/**
 * A bill for an order (shown as INV-5001). {@code status} follows from the payments: unpaid, partial or paid, or
 * void. {@code overdue} is true when money is still owed after the due date (yyyy-mm-dd text).
 */
public record Invoice(long id, long orderId, long requestId, BigDecimal amount, String dueDate, BigDecimal paid,
		BigDecimal balance, String status, boolean overdue, Instant createdAt, Long clientId, String clientName,
		List<Payment> payments) {
}
