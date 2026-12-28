package com.annajohnson.flooring.web;

import static com.annajohnson.flooring.web.RequestBodies.readString;

import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Pattern;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.annajohnson.flooring.auth.LoginAttemptLimiter;
import com.annajohnson.flooring.auth.PasswordResetRepository;
import com.annajohnson.flooring.auth.PasswordResets;
import com.annajohnson.flooring.auth.PasswordRules;
import com.annajohnson.flooring.client.ClientRepository;

import jakarta.servlet.http.HttpServletRequest;

/**
 * "Forgot password?": a client asks for a reset link by email, then chooses a new password with it.
 * The admin's password isn't reset here (see DatabaseSetup and ADMIN_RESET_PASSWORD).
 */
@RestController
@RequestMapping("/api/auth")
public class PasswordResetController {

	/** Reset emails asked for from one IP address, and sent to one email address, per 15 minutes. */
	public static final int MAX_REQUESTS_PER_IP = 10;
	public static final int MAX_EMAILS_PER_ADDRESS = 3;

	static final String SENT = "If an account uses that email, we've sent it a link to reset the password. "
			+ "The link works for 30 minutes.";
	static final String INVALID_LINK = "This reset link is invalid or has expired. Please ask for a new one.";

	private static final Pattern EMAIL_PATTERN = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");
	private static final Pattern TOKEN_PATTERN = Pattern.compile("^[A-Za-z0-9_-]{43}$"); // 32 bytes, base64url

	private final PasswordResetRepository resets;
	private final ClientRepository clients;
	private final BCryptPasswordEncoder passwords;
	private final PasswordResets links;
	private final LoginAttemptLimiter limiter;

	public PasswordResetController(PasswordResetRepository resets, ClientRepository clients,
			BCryptPasswordEncoder passwords, PasswordResets links, LoginAttemptLimiter limiter) {
		this.resets = resets;
		this.clients = clients;
		this.passwords = passwords;
		this.links = links;
		this.limiter = limiter;
	}

	public record MessageResponse(String message) {
	}

	/**
	 * Body: { email }. Always answers the same way, whether or not the email has an account, so it can't be
	 * used to find out who's a client. The email goes out in the background for the same reason.
	 */
	@PostMapping("/forgot-password")
	public MessageResponse forgotPassword(@RequestBody(required = false) Map<String, Object> body,
			HttpServletRequest request) {
		String email = readString(body, "email").strip().toLowerCase(Locale.ROOT);
		if (!EMAIL_PATTERN.matcher(email).matches() || email.length() > 255) {
			String message = "Enter a valid email address.";
			throw new ApiException(HttpStatus.BAD_REQUEST, message, Map.of("email", message));
		}

		String ipKey = "reset-ip:" + request.getRemoteAddr();
		limiter.check(ipKey, MAX_REQUESTS_PER_IP);
		limiter.recordFailure(ipKey);

		// A few emails per address per window, so the form can't be used to flood someone's inbox. Going
		// over is silent: the answer must look the same either way.
		String emailKey = "reset-email:" + email;
		if (!limiter.isLimited(emailKey, MAX_EMAILS_PER_ADDRESS)) {
			resets.findRecipient(email).ifPresent(client -> {
				limiter.recordFailure(emailKey);
				links.sendLink(client);
			});
		}
		return new MessageResponse(SENT);
	}

	/**
	 * Body: { token, newPassword }. Sets the new password, uses up the link, and logs the client out
	 * everywhere (changing the password moves updated_at past every existing token).
	 */
	@PostMapping("/reset-password")
	@Transactional
	public ResponseEntity<Void> resetPassword(@RequestBody(required = false) Map<String, Object> body) {
		String token = readString(body, "token");
		String newPassword = readString(body, "newPassword");

		String problem = PasswordRules.problemWith(newPassword);
		if (problem != null) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "Please fix the highlighted fields.",
					Map.of("newPassword", problem));
		}
		Optional<Long> owner = TOKEN_PATTERN.matcher(token).matches() ? resets.findClientForToken(PasswordResets.hash(token))
				: Optional.empty();
		long clientId = owner.orElseThrow(() -> new ApiException(HttpStatus.BAD_REQUEST, INVALID_LINK));
		if (!resets.claim(clientId, PasswordResets.hash(token))) {
			throw new ApiException(HttpStatus.BAD_REQUEST, INVALID_LINK); // used by another request just now
		}

		clients.updatePassword(clientId, passwords.encode(newPassword));
		resets.deleteForClient(clientId);
		return ResponseEntity.noContent().build();
	}
}
