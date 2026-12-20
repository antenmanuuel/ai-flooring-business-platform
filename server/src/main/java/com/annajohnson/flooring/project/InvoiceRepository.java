package com.annajohnson.flooring.project;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.stereotype.Repository;

import com.annajohnson.flooring.BusinessTime;

/** SQL for the Invoice and Payment tables. What's paid and owed is worked out from the payments, never stored. */
@Repository
public class InvoiceRepository {

	private static final String SELECT = """
			SELECT i.invoice_id, i.order_id, o.request_id, i.amount, DATE_FORMAT(i.due_date, '%Y-%m-%d') AS due_date,
			       i.voided_at, i.created_at, c.client_id, CONCAT(c.first_name, ' ', c.last_name) AS client_name,
			       (SELECT COALESCE(SUM(p.amount), 0) FROM Payment p WHERE p.invoice_id = i.invoice_id) AS paid
			FROM Invoice i
			JOIN WorkOrder o ON o.order_id = i.order_id
			JOIN Request r ON r.request_id = o.request_id
			JOIN Client c ON c.client_id = r.client_id
			""";

	private final JdbcClient jdbc;
	private final BusinessTime businessTime;

	public InvoiceRepository(JdbcClient jdbc, BusinessTime businessTime) {
		this.jdbc = jdbc;
		this.businessTime = businessTime;
	}

	public long insert(long orderId, BigDecimal amount, LocalDate dueDate) {
		KeyHolder keys = new GeneratedKeyHolder();
		jdbc.sql("INSERT INTO Invoice (order_id, amount, due_date) VALUES (?, ?, ?)")
			.params(orderId, amount, dueDate)
			.update(keys);
		return keys.getKey().longValue();
	}

	/** Every invoice, newest first, without payments (the Bills list). */
	public List<Invoice> findAll() {
		LocalDate today = businessTime.today();
		return jdbc.sql(SELECT + "ORDER BY i.created_at DESC, i.invoice_id DESC")
			.query((rs, n) -> map(rs, today, List.of()))
			.list();
	}

	/** One invoice with its payments. */
	public Optional<Invoice> findById(long invoiceId) {
		LocalDate today = businessTime.today();
		return jdbc.sql(SELECT + "WHERE i.invoice_id = ?")
			.param(invoiceId)
			.query((rs, n) -> map(rs, today, List.of()))
			.optional()
			.map(this::withPayments);
	}

	/** The order's open (not void) invoice with its payments, if it has one. */
	public Optional<Invoice> findOpenForOrder(long orderId) {
		LocalDate today = businessTime.today();
		return jdbc.sql(SELECT + "WHERE i.order_id = ? AND i.voided_at IS NULL")
			.param(orderId)
			.query((rs, n) -> map(rs, today, List.of()))
			.optional()
			.map(this::withPayments);
	}

	public void addPayment(long invoiceId, BigDecimal amount, String method, LocalDate paidOn, String note) {
		jdbc.sql("INSERT INTO Payment (invoice_id, amount, method, paid_on, note) VALUES (?, ?, ?, ?, ?)")
			.params(invoiceId, amount, method, paidOn, note)
			.update();
	}

	/** Deletes one of the invoice's payments (a mistake). False if there's no such payment on it. */
	public boolean deletePayment(long invoiceId, long paymentId) {
		return jdbc.sql("DELETE FROM Payment WHERE payment_id = ? AND invoice_id = ?")
			.params(paymentId, invoiceId)
			.update() == 1;
	}

	public void voidInvoice(long invoiceId) {
		jdbc.sql("UPDATE Invoice SET voided_at = CURRENT_TIMESTAMP WHERE invoice_id = ?").param(invoiceId).update();
	}

	/** Open invoices with money still owed (the dashboard's "unpaid bills"). */
	public int countUnpaid() {
		return jdbc.sql("""
				SELECT COUNT(*) FROM Invoice i
				WHERE i.voided_at IS NULL
				  AND i.amount > (SELECT COALESCE(SUM(p.amount), 0) FROM Payment p WHERE p.invoice_id = i.invoice_id)""")
			.query(Integer.class)
			.single();
	}

	private Invoice withPayments(Invoice i) {
		List<Payment> payments = jdbc.sql("""
				SELECT payment_id, amount, method, DATE_FORMAT(paid_on, '%Y-%m-%d') AS paid_on, note, created_at
				FROM Payment WHERE invoice_id = ? ORDER BY paid_on, payment_id""")
			.param(i.id())
			.query((rs, n) -> new Payment(rs.getLong("payment_id"), rs.getBigDecimal("amount"), rs.getString("method"),
					rs.getString("paid_on"), rs.getString("note"), rs.getTimestamp("created_at").toInstant()))
			.list();
		return new Invoice(i.id(), i.orderId(), i.requestId(), i.amount(), i.dueDate(), i.paid(), i.balance(),
				i.status(), i.overdue(), i.createdAt(), i.clientId(), i.clientName(), payments);
	}

	private static Invoice map(ResultSet rs, LocalDate today, List<Payment> payments) throws SQLException {
		BigDecimal amount = rs.getBigDecimal("amount");
		BigDecimal paid = rs.getBigDecimal("paid");
		BigDecimal balance = amount.subtract(paid).max(BigDecimal.ZERO);
		boolean voided = rs.getTimestamp("voided_at") != null;
		String status = voided ? "void" : balance.signum() == 0 ? "paid" : paid.signum() > 0 ? "partial" : "unpaid";
		String due = rs.getString("due_date");
		boolean overdue = !voided && balance.signum() > 0 && due != null && LocalDate.parse(due).isBefore(today);
		return new Invoice(rs.getLong("invoice_id"), rs.getLong("order_id"), rs.getLong("request_id"), amount, due, paid,
				balance, status, overdue, rs.getTimestamp("created_at").toInstant(), rs.getLong("client_id"),
				rs.getString("client_name"), payments);
	}
}
