package com.annajohnson.flooring.request;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * Every SQL query on the Request, RequestRoom and RequestPhoto tables. A request's rooms and photos
 * are loaded with separate simple queries and joined here by request_id.
 */
@Repository
public class RequestRepository {

	// Columns of a request; preferred_date as plain text so it can't shift a day by time zone.
	private static final String REQUEST_COLUMNS = """
			r.request_id, r.service_address, DATE_FORMAT(r.preferred_date, '%Y-%m-%d') AS preferred_date,
			r.budget, r.notes, r.decline_reason, r.status, r.created_at""";

	private static final String ROOM_QUERY = """
			SELECT rr.room_id, rr.request_id, rr.name, rr.product_id, rr.length_ft, rr.width_ft, rr.area_sqft,
			       rr.current_flooring, rr.remove_existing, rr.pattern,
			       p.name AS product_name, p.unit_price, p.pricing_unit, p.coverage_per_box
			FROM RequestRoom rr
			JOIN Product p ON p.product_id = rr.product_id
			""";

	// One line per request: its rooms, the quote waiting for an answer, its order, and the open invoice's balance.
	private static final String SUMMARY_QUERY = """
			SELECT r.request_id, r.status, r.created_at, rooms.room_count, rooms.total_area, rooms.room_names,
			       (SELECT q.total FROM Quote q WHERE q.request_id = r.request_id AND q.status = 'sent') AS open_quote_total,
			       (SELECT DATE_FORMAT(q.valid_until, '%Y-%m-%d') FROM Quote q
			        WHERE q.request_id = r.request_id AND q.status = 'sent') AS open_quote_valid_until,
			       o.order_id, o.status AS order_status, DATE_FORMAT(o.install_date, '%Y-%m-%d') AS install_date,
			       i.invoice_id, i.amount - COALESCE(pay.paid, 0) AS balance_due,
			       DATE_FORMAT(i.due_date, '%Y-%m-%d') AS invoice_due_date,
			       (SELECT COUNT(*) FROM RequestMessage m
			        WHERE m.request_id = r.request_id AND m.author = 'admin' AND m.read_at IS NULL) AS unread_messages
			FROM Request r
			JOIN (SELECT request_id, COUNT(*) AS room_count, SUM(area_sqft) AS total_area,
			             GROUP_CONCAT(name ORDER BY room_id SEPARATOR ', ') AS room_names
			      FROM RequestRoom GROUP BY request_id) rooms ON rooms.request_id = r.request_id
			LEFT JOIN WorkOrder o ON o.request_id = r.request_id
			LEFT JOIN Invoice i ON i.order_id = o.order_id AND i.voided_at IS NULL
			LEFT JOIN (SELECT invoice_id, SUM(amount) AS paid FROM Payment GROUP BY invoice_id) pay
			       ON pay.invoice_id = i.invoice_id
			WHERE r.client_id = ?
			ORDER BY r.created_at DESC, r.request_id DESC""";

	private final JdbcClient jdbc;

	public RequestRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	/**
	 * Saves a request with its rooms and photo URLs in one transaction, so a request is never
	 * saved without its rooms. Returns the new request number.
	 */
	@Transactional
	public long insert(NewRequest request, List<String> photoUrls) {
		KeyHolder keys = new GeneratedKeyHolder();
		jdbc.sql("""
				INSERT INTO Request (client_id, service_address, preferred_date, budget, notes)
				VALUES (?, ?, ?, ?, ?)""")
			.params(request.clientId(), request.serviceAddress(), request.preferredDate(), request.budget(),
					request.notes())
			.update(keys);
		long requestId = keys.getKey().longValue();
		insertRooms(requestId, request.rooms());
		for (String url : photoUrls) {
			jdbc.sql("INSERT INTO RequestPhoto (request_id, image_url) VALUES (?, ?)").params(requestId, url).update();
		}
		return requestId;
	}

	private void insertRooms(long requestId, List<NewRequest.Room> rooms) {
		for (NewRequest.Room room : rooms) {
			jdbc.sql("""
					INSERT INTO RequestRoom
					  (request_id, name, product_id, length_ft, width_ft, area_sqft, current_flooring, remove_existing, pattern)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""")
				.params(requestId, room.name(), room.productId(), room.length(), room.width(), room.areaSqft(),
						room.currentFlooring(), room.removeExisting(), room.pattern())
				.update();
		}
	}

	/** A client's own requests, newest first. */
	public List<RequestSummary> findSummariesByClient(long clientId) {
		return jdbc.sql(SUMMARY_QUERY)
			.param(clientId)
			.query((rs, n) -> new RequestSummary(rs.getLong("request_id"), rs.getString("status"),
					rs.getTimestamp("created_at").toInstant(), rs.getInt("room_count"), rs.getBigDecimal("total_area"),
					rs.getString("room_names"), rs.getBigDecimal("open_quote_total"), rs.getString("open_quote_valid_until"), nullableLong(rs, "order_id"),
					rs.getString("order_status"), rs.getString("install_date"), nullableLong(rs, "invoice_id"),
					rs.getBigDecimal("balance_due"), rs.getString("invoice_due_date"), rs.getInt("unread_messages")))
			.list();
	}

	/**
	 * One of a client's own requests. "AND client_id = ?" means a client can't open someone else's
	 * request by changing the number.
	 */
	public Optional<RequestDetails> findForClient(long requestId, long clientId) {
		Optional<RequestRow> row = jdbc
			.sql("SELECT " + REQUEST_COLUMNS + " FROM Request r WHERE r.request_id = ? AND r.client_id = ?")
			.params(requestId, clientId)
			.query((rs, n) -> mapRequestRow(rs, null))
			.optional();
		return row.map(r -> r.withRooms(roomsOf(requestId), photosOf(requestId)));
	}

	private List<RequestRoom> roomsOf(long requestId) {
		return jdbc.sql(ROOM_QUERY + "WHERE rr.request_id = ? ORDER BY rr.room_id")
			.param(requestId)
			.query(RequestRepository::mapRoom)
			.list();
	}

	private List<String> photosOf(long requestId) {
		return jdbc.sql("SELECT image_url FROM RequestPhoto WHERE request_id = ? ORDER BY photo_id")
			.param(requestId)
			.query(String.class)
			.list();
	}

	/**
	 * Requests with their client, rooms and photos, newest first (admin): every request, or only the newest
	 * {@code limit}. Rooms and photos are loaded only for the requests returned.
	 */
	public List<RequestDetails> findAllWithClients(Integer limit) {
		List<RequestRow> requests = jdbc.sql("SELECT " + REQUEST_COLUMNS + """
				, c.client_id, c.first_name, c.last_name, c.email, c.phone
				FROM Request r
				JOIN Client c ON c.client_id = r.client_id
				ORDER BY r.created_at DESC, r.request_id DESC""" + (limit == null ? "" : " LIMIT " + limit))
			.query((rs, n) -> mapRequestRow(rs, new RequestClient(rs.getLong("client_id"), rs.getString("first_name"),
					rs.getString("last_name"), rs.getString("email"), rs.getString("phone"))))
			.list();
		if (requests.isEmpty()) {
			return List.of();
		}
		List<Long> ids = requests.stream().map(RequestRow::id).toList();
		Map<Long, List<RequestRoom>> rooms = jdbc.sql(ROOM_QUERY + "WHERE rr.request_id IN (:ids) ORDER BY rr.room_id")
			.param("ids", ids)
			.query((rs, n) -> Map.entry(rs.getLong("request_id"), mapRoom(rs, n)))
			.list()
			.stream()
			.collect(Collectors.groupingBy(Map.Entry::getKey,
					Collectors.mapping(Map.Entry::getValue, Collectors.toList())));
		Map<Long, List<String>> photos = jdbc
			.sql("SELECT request_id, image_url FROM RequestPhoto WHERE request_id IN (:ids) ORDER BY photo_id")
			.param("ids", ids)
			.query((rs, n) -> Map.entry(rs.getLong("request_id"), rs.getString("image_url")))
			.list()
			.stream()
			.collect(Collectors.groupingBy(Map.Entry::getKey,
					Collectors.mapping(Map.Entry::getValue, Collectors.toList())));

		return requests.stream()
			.map(r -> r.withRooms(rooms.getOrDefault(r.id(), List.of()), photos.getOrDefault(r.id(), List.of())))
			.toList();
	}

	/** One request with its client, rooms and photos (admin). */
	public Optional<RequestDetails> findWithClient(long requestId) {
		Optional<RequestRow> row = jdbc.sql("SELECT " + REQUEST_COLUMNS + """
				, c.client_id, c.first_name, c.last_name, c.email, c.phone
				FROM Request r
				JOIN Client c ON c.client_id = r.client_id
				WHERE r.request_id = ?""")
			.param(requestId)
			.query((rs, n) -> mapRequestRow(rs, new RequestClient(rs.getLong("client_id"), rs.getString("first_name"),
					rs.getString("last_name"), rs.getString("email"), rs.getString("phone"))))
			.optional();
		return row.map(r -> r.withRooms(roomsOf(requestId), photosOf(requestId)));
	}

	/**
	 * A request's status and client, with the row locked until the transaction ends, so two changes to the same
	 * request (say, two clicks on Accept) happen one after the other. Call inside a transaction.
	 */
	public Optional<RequestState> lockState(long requestId) {
		return jdbc.sql("""
				SELECT r.request_id, r.status, c.client_id, c.first_name, c.last_name, c.email
				FROM Request r JOIN Client c ON c.client_id = r.client_id
				WHERE r.request_id = ? FOR UPDATE""")
			.param(requestId)
			.query((rs, n) -> new RequestState(rs.getLong("request_id"), rs.getString("status"),
					rs.getLong("client_id"), rs.getString("first_name"), rs.getString("last_name"),
					rs.getString("email")))
			.optional();
	}

	public void setStatus(long requestId, String status) {
		jdbc.sql("UPDATE Request SET status = ? WHERE request_id = ?").params(status, requestId).update();
	}

	public void decline(long requestId, String reason) {
		jdbc.sql("UPDATE Request SET status = 'rejected', decline_reason = ? WHERE request_id = ?")
			.params(reason, requestId)
			.update();
	}

	/**
	 * Replaces a request's details, rooms and photos (the client can, while it waits for a first quote): photos
	 * not in {@code keptPhotos} are removed and {@code newPhotos} added. Returns the removed photo URLs, so their
	 * files can be deleted. Call inside a transaction.
	 */
	public List<String> replace(long requestId, NewRequest request, List<String> keptPhotos, List<String> newPhotos) {
		jdbc.sql("UPDATE Request SET service_address = ?, preferred_date = ?, budget = ?, notes = ? WHERE request_id = ?")
			.params(request.serviceAddress(), request.preferredDate(), request.budget(), request.notes(), requestId)
			.update();
		jdbc.sql("DELETE FROM RequestRoom WHERE request_id = ?").param(requestId).update();
		insertRooms(requestId, request.rooms());
		List<String> removed = photosOf(requestId).stream().filter(url -> !keptPhotos.contains(url)).toList();
		for (String url : removed) {
			jdbc.sql("DELETE FROM RequestPhoto WHERE request_id = ? AND image_url = ?").params(requestId, url).update();
		}
		for (String url : newPhotos) {
			jdbc.sql("INSERT INTO RequestPhoto (request_id, image_url) VALUES (?, ?)").params(requestId, url).update();
		}
		return removed;
	}

	/** A request's photo URLs, oldest first. */
	public List<String> findPhotos(long requestId) {
		return photosOf(requestId);
	}

	/** The client who sent the request a photo belongs to, if the photo exists. */
	public Optional<Long> findPhotoOwner(String imageUrl) {
		return jdbc.sql("""
				SELECT r.client_id
				FROM RequestPhoto rp
				JOIN Request r ON r.request_id = rp.request_id
				WHERE rp.image_url = ?""")
			.param(imageUrl)
			.query(Long.class)
			.optional();
	}

	/** Requests still waiting for the admin's first quote, oldest first. */
	public List<NewRequestNotice> findPending() {
		return jdbc.sql("""
				SELECT r.request_id, c.first_name, c.last_name
				FROM Request r
				JOIN Client c ON c.client_id = r.client_id
				WHERE r.status = 'pending'
				ORDER BY r.created_at""")
			.query((rs, n) -> new NewRequestNotice(rs.getLong("request_id"), rs.getString("first_name"),
					rs.getString("last_name")))
			.list();
	}

	/** A Request row (plus its client for the admin) before its rooms and photos are added. */
	private record RequestRow(long id, String status, Instant createdAt, String serviceAddress, String preferredDate,
			BigDecimal budget, String notes, String declineReason, RequestClient client) {

		RequestDetails withRooms(List<RequestRoom> rooms, List<String> photos) {
			BigDecimal totalArea = rooms.stream().map(RequestRoom::area).reduce(BigDecimal.ZERO, BigDecimal::add);
			return new RequestDetails(id, status, createdAt, serviceAddress, preferredDate, budget, notes, declineReason,
					client, totalArea, rooms, photos);
		}
	}

	private static RequestRow mapRequestRow(ResultSet rs, RequestClient client) throws SQLException {
		return new RequestRow(rs.getLong("request_id"), rs.getString("status"), rs.getTimestamp("created_at").toInstant(),
				rs.getString("service_address"), rs.getString("preferred_date"), rs.getBigDecimal("budget"),
				rs.getString("notes"), rs.getString("decline_reason"), client);
	}

	private static Long nullableLong(ResultSet rs, String column) throws SQLException {
		long value = rs.getLong(column);
		return rs.wasNull() ? null : value;
	}

	private static RequestRoom mapRoom(ResultSet rs, int rowNum) throws SQLException {
		return new RequestRoom(rs.getLong("room_id"), rs.getString("name"), rs.getLong("product_id"), rs.getString("product_name"),
				rs.getBigDecimal("unit_price"), rs.getString("pricing_unit"), rs.getBigDecimal("coverage_per_box"),
				rs.getBigDecimal("length_ft"),
				rs.getBigDecimal("width_ft"), rs.getBigDecimal("area_sqft"), rs.getString("current_flooring"),
				rs.getBoolean("remove_existing"), rs.getString("pattern"));
	}
}
