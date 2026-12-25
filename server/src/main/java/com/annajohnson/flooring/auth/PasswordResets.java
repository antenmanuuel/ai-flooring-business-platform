package com.annajohnson.flooring.auth;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import com.annajohnson.flooring.auth.PasswordResetRepository.ResetRecipient;
import com.annajohnson.flooring.mail.Emails;

/**
 * Creates and emails "reset your password" links: from the forgot-password page, or when Anna sends one from a
 * client's page. A link holds 32 random bytes; only their SHA-256 is stored, it works for 30 minutes and once, and a
 * new link replaces older ones.
 */
@Service
public class PasswordResets {

	public static final Duration LINK_LIFETIME = Duration.ofMinutes(30);
	/** How long the link lasts for an account Anna created: long enough to notice the email. */
	public static final Duration WELCOME_LINK_LIFETIME = Duration.ofDays(7);

	private final PasswordResetRepository resets;
	private final Emails emails;
	private final String publicUrl;
	private final SecureRandom random = new SecureRandom();

	public PasswordResets(PasswordResetRepository resets, Emails emails,
			@Value("${app.public-url:http://localhost:5173}") String publicUrl) {
		this.resets = resets;
		this.emails = emails;
		this.publicUrl = publicUrl.replaceAll("/+$", "");
	}

	/** Saves a new link for the client (replacing older ones) and emails it. */
	public void sendLink(ResetRecipient client) {
		emails.passwordReset(client.email(), client.firstName(), newLink(client, LINK_LIFETIME));
	}

	/** For an account Anna created (a phone customer): a link to choose their first password, valid 7 days. */
	public void sendWelcome(ResetRecipient client) {
		emails.accountCreated(client.email(), client.firstName(), newLink(client, WELCOME_LINK_LIFETIME));
	}

	private String newLink(ResetRecipient client, Duration lifetime) {
		String token = newToken();
		resets.replace(client.id(), hash(token), Instant.now().plus(lifetime));
		// In the fragment (#), which browsers never send to servers, so it can't end up in access logs.
		return publicUrl + "/reset-password#token=" + token;
	}

	/** 32 random bytes as URL-safe text (43 characters). */
	private String newToken() {
		byte[] bytes = new byte[32];
		random.nextBytes(bytes);
		return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
	}

	/** Only this hash is stored, so the database alone can't be used to reset anyone's password. */
	public static String hash(String token) {
		try {
			return HexFormat.of()
				.formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
		}
		catch (NoSuchAlgorithmException ex) {
			throw new IllegalStateException(ex); // every Java runtime has SHA-256
		}
	}
}
