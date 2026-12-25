package com.annajohnson.flooring.web;

import static com.annajohnson.flooring.web.FormFields.optionalText;
import static com.annajohnson.flooring.web.FormFields.requiredText;
import static com.annajohnson.flooring.web.FormFields.text;

import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.annajohnson.flooring.auth.LoginAttemptLimiter;
import com.annajohnson.flooring.client.ClientRepository;
import com.annajohnson.flooring.contact.ContactRepository;
import com.annajohnson.flooring.mail.Emails;

import jakarta.servlet.http.HttpServletRequest;

/** The website's contact form, for visitors without an account. Public. */
@RestController
@RequestMapping("/api/contact")
public class ContactController {

	/** Messages from one IP address per 15 minutes (LoginAttemptLimiter's window), against spam. */
	public static final int MAX_PER_IP = 5;
	static final String TOO_MANY = "You've sent several messages already. Please wait a few minutes, or call Anna.";
	static final String THANKS = "Thanks! Anna will get back to you within one business day.";
	private static final Pattern EMAIL_PATTERN = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");

	private final ContactRepository contacts;
	private final ClientRepository clients;
	private final Emails emails;
	private final LoginAttemptLimiter limiter;

	public ContactController(ContactRepository contacts, ClientRepository clients, Emails emails,
			LoginAttemptLimiter limiter) {
		this.contacts = contacts;
		this.clients = clients;
		this.emails = emails;
		this.limiter = limiter;
	}

	public record MessageResponse(String message) {
	}

	/** Body: { name, email, phone?, message }. Saves the message and emails it to Anna. */
	@PostMapping
	@Transactional
	public ResponseEntity<MessageResponse> send(@RequestBody(required = false) Map<String, Object> body,
			HttpServletRequest request) {
		Map<String, Object> b = body == null ? Map.of() : body;
		Map<String, String> errors = new LinkedHashMap<>();
		String name = requiredText(errors, "name", b.get("name"), "Name", 100);
		String email = text(b.get("email")).toLowerCase(Locale.ROOT);
		if (!EMAIL_PATTERN.matcher(email).matches() || email.length() > 255) {
			errors.put("email", "Enter a valid email address.");
		}
		String phone = optionalText(errors, "phone", b.get("phone"), "Phone", 20);
		String message = requiredText(errors, "message", b.get("message"), "Message", 4000);
		FormFields.check(errors);

		String key = "contact-ip:" + request.getRemoteAddr();
		if (limiter.isLimited(key, MAX_PER_IP)) {
			throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, TOO_MANY);
		}
		limiter.recordFailure(key); // counts every message, not just failures

		contacts.insert(name, email, phone, message);
		clients.findAdminEmails().forEach(admin -> emails.contactMessage(admin, name, email, phone, message));
		return ResponseEntity.status(HttpStatus.ACCEPTED).body(new MessageResponse(THANKS));
	}
}
