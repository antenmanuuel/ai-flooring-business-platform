package com.annajohnson.flooring.web;

import static com.annajohnson.flooring.web.RequestBodies.readString;

import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.util.WebUtils;

import com.annajohnson.flooring.auth.AuthCookies;
import com.annajohnson.flooring.auth.AuthInterceptor;
import com.annajohnson.flooring.auth.JwtService;
import com.annajohnson.flooring.auth.LoginAttemptLimiter;
import com.annajohnson.flooring.auth.PasswordRules;
import com.annajohnson.flooring.auth.RevokedTokens;
import com.annajohnson.flooring.client.ClientRepository;
import com.annajohnson.flooring.client.ClientRow;
import com.annajohnson.flooring.client.LoginRow;
import com.annajohnson.flooring.client.NewClient;
import com.annajohnson.flooring.client.PublicClient;

import io.jsonwebtoken.JwtException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

	private final ClientRepository clients;
	private final BCryptPasswordEncoder passwords;
	private final JwtService jwt;
	private final AuthCookies authCookies;
	private final LoginAttemptLimiter limiter;
	private final RevokedTokens revokedTokens;
	// Compared against when no account matches, so "wrong email" and "wrong password"
	// take the same time and can't be told apart.
	private final String dummyHash;

	public AuthController(ClientRepository clients, BCryptPasswordEncoder passwords, JwtService jwt,
			AuthCookies authCookies, LoginAttemptLimiter limiter, RevokedTokens revokedTokens) {
		this.clients = clients;
		this.passwords = passwords;
		this.jwt = jwt;
		this.authCookies = authCookies;
		this.limiter = limiter;
		this.revokedTokens = revokedTokens;
		this.dummyHash = passwords.encode("not-a-real-password");
	}

	/**
	 * Body: { firstName, lastName, email, address, city, state, zipCode, country, phone, password }.
	 * New accounts always get the default 'client' role and 'pending' status; admins are created
	 * only by setup/DatabaseSetup.java.
	 */
	@PostMapping("/register")
	public ResponseEntity<Map<String, PublicClient>> register(@RequestBody(required = false) Map<String, Object> body) {
		String password = readString(body, "password");
		Map<String, String> errors = new LinkedHashMap<>();
		ContactFields c = ContactFields.read(body, errors);
		String passwordProblem = PasswordRules.problemWith(password);
		if (passwordProblem != null) errors.put("password", passwordProblem);

		if (!errors.isEmpty()) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "Please fix the highlighted fields.", errors);
		}

		long id;
		try {
			id = clients.insert(new NewClient(c.firstName(), c.lastName(), c.email(), c.address(), c.city(), c.state(),
					c.zipCode(), c.country(), c.phone(), passwords.encode(password)));
		}
		catch (DuplicateKeyException ex) {
			String message = "An account with this email already exists.";
			throw new ApiException(HttpStatus.CONFLICT, message, Map.of("email", message));
		}

		PublicClient created = new PublicClient(id, c.firstName(), c.lastName(), c.email(), "client", c.address(),
				c.city(), c.state(), c.zipCode());
		return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("client", created));
	}

	/**
	 * Body: { email, password }. On success sets the httpOnly login cookie and returns the client.
	 * After too many wrong passwords for one email or from one IP address, answers 429 for a while
	 * (see LoginAttemptLimiter).
	 */
	@PostMapping("/login")
	public ResponseEntity<Map<String, PublicClient>> login(@RequestBody(required = false) Map<String, Object> body,
			HttpServletRequest request) {
		String email = readString(body, "email").strip().toLowerCase(Locale.ROOT);
		String password = readString(body, "password");

		Map<String, String> errors = new LinkedHashMap<>();
		if (email.isEmpty()) errors.put("email", "Email is required.");
		if (password.isEmpty()) errors.put("password", "Password is required.");
		if (!errors.isEmpty()) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "Please fill in your email and password.", errors);
		}

		// The visitor's IP (from X-Forwarded-For behind a proxy; see server.forward-headers-strategy).
		String ip = request.getRemoteAddr();
		String ipKey = "ip:" + ip;
		String emailKey = "email:" + email + "|ip:" + ip;
		String accountKey = "email:" + email;
		// Counted as a failure from the start (taken back below if the password is right), so parallel requests
		// can't all get past the limit before any failure is recorded.
		LoginAttemptLimiter.Attempt attempt = limiter.begin(
				new LoginAttemptLimiter.Limit(ipKey, LoginAttemptLimiter.MAX_PER_IP),
				new LoginAttemptLimiter.Limit(emailKey, LoginAttemptLimiter.MAX_PER_ACCOUNT),
				new LoginAttemptLimiter.Limit(accountKey, LoginAttemptLimiter.MAX_PER_ACCOUNT_ALL_IPS));

		Optional<LoginRow> row = clients.findLoginByEmail(email);
		String hash = row.map(LoginRow::passwordHash).orElse(dummyHash);
		// Always run one bcrypt comparison so response time doesn't reveal whether the email exists.
		boolean passwordOk;
		if (!PasswordRules.tooLong(password)) {
			passwordOk = passwords.matches(password, hash);
		}
		else {
			// Too long to be anyone's password (registration forbids it); still spend the bcrypt time.
			passwords.matches("not-a-real-password", hash);
			passwordOk = false;
		}
		if (row.isEmpty() || !passwordOk) {
			// Same message either way so the form doesn't reveal which emails have accounts.
			throw new ApiException(HttpStatus.UNAUTHORIZED, "Incorrect email or password.");
		}

		limiter.succeeded(attempt);
		limiter.reset(emailKey);

		// Only checked after the password is right, so this doesn't reveal anything to strangers.
		ClientRow client = row.get().client();
		if ("pending".equals(client.status())) {
			throw new ApiException(HttpStatus.FORBIDDEN, "Your account is waiting for approval. Please try again later.");
		}
		if ("disabled".equals(client.status())) {
			throw new ApiException(HttpStatus.FORBIDDEN, "Your account has been disabled. Please contact us.");
		}

		return ResponseEntity.ok()
			.header(HttpHeaders.SET_COOKIE, authCookies.login(jwt.sign(client), request).toString())
			.body(Map.of("client", PublicClient.from(client)));
	}

	/** Clears the cookie and revokes its token, so a copy of it can't be used afterwards. */
	@PostMapping("/logout")
	public ResponseEntity<Void> logout(HttpServletRequest request) {
		Cookie cookie = WebUtils.getCookie(request, AuthCookies.NAME);
		if (cookie != null && !cookie.getValue().isEmpty()) {
			try {
				revokedTokens.revoke(cookie.getValue(), jwt.verify(cookie.getValue()).expiresAt());
			}
			catch (JwtException | IllegalArgumentException ex) {
				// Already invalid or expired: nothing to revoke.
			}
		}
		return ResponseEntity.noContent().header(HttpHeaders.SET_COOKIE, authCookies.logout(request).toString()).build();
	}

	/** The logged-in client, or 401 (from AuthInterceptor). */
	@GetMapping("/me")
	public Map<String, PublicClient> me(@RequestAttribute(AuthInterceptor.CURRENT_CLIENT) ClientRow client) {
		return Map.of("client", PublicClient.from(client));
	}
}
