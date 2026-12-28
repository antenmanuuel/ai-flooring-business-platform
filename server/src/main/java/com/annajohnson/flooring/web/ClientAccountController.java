package com.annajohnson.flooring.web;

import static com.annajohnson.flooring.web.RequestBodies.readString;

import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.annajohnson.flooring.auth.AuthCookies;
import com.annajohnson.flooring.auth.AuthInterceptor;
import com.annajohnson.flooring.auth.JwtService;
import com.annajohnson.flooring.auth.LoginAttemptLimiter;
import com.annajohnson.flooring.auth.PasswordRules;
import com.annajohnson.flooring.client.ClientDetails;
import com.annajohnson.flooring.client.ClientRepository;
import com.annajohnson.flooring.client.ClientRow;
import com.annajohnson.flooring.client.PublicClient;

import jakarta.servlet.http.HttpServletRequest;

/** The logged-in client's own account. Every path here needs a logged-in client (enforced in WebConfig). */
@RestController
@RequestMapping("/api/client/account")
public class ClientAccountController {

	private final ClientRepository clients;
	private final BCryptPasswordEncoder passwords;
	private final JwtService jwt;
	private final AuthCookies authCookies;
	private final LoginAttemptLimiter limiter;

	public ClientAccountController(ClientRepository clients, BCryptPasswordEncoder passwords, JwtService jwt,
			AuthCookies authCookies, LoginAttemptLimiter limiter) {
		this.clients = clients;
		this.passwords = passwords;
		this.jwt = jwt;
		this.authCookies = authCookies;
		this.limiter = limiter;
	}

	/**
	 * Body: { firstName, lastName, email, address, city, state, zipCode, country, phone }, checked like registration.
	 * The client stays logged in. Returns the updated client (as /api/auth/me does).
	 */
	@PutMapping
	public Map<String, PublicClient> updateDetails(@RequestAttribute(AuthInterceptor.CURRENT_CLIENT) ClientRow client,
			@RequestBody(required = false) Map<String, Object> body) {
		Map<String, String> errors = new LinkedHashMap<>();
		ContactFields c = ContactFields.read(body, errors);
		FormFields.check(errors);
		try {
			clients.updateContact(client.id(), c.firstName(), c.lastName(), c.email(), c.address(), c.city(), c.state(),
					c.zipCode(), c.country(), c.phone());
		}
		catch (DuplicateKeyException ex) {
			String message = "Another account already uses this email.";
			throw new ApiException(HttpStatus.CONFLICT, message, Map.of("email", message));
		}
		return Map.of("client", PublicClient.from(clients.findById(client.id()).orElseThrow()));
	}

	/** The client's full contact details, for the form above. */
	@GetMapping
	public Map<String, ClientDetails> details(@RequestAttribute(AuthInterceptor.CURRENT_CLIENT) ClientRow client) {
		return Map.of("client", clients.findClientDetails(client.id()).orElseThrow());
	}

	/**
	 * Body: { currentPassword, newPassword }. Changing the password logs out every other device
	 * (older tokens are rejected by AuthInterceptor); this one gets a fresh login cookie.
	 * Wrong current passwords count toward the same limit as failed logins.
	 */
	@PostMapping("/password")
	public ResponseEntity<Void> changePassword(@RequestAttribute(AuthInterceptor.CURRENT_CLIENT) ClientRow client,
			@RequestBody(required = false) Map<String, Object> body, HttpServletRequest request) {
		String currentPassword = readString(body, "currentPassword");
		String newPassword = readString(body, "newPassword");

		Map<String, String> errors = new LinkedHashMap<>();
		if (currentPassword.isEmpty()) errors.put("currentPassword", "Current password is required.");
		String problem = PasswordRules.problemWith(newPassword);
		if (problem != null) errors.put("newPassword", problem);
		else if (newPassword.equals(currentPassword)) {
			errors.put("newPassword", "New password must be different from your current password.");
		}
		if (!errors.isEmpty()) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "Please fix the highlighted fields.", errors);
		}

		String limitKey = "password:" + client.id();
		LoginAttemptLimiter.Attempt attempt = limiter.begin(
				new LoginAttemptLimiter.Limit(limitKey, LoginAttemptLimiter.MAX_PER_ACCOUNT));
		String hash = clients.findPasswordHash(client.id()).orElseThrow();
		if (PasswordRules.tooLong(currentPassword) || !passwords.matches(currentPassword, hash)) {
			String message = "Current password is incorrect.";
			throw new ApiException(HttpStatus.BAD_REQUEST, message, Map.of("currentPassword", message));
		}
		limiter.succeeded(attempt);
		limiter.reset(limitKey);

		clients.updatePassword(client.id(), passwords.encode(newPassword));
		ClientRow updated = clients.findById(client.id()).orElseThrow();
		return ResponseEntity.noContent()
			.header(HttpHeaders.SET_COOKIE, authCookies.login(jwt.sign(updated), request).toString())
			.build();
	}
}
