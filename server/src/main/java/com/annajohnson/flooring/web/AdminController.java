package com.annajohnson.flooring.web;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.UUID;
import java.util.Map;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.annajohnson.flooring.BusinessTime;
import com.annajohnson.flooring.auth.AuthInterceptor;
import com.annajohnson.flooring.auth.PasswordResetRepository;
import com.annajohnson.flooring.auth.PasswordResets;
import com.annajohnson.flooring.client.AdminGreeting;
import com.annajohnson.flooring.client.ClientDetails;
import com.annajohnson.flooring.client.ClientRepository;
import com.annajohnson.flooring.client.ClientRow;
import com.annajohnson.flooring.client.ClientSummary;
import com.annajohnson.flooring.client.NewClient;
import com.annajohnson.flooring.client.PendingSignup;
import com.annajohnson.flooring.contact.ContactMessage;
import com.annajohnson.flooring.contact.ContactRepository;
import com.annajohnson.flooring.mail.Emails;
import com.annajohnson.flooring.project.InvoiceRepository;
import com.annajohnson.flooring.project.MessageRepository;
import com.annajohnson.flooring.project.OrderRepository;
import com.annajohnson.flooring.project.QuoteRepository;
import com.annajohnson.flooring.request.NewRequestNotice;
import com.annajohnson.flooring.request.RequestDetails;
import com.annajohnson.flooring.request.RequestRepository;
import com.annajohnson.flooring.request.RequestSummary;

/** Admin dashboard API. Every path here needs a logged-in admin (enforced in WebConfig). */
@RestController
@RequestMapping("/api/admin")
public class AdminController {

	private static final String CLIENT_NOT_FOUND = "Client not found.";
	private static final int MAX_LIMIT = 500;

	private final ClientRepository clients;
	private final RequestRepository requests;
	private final QuoteRepository quotes;
	private final OrderRepository orders;
	private final InvoiceRepository invoices;
	private final MessageRepository messages;
	private final ContactRepository contacts;
	private final PasswordResetRepository resets;
	private final PasswordResets resetLinks;
	private final Emails emails;
	private final BCryptPasswordEncoder passwords;
	private final BusinessTime businessTime;

	public AdminController(ClientRepository clients, RequestRepository requests, QuoteRepository quotes,
			OrderRepository orders, InvoiceRepository invoices, MessageRepository messages, ContactRepository contacts,
			PasswordResetRepository resets,
			PasswordResets resetLinks, Emails emails, BCryptPasswordEncoder passwords, BusinessTime businessTime) {
		this.clients = clients;
		this.requests = requests;
		this.quotes = quotes;
		this.orders = orders;
		this.invoices = invoices;
		this.messages = messages;
		this.contacts = contacts;
		this.resets = resets;
		this.resetLinks = resetLinks;
		this.emails = emails;
		this.passwords = passwords;
		this.businessTime = businessTime;
	}

	/**
	 * The dashboard numbers: requests waiting for a first quote, quotes waiting for the client's answer, orders not
	 * yet completed or canceled, and invoices with money still owed.
	 */
	public record Stats(int newRequests, int openQuotes, int activeOrders, int unpaidBills) {
	}

	public record MessageResponse(String message) {
	}

	/**
	 * Also lists what's waiting for Anna: sign-ups, requests without a first quote, projects with client messages
	 * she hasn't read, and contact form messages she hasn't handled.
	 */
	public record OverviewResponse(String greeting, String firstName, Stats stats, List<PendingSignup> pendingSignups,
			List<NewRequestNotice> newRequests, List<MessageRepository.Unread> unreadMessages,
			List<ContactMessage> contactMessages) {
	}

	public record ClientResponse(ClientDetails client, List<RequestSummary> requests) {
	}

	public record StatusResponse(long id, String status) {
	}

	/**
	 * The greeting and first name both come from MySQL: the time of day from the database clock (in the business's time zone),
	 * the name from the admin's row in Client. Also lists sign-ups waiting for approval and quote
	 * requests waiting for a first quote.
	 */
	@GetMapping("/overview")
	public OverviewResponse overview(@RequestAttribute(AuthInterceptor.CURRENT_CLIENT) ClientRow admin) {
		AdminGreeting greeting = clients.greetingFor(admin.id(), businessTime.utcOffset());
		List<NewRequestNotice> newRequests = requests.findPending();
		Stats stats = new Stats(newRequests.size(), quotes.countSent(), orders.countActive(), invoices.countUnpaid());
		return new OverviewResponse(greeting.greeting(), greeting.firstName(), stats, clients.findPendingSignups(),
				newRequests, messages.findUnreadByAdmin(), contacts.findWaiting());
	}

	/** Every client account (admins are left out). */
	@GetMapping("/clients")
	public Map<String, List<ClientSummary>> listClients() {
		return Map.of("clients", clients.findAllClients());
	}

	/** One client's full details, plus their quote requests for the History section. */
	@GetMapping("/clients/{id}")
	public ClientResponse getClient(@PathVariable String id) {
		ClientDetails client = clients.findClientDetails(parseId(id))
			.orElseThrow(() -> ApiException.notFound(CLIENT_NOT_FOUND));
		return new ClientResponse(client, requests.findSummariesByClient(client.id()));
	}

	/**
	 * Body: { firstName, lastName, email, address, city, state, zipCode, country, phone }, checked like
	 * registration. Doesn't end the client's sessions. Returns the updated client.
	 */
	@PutMapping("/clients/{id}")
	public Map<String, ClientDetails> updateClient(@PathVariable String id,
			@RequestBody(required = false) Map<String, Object> body) {
		long clientId = parseId(id);
		Map<String, String> errors = new LinkedHashMap<>();
		ContactFields c = ContactFields.read(body, errors);
		FormFields.check(errors);
		boolean updated;
		try {
			updated = clients.updateContact(clientId, c.firstName(), c.lastName(), c.email(), c.address(), c.city(),
					c.state(), c.zipCode(), c.country(), c.phone());
		}
		catch (DuplicateKeyException ex) {
			String message = "Another account already uses this email.";
			throw new ApiException(HttpStatus.CONFLICT, message, Map.of("email", message));
		}
		if (!updated) {
			throw ApiException.notFound(CLIENT_NOT_FOUND);
		}
		return Map.of("client", clients.findClientDetails(clientId).orElseThrow());
	}

	/**
	 * Body: { firstName, lastName, email, address, city, state, zipCode, country, phone, sendInvite? }. Adds a client
	 * Anna is working with by phone: the account is active, with an unusable random password until the client picks
	 * one. With sendInvite, they're emailed a link to do that (valid 7 days). Returns the new client.
	 */
	@PostMapping("/clients")
	public ResponseEntity<Map<String, ClientDetails>> createClient(@RequestBody(required = false) Map<String, Object> body) {
		Map<String, String> errors = new LinkedHashMap<>();
		ContactFields c = ContactFields.read(body, errors);
		FormFields.check(errors);
		long clientId;
		try {
			clientId = clients.insertActive(new NewClient(c.firstName(), c.lastName(), c.email(), c.address(), c.city(),
					c.state(), c.zipCode(), c.country(), c.phone(), passwords.encode(UUID.randomUUID().toString())));
		}
		catch (DuplicateKeyException ex) {
			String message = "An account with this email already exists.";
			throw new ApiException(HttpStatus.CONFLICT, message, Map.of("email", message));
		}
		if (body != null && Boolean.TRUE.equals(body.get("sendInvite"))) {
			resetLinks.sendWelcome(resets.findRecipientById(clientId).orElseThrow());
		}
		return ResponseEntity.status(HttpStatus.CREATED)
			.body(Map.of("client", clients.findClientDetails(clientId).orElseThrow()));
	}

	/** Emails the client a link to choose a new password (Anna never sees or sets passwords). */
	@PostMapping("/clients/{id}/password-reset")
	public MessageResponse sendPasswordReset(@PathVariable String id) {
		long clientId = parseId(id);
		ClientDetails client = clients.findClientDetails(clientId).orElseThrow(() -> ApiException.notFound(CLIENT_NOT_FOUND));
		var recipient = resets.findRecipientById(clientId)
			.orElseThrow(() -> new ApiException(HttpStatus.CONFLICT,
					"This account is disabled. Re-enable it before sending a reset link."));
		resetLinks.sendLink(recipient);
		return new MessageResponse("We've emailed " + client.email() + " a link to choose a new password. It works for 30 minutes.");
	}

	/** Body: { status: 'active' | 'disabled' }. Used for Approve, Disable and Re-enable. */
	@PatchMapping("/clients/{id}/status")
	public StatusResponse updateStatus(@PathVariable String id, @RequestBody(required = false) Map<String, Object> body) {
		Object status = body == null ? null : body.get("status");
		if (!"active".equals(status) && !"disabled".equals(status)) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "Status must be 'active' or 'disabled'.");
		}
		long clientId = parseId(id);
		ClientDetails before = clients.findClientDetails(clientId).orElseThrow(() -> ApiException.notFound(CLIENT_NOT_FOUND));
		clients.updateStatus(clientId, (String) status);
		if ("pending".equals(before.status()) && "active".equals(status)) {
			emails.accountApproved(before.email(), before.firstName()); // the sign-up was just approved
		}
		return new StatusResponse(clientId, (String) status);
	}

	/** Used for Delete, and Decline on a pending sign-up. */
	@DeleteMapping("/clients/{id}")
	public ResponseEntity<Void> deleteClient(@PathVariable String id) {
		boolean deleted;
		try {
			deleted = clients.delete(parseId(id));
		}
		catch (DataIntegrityViolationException ex) {
			// Their quote requests must be kept, so the foreign key blocks the delete.
			throw new ApiException(HttpStatus.CONFLICT,
					"This client has quote requests, so they can't be deleted. Disable the account instead.");
		}
		if (!deleted) {
			throw ApiException.notFound(CLIENT_NOT_FOUND);
		}
		return ResponseEntity.noContent().build();
	}

	/**
	 * Quote requests with their client, rooms and photos, newest first: all of them, or the newest
	 * {@code limit} (1 to 500) when given, as the admin assistant does.
	 */
	@GetMapping("/requests")
	public Map<String, List<RequestDetails>> listRequests(@RequestParam(required = false) String limit) {
		Integer max = null;
		if (limit != null) {
			try {
				max = Integer.parseInt(limit);
			}
			catch (NumberFormatException ex) {
				max = -1;
			}
			if (max < 1 || max > MAX_LIMIT) {
				throw new ApiException(HttpStatus.BAD_REQUEST, "limit must be a whole number from 1 to " + MAX_LIMIT + ".");
			}
		}
		return Map.of("requests", requests.findAllWithClients(max));
	}

	private static long parseId(String id) {
		return PathIds.parse(id, CLIENT_NOT_FOUND);
	}
}
