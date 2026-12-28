package com.annajohnson.flooring.project;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Consumer;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.annajohnson.flooring.BusinessTime;
import com.annajohnson.flooring.client.ClientRepository;
import com.annajohnson.flooring.mail.Emails;
import com.annajohnson.flooring.request.NewRequest;
import com.annajohnson.flooring.request.RequestRepository;
import com.annajohnson.flooring.request.RequestState;
import com.annajohnson.flooring.web.ApiException;

/**
 * Every step of a project after the quote request, with its rules. Each step runs in one transaction with the
 * request row locked (RequestRepository.lockState), so two changes to the same project can't interleave, and its
 * email goes out only if the change was saved.
 *
 * <pre>
 * Request status:  pending --quote--> quoted --client asks for changes--> countered --revised quote--> quoted
 *                  quoted --accept--> accepted (creates the order)    quoted --decline--> rejected
 *                  pending/quoted/countered --client cancels--> canceled, --Anna declines--> rejected
 * </pre>
 */
@Service
public class ProjectWorkflow {

	/** Request statuses still open for a (new) quote. */
	private static final Set<String> OPEN = Set.of("pending", "quoted", "countered");
	public static final Set<String> ORDER_STATUSES = Set.of("unscheduled", "scheduled", "in_progress", "completed",
			"canceled");

	private final RequestRepository requests;
	private final QuoteRepository quotes;
	private final OrderRepository orders;
	private final InvoiceRepository invoices;
	private final ClientRepository clients;
	private final MessageRepository messages;
	private final Emails emails;
	private final BusinessTime businessTime;

	public ProjectWorkflow(RequestRepository requests, QuoteRepository quotes, OrderRepository orders,
			InvoiceRepository invoices, ClientRepository clients, MessageRepository messages, Emails emails,
			BusinessTime businessTime) {
		this.requests = requests;
		this.quotes = quotes;
		this.orders = orders;
		this.invoices = invoices;
		this.clients = clients;
		this.messages = messages;
		this.emails = emails;
		this.businessTime = businessTime;
	}

	// ---- Anna ----

	/** Sends a quote (or a revised one, which replaces the open quote) and emails the client. */
	@Transactional
	public long sendQuote(long requestId, NewQuote quote) {
		RequestState request = lockForAdmin(requestId);
		if (!OPEN.contains(request.status())) {
			throw conflict("This request is " + describe(request.status()) + ", so it can't be quoted.");
		}
		boolean revised = !"pending".equals(request.status());
		long quoteId = quotes.insert(requestId, quote);
		requests.setStatus(requestId, "quoted");
		emails.quoteSent(request.email(), request.firstName(), requestId, quote.total(), revised);
		return quoteId;
	}

	/** Anna turns a request down (with an optional reason shown to the client). */
	@Transactional
	public void declineRequest(long requestId, String reason) {
		RequestState request = lockForAdmin(requestId);
		if (!OPEN.contains(request.status())) {
			throw conflict("This request is " + describe(request.status()) + ", so it can't be declined.");
		}
		quotes.withdrawOpen(requestId);
		requests.decline(requestId, reason);
		emails.requestDeclined(request.email(), request.firstName(), requestId, reason);
	}

	/**
	 * Changes an order. A null argument leaves that field as it is; an empty installation date clears it. Setting a
	 * date on an unscheduled order schedules it, and clearing it unschedules it. The client is emailed when their
	 * installation date is set or changes.
	 */
	@Transactional
	public WorkOrder updateOrder(long orderId, String newStatus, LocalDate newDate, boolean clearDate, String newNotes) {
		RequestState request = lockForOrder(orderId);
		WorkOrder order = orders.findById(orderId).orElseThrow(); // read after locking
		String status = newStatus != null ? newStatus : order.status();
		LocalDate date = clearDate ? null
				: newDate != null ? newDate : order.installDate() == null ? null : LocalDate.parse(order.installDate());
		String notes = newNotes != null ? (newNotes.isEmpty() ? null : newNotes) : order.notes();

		// Moving an order back to unscheduled takes its date off, so a later edit can't schedule it again by itself.
		if ("unscheduled".equals(newStatus)) date = null;
		if (newStatus == null && "unscheduled".equals(status) && date != null) status = "scheduled";
		if (newStatus == null && "scheduled".equals(status) && date == null) status = "unscheduled";
		if ("scheduled".equals(status) && date == null) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "Please fix the highlighted fields.",
					Map.of("installDate", "Choose an installation date to schedule the order."));
		}
		if ("canceled".equals(status) && !"canceled".equals(order.status())
				&& invoices.findOpenForOrder(orderId).isPresent()) {
			throw conflict("This order has an open invoice. Void it before canceling the order.");
		}

		orders.update(orderId, status, date, notes);
		boolean dateChanged = !Objects.equals(date == null ? null : date.toString(), order.installDate());
		if (dateChanged && date != null && !Set.of("completed", "canceled").contains(status)) {
			emails.installationScheduled(request.email(), request.firstName(), order.requestId(), date);
		}
		return orders.findById(orderId).orElseThrow();
	}

	/** Bills an order for its accepted quote's total and emails the client. */
	@Transactional
	public long createInvoice(long orderId, LocalDate dueDate) {
		RequestState request = lockForOrder(orderId);
		WorkOrder order = orders.findById(orderId).orElseThrow(); // read after locking
		if ("canceled".equals(order.status())) {
			throw conflict("This order is canceled, so it can't be billed.");
		}
		if (invoices.findOpenForOrder(orderId).isPresent()) {
			throw conflict("This order already has an invoice. Void it first to issue a new one.");
		}
		long invoiceId = invoices.insert(orderId, order.total(), dueDate);
		emails.invoiceIssued(request.email(), request.firstName(), order.requestId(), invoiceId, order.total(), dueDate);
		return invoiceId;
	}

	/** Records money received. It can't be more than what's still owed. */
	@Transactional
	public void recordPayment(long invoiceId, BigDecimal amount, String method, LocalDate paidOn, String note) {
		Invoice invoice = lockInvoice(invoiceId);
		if ("void".equals(invoice.status())) {
			throw conflict("This invoice is void, so payments can't be recorded on it.");
		}
		if (amount.compareTo(invoice.balance()) > 0) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "Please fix the highlighted fields.", Map.of("amount",
					"That's more than the " + Emails.money(invoice.balance()) + " still owed."));
		}
		invoices.addPayment(invoiceId, amount, method, paidOn, note);
	}

	@Transactional
	public void deletePayment(long invoiceId, long paymentId) {
		Invoice invoice = lockInvoice(invoiceId);
		if ("void".equals(invoice.status())) {
			throw conflict("This invoice is void.");
		}
		if (!invoices.deletePayment(invoiceId, paymentId)) {
			throw ApiException.notFound("Payment not found.");
		}
	}

	/** Voids an invoice that has no payments (so a corrected one can be issued). */
	@Transactional
	public void voidInvoice(long invoiceId) {
		Invoice invoice = lockInvoice(invoiceId);
		if ("void".equals(invoice.status())) {
			return;
		}
		if (invoice.paid().signum() > 0) {
			throw conflict("This invoice has payments. Remove them before voiding it.");
		}
		invoices.voidInvoice(invoiceId);
	}

	// ---- The client ----

	/**
	 * The client's answer to their open quote: accept (creates the order), decline, or counter (ask for changes,
	 * with a message). Anna is emailed.
	 */
	@Transactional
	public void answerQuote(long clientId, long requestId, long quoteId, String action, String message) {
		RequestState request = lockForClient(clientId, requestId);
		Quote quote = "quoted".equals(request.status()) ? quotes.findSent(requestId).orElse(null) : null;
		if (quote == null) {
			throw conflict("There's no quote waiting for your answer on this project.");
		}
		// The answer is for the quote the client was looking at; if Anna has sent a newer one since, they see it first.
		if (quote.id() != quoteId) {
			throw conflict("Anna has sent a newer quote. Please look it over before answering.");
		}
		switch (action) {
			case "accept" -> {
				// An expired quote can't be accepted, but the client can still ask for a new one or decline it.
				if (quote.validUntil() != null && LocalDate.parse(quote.validUntil()).isBefore(businessTime.today())) {
					throw conflict("This quote has expired. Please ask Anna for a new one.");
				}
				quotes.respond(quote.id(), "accepted", message);
				requests.setStatus(requestId, "accepted");
				orders.insert(requestId, quote.id());
			}
			case "decline" -> {
				quotes.respond(quote.id(), "declined", message);
				requests.setStatus(requestId, "rejected");
			}
			default -> { // counter
				quotes.respond(quote.id(), "countered", message);
				requests.setStatus(requestId, "countered");
			}
		}
		String past = switch (action) {
			case "accept" -> "accepted";
			case "decline" -> "declined";
			default -> "countered";
		};
		notifyAdmins(admin -> emails.quoteAnswered(admin, request.clientName(), requestId, past, message));
	}

	/** The client cancels a request that hasn't been accepted yet. Anna is emailed. */
	@Transactional
	public void cancelRequest(long clientId, long requestId) {
		RequestState request = lockForClient(clientId, requestId);
		if ("accepted".equals(request.status())) {
			throw conflict("This project has been accepted, so it can't be canceled here. Please call Anna.");
		}
		if (!OPEN.contains(request.status())) {
			throw conflict("This request is already " + describe(request.status()) + ".");
		}
		quotes.withdrawOpen(requestId);
		requests.setStatus(requestId, "canceled");
		notifyAdmins(admin -> emails.requestCanceled(admin, request.clientName(), requestId));
	}

	/**
	 * The client changes their request (details, rooms and photos), which they can until Anna sends a quote.
	 * {@code keptPhotos} must be photos already on the request. Returns the removed photos' URLs, to delete the files
	 * once this has committed.
	 */
	@Transactional
	public List<String> updateRequest(long clientId, long requestId, NewRequest changed, List<String> keptPhotos,
			List<String> newPhotos) {
		RequestState request = lockForClient(clientId, requestId);
		if (!"pending".equals(request.status())) {
			throw conflict("Only requests still waiting for a quote can be changed. Please ask Anna about changes.");
		}
		if (!requests.findPhotos(requestId).containsAll(keptPhotos)) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "Some of those photos aren't on this request.");
		}
		return requests.replace(requestId, changed, keptPhotos, newPhotos);
	}

	// ---- Messages ----

	/** Anna writes on a project's thread; the client is emailed. */
	@Transactional
	public void messageFromAdmin(long requestId, String body) {
		RequestState request = lockForAdmin(requestId);
		messages.insert(requestId, "admin", body);
		emails.messageFromAnna(request.email(), request.firstName(), requestId, body);
	}

	/** The client writes on their project's thread; Anna is emailed. */
	@Transactional
	public void messageFromClient(long clientId, long requestId, String body) {
		RequestState request = lockForClient(clientId, requestId);
		messages.insert(requestId, "client", body);
		notifyAdmins(admin -> emails.messageFromClient(admin, request.clientName(), requestId, body));
	}

	/** The client opened their project: Anna's messages count as read (a 404 if it isn't theirs). */
	@Transactional
	public void clientReadMessages(long clientId, long requestId) {
		lockForClient(clientId, requestId);
		messages.markRead(requestId, "client");
	}

	// ---- Helpers ----

	private RequestState lockForAdmin(long requestId) {
		return requests.lockState(requestId).orElseThrow(() -> ApiException.notFound("Request not found."));
	}

	/** The same 404 whether the request doesn't exist or belongs to someone else. */
	private RequestState lockForClient(long clientId, long requestId) {
		return requests.lockState(requestId)
			.filter(r -> r.clientId() == clientId)
			.orElseThrow(() -> ApiException.notFound("Project not found."));
	}

	private RequestState lockForOrder(long orderId) {
		WorkOrder order = orders.findById(orderId).orElseThrow(() -> ApiException.notFound("Order not found."));
		return requests.lockState(order.requestId()).orElseThrow();
	}

	private Invoice lockInvoice(long invoiceId) {
		Invoice invoice = invoices.findById(invoiceId).orElseThrow(() -> ApiException.notFound("Invoice not found."));
		requests.lockState(invoice.requestId());
		return invoices.findById(invoiceId).orElseThrow(); // re-read now that it's locked
	}

	private void notifyAdmins(Consumer<String> email) {
		clients.findAdminEmails().forEach(email);
	}

	private static ApiException conflict(String message) {
		return new ApiException(HttpStatus.CONFLICT, message);
	}

	private static String describe(String status) {
		return switch (status) {
			case "accepted" -> "accepted";
			case "rejected" -> "declined";
			case "canceled" -> "canceled";
			default -> status;
		};
	}
}
