package com.annajohnson.flooring.project;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/**
 * The numbers on Anna's Reports page, over the last {@code months} months (counting this one). Money comes from
 * invoices (billed) and payments (received); "outstanding" is everything still owed on open invoices, whenever billed.
 */
@Repository
public class ReportRepository {

	public record Totals(int requests, int quotesSent, int accepted, int declined, Integer acceptanceRate,
			BigDecimal averageAcceptedQuote, BigDecimal invoiced, BigDecimal received, BigDecimal outstanding) {
	}

	public record Month(String month, int requests, BigDecimal invoiced, BigDecimal received) {
	}

	public record ProductUse(String name, int rooms, BigDecimal area) {
	}

	public record Report(String from, String to, Totals totals, List<Month> monthly, List<ProductUse> topProducts,
			Map<String, Integer> ordersByStatus) {
	}

	private final JdbcClient jdbc;

	public ReportRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	public Report build(int months, LocalDate today) {
		YearMonth last = YearMonth.from(today);
		YearMonth first = last.minusMonths(months - 1L);
		LocalDate from = first.atDay(1);
		LocalDate to = last.plusMonths(1).atDay(1); // exclusive

		int requests = count("SELECT COUNT(*) FROM Request WHERE created_at >= ? AND created_at < ?", from, to);
		// A request counts once however many revised quotes it got.
		int quoted = count("SELECT COUNT(DISTINCT request_id) FROM Quote WHERE created_at >= ? AND created_at < ?", from,
				to);
		String answered = "SELECT COUNT(*) FROM Quote WHERE status = ? AND responded_at >= ? AND responded_at < ?";
		int accepted = count(answered, "accepted", from, to);
		int declined = count(answered, "declined", from, to);
		Integer rate = accepted + declined == 0 ? null : Math.round(100f * accepted / (accepted + declined));
		BigDecimal average = value(
				"SELECT AVG(total) FROM Quote WHERE status = 'accepted' AND responded_at >= ? AND responded_at < ?", from,
				to);
		if (average != null) {
			average = average.setScale(2, RoundingMode.HALF_UP);
		}
		BigDecimal invoiced = sum(
				"SELECT SUM(amount) FROM Invoice WHERE voided_at IS NULL AND created_at >= ? AND created_at < ?", from, to);
		BigDecimal received = sum("SELECT SUM(amount) FROM Payment WHERE paid_on >= ? AND paid_on < ?", from, to);
		BigDecimal outstanding = sum("""
				SELECT SUM(i.amount - (SELECT COALESCE(SUM(p.amount), 0) FROM Payment p WHERE p.invoice_id = i.invoice_id))
				FROM Invoice i WHERE i.voided_at IS NULL""");
		Totals totals = new Totals(requests, quoted, accepted, declined, rate, average, invoiced, received,
				outstanding.max(BigDecimal.ZERO));

		return new Report(from.toString(), to.minusDays(1).toString(), totals, monthly(first, last, from, to),
				topProducts(from, to), ordersByStatus());
	}

	/** Every month in the range, including ones with nothing in them. */
	private List<Month> monthly(YearMonth first, YearMonth last, LocalDate from, LocalDate to) {
		Map<String, BigDecimal> requests = byMonth("""
				SELECT DATE_FORMAT(created_at, '%Y-%m') AS m, COUNT(*) AS v
				FROM Request WHERE created_at >= ? AND created_at < ? GROUP BY m""", from, to);
		Map<String, BigDecimal> invoiced = byMonth("""
				SELECT DATE_FORMAT(created_at, '%Y-%m') AS m, SUM(amount) AS v
				FROM Invoice WHERE voided_at IS NULL AND created_at >= ? AND created_at < ? GROUP BY m""", from, to);
		Map<String, BigDecimal> received = byMonth("""
				SELECT DATE_FORMAT(paid_on, '%Y-%m') AS m, SUM(amount) AS v
				FROM Payment WHERE paid_on >= ? AND paid_on < ? GROUP BY m""", from, to);
		List<Month> months = new ArrayList<>();
		for (YearMonth m = first; !m.isAfter(last); m = m.plusMonths(1)) {
			String key = m.toString();
			months.add(new Month(key, requests.getOrDefault(key, BigDecimal.ZERO).intValue(),
					invoiced.getOrDefault(key, BigDecimal.ZERO),
					received.getOrDefault(key, BigDecimal.ZERO)));
		}
		return months;
	}

	/** The 5 products asked for most, by area, in requests sent in the range. */
	private List<ProductUse> topProducts(LocalDate from, LocalDate to) {
		return jdbc.sql("""
				SELECT p.name, COUNT(*) AS rooms, SUM(rr.area_sqft) AS area
				FROM RequestRoom rr
				JOIN Request r ON r.request_id = rr.request_id
				JOIN Product p ON p.product_id = rr.product_id
				WHERE r.created_at >= ? AND r.created_at < ?
				GROUP BY p.product_id, p.name
				ORDER BY area DESC, rooms DESC
				LIMIT 5""")
			.params(from, to)
			.query((rs, n) -> new ProductUse(rs.getString("name"), rs.getInt("rooms"), rs.getBigDecimal("area")))
			.list();
	}

	/** How many orders are in each status right now (every status listed, even at 0). */
	private Map<String, Integer> ordersByStatus() {
		Map<String, Integer> counts = new LinkedHashMap<>();
		for (String status : List.of("unscheduled", "scheduled", "in_progress", "completed", "canceled")) {
			counts.put(status, 0);
		}
		jdbc.sql("SELECT status, COUNT(*) AS n FROM WorkOrder GROUP BY status")
			.query((rs, n) -> Map.entry(rs.getString("status"), rs.getInt("n")))
			.list()
			.forEach(e -> counts.put(e.getKey(), e.getValue()));
		return counts;
	}

	private int count(String sql, Object... params) {
		return jdbc.sql(sql).params(params).query(Integer.class).single();
	}

	private BigDecimal sum(String sql, Object... params) {
		BigDecimal sum = value(sql, params);
		return sum == null ? BigDecimal.ZERO.setScale(2) : sum;
	}

	/** One value that may be NULL (SUM or AVG over no rows). */
	private BigDecimal value(String sql, Object... params) {
		List<BigDecimal> rows = jdbc.sql(sql).params(params).query(BigDecimal.class).list();
		return rows.isEmpty() ? null : rows.get(0);
	}

	private Map<String, BigDecimal> byMonth(String sql, LocalDate from, LocalDate to) {
		Map<String, BigDecimal> values = new LinkedHashMap<>();
		jdbc.sql(sql)
			.params(from, to)
			.query((rs, n) -> Map.entry(rs.getString("m"), rs.getBigDecimal("v")))
			.list()
			.forEach(e -> values.put(e.getKey(), e.getValue()));
		return values;
	}
}
