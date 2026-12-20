package com.annajohnson.flooring.project;

import java.math.BigDecimal;
import java.time.Instant;

/**
 * The job created when a client accepts a quote (shown as O-3001). {@code status}: unscheduled, scheduled,
 * in_progress, completed or canceled. {@code installDate} is plain yyyy-mm-dd text. {@code notes} are Anna's own and
 * are left out (null) for the client. The client fields are filled in for Anna's Orders page.
 */
public record WorkOrder(long id, long requestId, String status, String installDate, String notes, BigDecimal total,
		Instant createdAt, Instant completedAt, Long clientId, String clientName, String serviceAddress,
		Long invoiceId) {

	public WorkOrder withoutNotes() {
		return new WorkOrder(id, requestId, status, installDate, null, total, createdAt, completedAt, clientId,
				clientName, serviceAddress, invoiceId);
	}
}
