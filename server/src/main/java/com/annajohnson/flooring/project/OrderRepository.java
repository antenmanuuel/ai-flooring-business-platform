package com.annajohnson.flooring.project;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.stereotype.Repository;

/** SQL for the WorkOrder table (the jobs created when clients accept quotes). */
@Repository
public class OrderRepository {

	// An order with its quote's total, its client, and its open invoice (if any).
	private static final String SELECT = """
			SELECT o.order_id, o.request_id, o.status, DATE_FORMAT(o.install_date, '%Y-%m-%d') AS install_date, o.notes,
			       q.total, o.created_at, o.completed_at, c.client_id,
			       CONCAT(c.first_name, ' ', c.last_name) AS client_name, r.service_address,
			       (SELECT i.invoice_id FROM Invoice i WHERE i.order_id = o.order_id AND i.voided_at IS NULL
			        ORDER BY i.invoice_id DESC LIMIT 1) AS invoice_id
			FROM WorkOrder o
			JOIN Quote q ON q.quote_id = o.quote_id
			JOIN Request r ON r.request_id = o.request_id
			JOIN Client c ON c.client_id = r.client_id
			""";

	private final JdbcClient jdbc;

	public OrderRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	/** Creates the order for an accepted quote. Returns its number. */
	public long insert(long requestId, long quoteId) {
		KeyHolder keys = new GeneratedKeyHolder();
		jdbc.sql("INSERT INTO WorkOrder (request_id, quote_id) VALUES (?, ?)").params(requestId, quoteId).update(keys);
		return keys.getKey().longValue();
	}

	/** Every order: open ones first (soonest installation first), then completed and canceled, newest first. */
	public List<WorkOrder> findAll() {
		return jdbc.sql(SELECT + """
				ORDER BY o.status IN ('completed', 'canceled'), o.install_date IS NULL, o.install_date,
				         o.created_at DESC""")
			.query(OrderRepository::map)
			.list();
	}

	public Optional<WorkOrder> findById(long orderId) {
		return jdbc.sql(SELECT + "WHERE o.order_id = ?").param(orderId).query(OrderRepository::map).optional();
	}

	public Optional<WorkOrder> findByRequest(long requestId) {
		return jdbc.sql(SELECT + "WHERE o.request_id = ?").param(requestId).query(OrderRepository::map).optional();
	}

	/** Saves the status, installation date and notes; completed_at follows the status. */
	public void update(long orderId, String status, LocalDate installDate, String notes) {
		jdbc.sql("""
				UPDATE WorkOrder
				SET status = ?, install_date = ?, notes = ?,
				    completed_at = CASE WHEN ? = 'completed' THEN COALESCE(completed_at, CURRENT_TIMESTAMP) END
				WHERE order_id = ?""")
			.params(status, installDate, notes, status, orderId)
			.update();
	}

	/** Orders not yet completed or canceled (the dashboard's "active orders"). */
	public int countActive() {
		return jdbc.sql("SELECT COUNT(*) FROM WorkOrder WHERE status IN ('unscheduled', 'scheduled', 'in_progress')")
			.query(Integer.class)
			.single();
	}

	private static WorkOrder map(ResultSet rs, int n) throws SQLException {
		Timestamp completed = rs.getTimestamp("completed_at");
		// wasNull() reports on the column read just before it, so it has to come straight after getLong.
		long invoiceIdValue = rs.getLong("invoice_id");
		Long invoiceId = rs.wasNull() ? null : invoiceIdValue;
		return new WorkOrder(rs.getLong("order_id"), rs.getLong("request_id"), rs.getString("status"),
				rs.getString("install_date"), rs.getString("notes"), rs.getBigDecimal("total"),
				rs.getTimestamp("created_at").toInstant(), completed == null ? null : completed.toInstant(),
				rs.getLong("client_id"), rs.getString("client_name"), rs.getString("service_address"), invoiceId);
	}
}
