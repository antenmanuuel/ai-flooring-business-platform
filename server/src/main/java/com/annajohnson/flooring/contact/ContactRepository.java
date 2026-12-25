package com.annajohnson.flooring.contact;

import java.sql.Timestamp;
import java.util.List;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** SQL for the ContactMessage table (Anna's inbox of contact form messages). */
@Repository
public class ContactRepository {

	private final JdbcClient jdbc;

	public ContactRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	public void insert(String name, String email, String phone, String body) {
		jdbc.sql("INSERT INTO ContactMessage (name, email, phone, body) VALUES (?, ?, ?, ?)")
			.params(name, email, phone, body)
			.update();
	}

	/** Every message: ones still waiting first, newest first within each group. */
	public List<ContactMessage> findAll() {
		return find("SELECT * FROM ContactMessage ORDER BY handled_at IS NOT NULL, created_at DESC, message_id DESC");
	}

	/** Messages Anna hasn't marked handled, oldest first (for the overview). */
	public List<ContactMessage> findWaiting() {
		return find("SELECT * FROM ContactMessage WHERE handled_at IS NULL ORDER BY created_at");
	}

	/** Marks a message handled (or not). False if there's no such message. */
	public boolean setHandled(long id, boolean handled) {
		return jdbc.sql("UPDATE ContactMessage SET handled_at = " + (handled ? "COALESCE(handled_at, CURRENT_TIMESTAMP)" : "NULL")
				+ " WHERE message_id = ?")
			.param(id)
			.update() == 1;
	}

	private List<ContactMessage> find(String sql) {
		return jdbc.sql(sql).query((rs, n) -> {
			Timestamp handled = rs.getTimestamp("handled_at");
			return new ContactMessage(rs.getLong("message_id"), rs.getString("name"), rs.getString("email"),
					rs.getString("phone"), rs.getString("body"), rs.getTimestamp("created_at").toInstant(),
					handled == null ? null : handled.toInstant());
		}).list();
	}
}
