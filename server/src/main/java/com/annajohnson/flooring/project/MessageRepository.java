package com.annajohnson.flooring.project;

import java.sql.Timestamp;
import java.util.List;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** SQL for the RequestMessage table: the conversation between a client and Anna on each project. */
@Repository
public class MessageRepository {

	/** A project with messages its reader hasn't seen yet (for Anna's overview). */
	public record Unread(long requestId, String firstName, String lastName, int count) {
	}

	private final JdbcClient jdbc;

	public MessageRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	public void insert(long requestId, String author, String body) {
		jdbc.sql("INSERT INTO RequestMessage (request_id, author, body) VALUES (?, ?, ?)")
			.params(requestId, author, body)
			.update();
	}

	/** The project's thread, oldest first. */
	public List<Message> findByRequest(long requestId) {
		return jdbc.sql("""
				SELECT message_id, author, body, created_at, read_at
				FROM RequestMessage WHERE request_id = ? ORDER BY created_at, message_id""")
			.param(requestId)
			.query((rs, n) -> {
				Timestamp read = rs.getTimestamp("read_at");
				return new Message(rs.getLong("message_id"), rs.getString("author"), rs.getString("body"),
						rs.getTimestamp("created_at").toInstant(), read == null ? null : read.toInstant());
			})
			.list();
	}

	/** Marks the other side's messages on a project as read, when {@code reader} (client or admin) opens it. */
	public void markRead(long requestId, String reader) {
		jdbc.sql("UPDATE RequestMessage SET read_at = CURRENT_TIMESTAMP WHERE request_id = ? AND author <> ? AND read_at IS NULL")
			.params(requestId, reader)
			.update();
	}

	/** Projects with client messages Anna hasn't read, oldest first. */
	public List<Unread> findUnreadByAdmin() {
		return jdbc.sql("""
				SELECT r.request_id, c.first_name, c.last_name, COUNT(*) AS n
				FROM RequestMessage m
				JOIN Request r ON r.request_id = m.request_id
				JOIN Client c ON c.client_id = r.client_id
				WHERE m.author = 'client' AND m.read_at IS NULL
				GROUP BY r.request_id, c.first_name, c.last_name
				ORDER BY MIN(m.created_at)""")
			.query((rs, n) -> new Unread(rs.getLong("request_id"), rs.getString("first_name"), rs.getString("last_name"),
					rs.getInt("n")))
			.list();
	}
}
