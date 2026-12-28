package com.annajohnson.flooring.auth;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.Optional;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** SQL for the PasswordReset table: one row per emailed reset link, stored by the hash of its token. */
@Repository
public class PasswordResetRepository {

	/** A client who can be sent a reset link: a client account that isn't disabled. */
	public record ResetRecipient(long id, String firstName, String email) {
	}

	private final JdbcClient jdbc;

	public PasswordResetRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	/** The client with this email, if they can reset their password (never the admin or a disabled account). */
	public Optional<ResetRecipient> findRecipient(String email) {
		return jdbc.sql("""
				SELECT client_id, first_name, email FROM Client
				WHERE email = ? AND role = 'client' AND status <> 'disabled'""")
			.param(email)
			.query((rs, n) -> new ResetRecipient(rs.getLong("client_id"), rs.getString("first_name"), rs.getString("email")))
			.optional();
	}

	/** The client with this id, if they can reset their password (for the link Anna sends from their page). */
	public Optional<ResetRecipient> findRecipientById(long clientId) {
		return jdbc.sql("""
				SELECT client_id, first_name, email FROM Client
				WHERE client_id = ? AND role = 'client' AND status <> 'disabled'""")
			.param(clientId)
			.query((rs, n) -> new ResetRecipient(rs.getLong("client_id"), rs.getString("first_name"), rs.getString("email")))
			.optional();
	}

	/** Saves a new link for the client, replacing any older ones, so only the newest email works. */
	public void replace(long clientId, String tokenHash, Instant expiresAt) {
		jdbc.sql("DELETE FROM PasswordReset WHERE client_id = ?").param(clientId).update();
		jdbc.sql("INSERT INTO PasswordReset (token_hash, client_id, expires_at) VALUES (?, ?, ?)")
			.params(tokenHash, clientId, Timestamp.from(expiresAt))
			.update();
	}

	/**
	 * The client a valid link belongs to: not expired, and the account is still a client that isn't
	 * disabled. The expiry is compared in UTC on the database clock.
	 */
	public Optional<Long> findClientForToken(String tokenHash) {
		return jdbc.sql("""
				SELECT pr.client_id FROM PasswordReset pr
				JOIN Client c ON c.client_id = pr.client_id
				WHERE pr.token_hash = ? AND pr.expires_at > ? AND c.role = 'client' AND c.status <> 'disabled'""")
			.params(tokenHash, Timestamp.from(Instant.now()))
			.query(Long.class)
			.optional();
	}

	/**
	 * Uses up a link: deletes it if it's still there. Only one request can delete it, so of two requests sent with
	 * the same link at the same moment, only the first may set a password.
	 */
	public boolean claim(long clientId, String tokenHash) {
		return jdbc.sql("DELETE FROM PasswordReset WHERE client_id = ? AND token_hash = ?")
			.params(clientId, tokenHash)
			.update() == 1;
	}

	/** Removes every link for the client, e.g. once one has been used. */
	public void deleteForClient(long clientId) {
		jdbc.sql("DELETE FROM PasswordReset WHERE client_id = ?").param(clientId).update();
	}
}
