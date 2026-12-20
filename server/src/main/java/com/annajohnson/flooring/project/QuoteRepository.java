package com.annajohnson.flooring.project;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.stereotype.Repository;

/** SQL for the Quote and QuoteItem tables. */
@Repository
public class QuoteRepository {

	private static final String COLUMNS = """
			quote_id, version, status, message, DATE_FORMAT(valid_until, '%Y-%m-%d') AS valid_until, tax_rate, subtotal,
			tax, total, response_message, responded_at, created_at""";

	private final JdbcClient jdbc;

	public QuoteRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	/**
	 * Saves a quote as the request's next version and marks any open quote (sent or countered) as replaced.
	 * Returns the new quote's id. Call inside a transaction.
	 */
	public long insert(long requestId, NewQuote quote) {
		jdbc.sql("UPDATE Quote SET status = 'replaced' WHERE request_id = ? AND status IN ('sent', 'countered')")
			.param(requestId)
			.update();
		int version = jdbc.sql("SELECT COALESCE(MAX(version), 0) + 1 FROM Quote WHERE request_id = ?")
			.param(requestId)
			.query(Integer.class)
			.single();
		KeyHolder keys = new GeneratedKeyHolder();
		jdbc.sql("""
				INSERT INTO Quote (request_id, version, message, valid_until, tax_rate, subtotal, tax, total)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?)""")
			.params(requestId, version, quote.message(), quote.validUntil(), quote.taxRate(), quote.subtotal(),
					quote.tax(), quote.total())
			.update(keys);
		long quoteId = keys.getKey().longValue();
		int position = 0;
		for (QuoteItem item : quote.items()) {
			jdbc.sql("""
					INSERT INTO QuoteItem (quote_id, position, kind, description, quantity, unit, unit_price, amount)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?)""")
				.params(quoteId, ++position, item.kind(), item.description(), item.quantity(), item.unit(),
						item.unitPrice(), item.amount())
				.update();
		}
		return quoteId;
	}

	/** Every quote for a request, newest first, with its items. */
	public List<Quote> findByRequest(long requestId) {
		List<Quote> quotes = jdbc.sql("SELECT " + COLUMNS + " FROM Quote WHERE request_id = ? ORDER BY version DESC")
			.param(requestId)
			.query((rs, n) -> map(rs, List.of()))
			.list();
		if (quotes.isEmpty()) {
			return quotes;
		}
		Map<Long, List<QuoteItem>> items = jdbc.sql("""
				SELECT quote_id, kind, description, quantity, unit, unit_price, amount
				FROM QuoteItem WHERE quote_id IN (:ids) ORDER BY position""")
			.param("ids", quotes.stream().map(Quote::id).toList())
			.query((rs, n) -> Map.entry(rs.getLong("quote_id"),
					new QuoteItem(rs.getString("kind"), rs.getString("description"), rs.getBigDecimal("quantity"),
							rs.getString("unit"), rs.getBigDecimal("unit_price"), rs.getBigDecimal("amount"))))
			.list()
			.stream()
			.collect(Collectors.groupingBy(Map.Entry::getKey,
					Collectors.mapping(Map.Entry::getValue, Collectors.toList())));
		return quotes.stream()
			.map(q -> new Quote(q.id(), q.version(), q.status(), q.message(), q.validUntil(), q.taxRate(), q.subtotal(),
					q.tax(), q.total(), q.responseMessage(), q.respondedAt(), q.createdAt(),
					items.getOrDefault(q.id(), List.of())))
			.toList();
	}

	/** The request's open quote (waiting for the client's answer), if there is one. */
	public Optional<Quote> findSent(long requestId) {
		return jdbc.sql("SELECT " + COLUMNS + " FROM Quote WHERE request_id = ? AND status = 'sent'")
			.param(requestId)
			.query((rs, n) -> map(rs, List.of()))
			.optional();
	}

	/** Records the client's answer: accepted, declined or countered, with their message. */
	public void respond(long quoteId, String status, String message) {
		jdbc.sql("UPDATE Quote SET status = ?, response_message = ?, responded_at = CURRENT_TIMESTAMP WHERE quote_id = ?")
			.params(status, message, quoteId)
			.update();
	}

	/** Marks the request's open quote (sent or countered) as withdrawn, when the request is closed. */
	public void withdrawOpen(long requestId) {
		jdbc.sql("UPDATE Quote SET status = 'withdrawn' WHERE request_id = ? AND status IN ('sent', 'countered')")
			.param(requestId)
			.update();
	}

	/** Quotes waiting for a client's answer (the dashboard's "open quotes"). */
	public int countSent() {
		return jdbc.sql("SELECT COUNT(*) FROM Quote WHERE status = 'sent'").query(Integer.class).single();
	}

	private static Quote map(ResultSet rs, List<QuoteItem> items) throws SQLException {
		Timestamp responded = rs.getTimestamp("responded_at");
		return new Quote(rs.getLong("quote_id"), rs.getInt("version"), rs.getString("status"), rs.getString("message"),
				rs.getString("valid_until"), rs.getBigDecimal("tax_rate"), rs.getBigDecimal("subtotal"),
				rs.getBigDecimal("tax"), rs.getBigDecimal("total"), rs.getString("response_message"),
				responded == null ? null : responded.toInstant(), rs.getTimestamp("created_at").toInstant(), items);
	}
}
