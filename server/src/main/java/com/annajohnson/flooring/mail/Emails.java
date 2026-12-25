package com.annajohnson.flooring.mail;

import java.math.BigDecimal;
import java.text.NumberFormat;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * Every email the app sends, written here so the wording lives in one place. Each one links back to the website
 * (APP_URL) and is signed with the business's name and phone number (app.business-phone). Called inside a database
 * transaction, the email goes out only once it commits, so a change that fails never sends a misleading email.
 */
@Component
public class Emails {

	private static final String BUSINESS = "Anna Flooring";
	private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("EEEE, MMMM d, yyyy", Locale.US);

	private final Mailer mailer;
	private final String publicUrl;
	private final String phone;

	public Emails(Mailer mailer, @Value("${app.public-url:http://localhost:5173}") String publicUrl,
			@Value("${app.business-phone:(313) 555-0142}") String phone) {
		this.mailer = mailer;
		this.publicUrl = publicUrl.replaceAll("/+$", "");
		this.phone = phone;
	}

	/** A "forgot password" link (asked for by the client, or sent by Anna from the client's page). */
	public void passwordReset(String email, String firstName, String link) {
		send(email, "Reset your " + BUSINESS + " password", """
				Hi %s,

				We received a request to reset the password for your %s account. To choose a new
				password, open this link within 30 minutes:

				%s

				If you didn't ask for this, you can ignore this email; your password won't change.
				""".formatted(firstName, BUSINESS, link));
	}

	public void accountApproved(String email, String firstName) {
		send(email, "Your " + BUSINESS + " account is ready", """
				Hi %s,

				Your account has been approved. You can now log in and request a quote:

				%s/login
				""".formatted(firstName, publicUrl));
	}

	public void quoteSent(String email, String firstName, long requestId, BigDecimal total, boolean revised) {
		send(email, (revised ? "Your revised quote for R-" : "Your quote for R-") + requestId, """
				Hi %s,

				Your %squote for request R-%d is ready: %s in total. You can see every line, then accept it,
				decline it or ask for changes on your project's page:

				%s/client/requests/%d
				""".formatted(firstName, revised ? "revised " : "", requestId, money(total), publicUrl, requestId));
	}

	/** To Anna: a client answered a quote. {@code action} is accepted, declined or countered. */
	public void quoteAnswered(String adminEmail, String clientName, long requestId, String action, String message) {
		String what = switch (action) {
			case "accepted" -> "accepted the quote";
			case "declined" -> "declined the quote";
			default -> "asked for changes to the quote";
		};
		String note = message == null || message.isBlank() ? "" : "\nTheir message:\n" + message + "\n";
		send(adminEmail, clientName + " " + what + " for R-" + requestId, """
				%s %s for request R-%d.
				%s
				%s/admin/requests/%d
				""".formatted(clientName, what, requestId, note, publicUrl, requestId));
	}

	/** To Anna: a client canceled their request. */
	public void requestCanceled(String adminEmail, String clientName, long requestId) {
		send(adminEmail, clientName + " canceled R-" + requestId, """
				%s canceled quote request R-%d.

				%s/admin/requests/%d
				""".formatted(clientName, requestId, publicUrl, requestId));
	}

	public void installationScheduled(String email, String firstName, long requestId, LocalDate date) {
		send(email, "Your installation date for R-" + requestId, """
				Hi %s,

				Your installation for request R-%d is scheduled for %s. If that day doesn't work,
				please call us as soon as you can.

				%s/client/requests/%d
				""".formatted(firstName, requestId, DAY.format(date), publicUrl, requestId));
	}

	public void invoiceIssued(String email, String firstName, long requestId, long invoiceId, BigDecimal amount,
			LocalDate dueDate) {
		String due = dueDate == null ? "" : ", due " + DAY.format(dueDate);
		send(email, "Invoice INV-" + invoiceId + " for R-" + requestId, """
				Hi %s,

				Here's your invoice INV-%d for request R-%d: %s%s. Payments you make are recorded on
				your project's page, along with what's left to pay:

				%s/client/requests/%d
				""".formatted(firstName, invoiceId, requestId, money(amount), due, publicUrl, requestId));
	}

	public void requestDeclined(String email, String firstName, long requestId, String reason) {
		String why = reason == null || reason.isBlank() ? "" : "\n" + reason + "\n";
		send(email, "About your request R-" + requestId, """
				Hi %s,

				Thank you for your interest. Unfortunately we're not able to take on request R-%d.
				%s
				If you have questions, please give us a call.
				""".formatted(firstName, requestId, why));
	}

	/** To the client: Anna wrote on their project. */
	public void messageFromAnna(String email, String firstName, long requestId, String message) {
		send(email, "A message from Anna about R-" + requestId, """
				Hi %s,

				Anna wrote about your project R-%d:

				%s

				Reply on your project's page:
				%s/client/requests/%d
				""".formatted(firstName, requestId, quoted(message), publicUrl, requestId));
	}

	/** To Anna: a client wrote on their project. */
	public void messageFromClient(String adminEmail, String clientName, long requestId, String message) {
		send(adminEmail, "New message from " + clientName + " about R-" + requestId, """
				%s wrote about R-%d:

				%s

				%s/admin/requests/%d
				""".formatted(clientName, requestId, quoted(message), publicUrl, requestId));
	}

	/** To Anna: a visitor used the contact form. */
	public void contactMessage(String adminEmail, String name, String fromEmail, String phone, String message) {
		String contact = fromEmail + (phone == null ? "" : ", " + phone);
		send(adminEmail, "Website message from " + name, """
				%s (%s) wrote from the contact form:

				%s

				Reply to them directly, then mark it handled:
				%s/admin/inbox
				""".formatted(name, contact, quoted(message), publicUrl));
	}

	/** To a client whose account Anna created (a phone customer): a link to choose their password. */
	public void accountCreated(String email, String firstName, String link) {
		send(email, "Your " + BUSINESS + " account", """
				Hi %s,

				Anna created an account for you, so you can follow your project online: quotes, your
				installation date and invoices. To choose your password, open this link within 7 days:

				%s
				""".formatted(firstName, link));
	}

	private static String quoted(String message) {
		return message.lines().map(line -> "> " + line).reduce((a, b) -> a + "\n" + b).orElse("");
	}

	private void send(String to, String subject, String body) {
		Runnable email = () -> mailer.send(to, subject, body + "\n" + BUSINESS + "\n" + phone + "\n");
		if (TransactionSynchronizationManager.isSynchronizationActive()) {
			TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
				@Override
				public void afterCommit() {
					email.run();
				}
			});
		}
		else {
			email.run();
		}
	}

	public static String money(BigDecimal amount) {
		return NumberFormat.getCurrencyInstance(Locale.US).format(amount);
	}
}
