package com.annajohnson.flooring.web;

import static com.annajohnson.flooring.web.FormFields.optionalText;
import static com.annajohnson.flooring.web.FormFields.readDate;
import static com.annajohnson.flooring.web.FormFields.readNumber;
import static com.annajohnson.flooring.web.FormFields.requiredText;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.annajohnson.flooring.BusinessTime;
import com.annajohnson.flooring.project.Invoice;
import com.annajohnson.flooring.project.InvoiceRepository;
import com.annajohnson.flooring.project.Message;
import com.annajohnson.flooring.project.MessageRepository;
import com.annajohnson.flooring.project.NewQuote;
import com.annajohnson.flooring.project.OrderRepository;
import com.annajohnson.flooring.project.ProjectWorkflow;
import com.annajohnson.flooring.project.Quote;
import com.annajohnson.flooring.project.QuoteItem;
import com.annajohnson.flooring.project.QuoteRepository;
import com.annajohnson.flooring.project.WorkOrder;
import com.annajohnson.flooring.request.RequestDetails;
import com.annajohnson.flooring.request.RequestRepository;

/** Anna's view of one request, and quoting or declining it. Admin only (WebConfig). */
@RestController
@RequestMapping("/api/admin/requests")
public class AdminQuoteController {

	static final Set<String> ITEM_KINDS = Set.of("material", "labor", "removal", "other");
	static final int MAX_ITEMS = 50;
	private static final String NOT_FOUND = "Request not found.";
	private static final BigDecimal MAX_QUANTITY = new BigDecimal("999999.99");
	private static final BigDecimal MAX_PRICE = new BigDecimal("9999999.99");
	private static final BigDecimal MAX_TAX_RATE = new BigDecimal("25");
	/** The largest amount the database's money columns hold (DECIMAL(10,2)). */
	static final BigDecimal MAX_AMOUNT = new BigDecimal("99999999.99");

	private final RequestRepository requests;
	private final QuoteRepository quotes;
	private final OrderRepository orders;
	private final InvoiceRepository invoices;
	private final MessageRepository messages;
	private final ProjectWorkflow workflow;
	private final BusinessTime businessTime;

	public AdminQuoteController(RequestRepository requests, QuoteRepository quotes, OrderRepository orders,
			InvoiceRepository invoices, MessageRepository messages, ProjectWorkflow workflow, BusinessTime businessTime) {
		this.requests = requests;
		this.quotes = quotes;
		this.orders = orders;
		this.invoices = invoices;
		this.messages = messages;
		this.workflow = workflow;
		this.businessTime = businessTime;
	}

	/**
	 * Everything about one project: the request, every quote (newest first), the order, its invoice, and the
	 * messages with the client (oldest first).
	 */
	public record ProjectResponse(RequestDetails request, List<Quote> quotes, WorkOrder order, Invoice invoice,
			List<Message> messages) {
	}

	public record CreatedResponse(long id) {
	}

	@GetMapping("/{id}")
	public ProjectResponse get(@PathVariable String id) {
		long requestId = PathIds.parse(id, NOT_FOUND);
		RequestDetails request = requests.findWithClient(requestId).orElseThrow(() -> ApiException.notFound(NOT_FOUND));
		WorkOrder order = orders.findByRequest(requestId).orElse(null);
		Invoice invoice = order == null ? null : invoices.findOpenForOrder(order.id()).orElse(null);
		return new ProjectResponse(request, quotes.findByRequest(requestId), order, invoice,
				messages.findByRequest(requestId));
	}

	/** Body: { body }. Anna writes to the client on this project; they're emailed. Returns the thread. */
	@PostMapping("/{id}/messages")
	public ResponseEntity<Map<String, List<Message>>> postMessage(@PathVariable String id,
			@RequestBody(required = false) Map<String, Object> body) {
		long requestId = PathIds.parse(id, NOT_FOUND);
		String text = readMessage(body);
		workflow.messageFromAdmin(requestId, text);
		return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("messages", messages.findByRequest(requestId)));
	}

	/** Anna has seen the client's messages on this project. */
	@PostMapping("/{id}/messages/read")
	public ResponseEntity<Void> readMessages(@PathVariable String id) {
		messages.markRead(PathIds.parse(id, NOT_FOUND), "admin");
		return ResponseEntity.noContent().build();
	}

	/** A message's text: required, up to 4000 characters. */
	static String readMessage(Map<String, Object> body) {
		Map<String, String> errors = new LinkedHashMap<>();
		String text = requiredText(errors, "body", body == null ? null : body.get("body"), "Message", 4000);
		FormFields.check(errors);
		return text;
	}

	/**
	 * Body: { message?, validUntil? (yyyy-mm-dd), taxRate? (percent), items: [{ kind, description, quantity, unit,
	 * unitPrice }] }. Sends the quote (replacing an open one) and emails the client. Item fields are reported as
	 * "items.0.quantity" and so on.
	 */
	@PostMapping("/{id}/quotes")
	public ResponseEntity<CreatedResponse> sendQuote(@PathVariable String id,
			@RequestBody(required = false) Map<String, Object> body) {
		long requestId = PathIds.parse(id, NOT_FOUND);
		Map<String, Object> b = body == null ? Map.of() : body;
		Map<String, String> errors = new LinkedHashMap<>();
		String message = optionalText(errors, "message", b.get("message"), "Message", 2000);
		LocalDate validUntil = readDate(errors, "validUntil", b.get("validUntil"), businessTime.today(),
				"The quote can't expire in the past.");
		BigDecimal taxRate = readNumber(errors, "taxRate", b.get("taxRate"), "Tax rate", MAX_TAX_RATE);

		List<?> rawItems = b.get("items") instanceof List<?> list ? list : List.of();
		if (rawItems.isEmpty()) errors.put("items", "Add at least one line to the quote.");
		else if (rawItems.size() > MAX_ITEMS) errors.put("items", "A quote can have up to " + MAX_ITEMS + " lines.");
		List<QuoteItem> items = new ArrayList<>();
		for (int i = 0; i < Math.min(rawItems.size(), MAX_ITEMS); i++) {
			Map<?, ?> raw = rawItems.get(i) instanceof Map<?, ?> map ? map : Map.of();
			items.add(readItem(errors, "items." + i + ".", raw));
		}
		FormFields.check(errors);

		NewQuote quote = new NewQuote(message, validUntil, taxRate == null ? BigDecimal.ZERO : taxRate, items);
		// Each line and the total must fit the money columns, or saving would fail with a database error.
		for (int i = 0; i < items.size(); i++) {
			if (items.get(i).amount().compareTo(MAX_AMOUNT) > 0) {
				errors.put("items." + i + ".quantity", "This line comes to more than $99,999,999.99.");
			}
		}
		if (errors.isEmpty() && quote.total().compareTo(MAX_AMOUNT) > 0) {
			errors.put("items", "The quote total can't be more than $99,999,999.99.");
		}
		FormFields.check(errors);
		long quoteId = workflow.sendQuote(requestId, quote);
		return ResponseEntity.status(HttpStatus.CREATED).body(new CreatedResponse(quoteId));
	}

	/** Body: { reason? }. Turns the request down; the reason is shown to the client and emailed to them. */
	@PostMapping("/{id}/decline")
	public ResponseEntity<Void> decline(@PathVariable String id, @RequestBody(required = false) Map<String, Object> body) {
		Map<String, String> errors = new LinkedHashMap<>();
		String reason = optionalText(errors, "reason", body == null ? null : body.get("reason"), "Reason", 1000);
		FormFields.check(errors);
		workflow.declineRequest(PathIds.parse(id, NOT_FOUND), reason);
		return ResponseEntity.noContent().build();
	}

	private static QuoteItem readItem(Map<String, String> errors, String prefix, Map<?, ?> raw) {
		String kind = FormFields.text(raw.get("kind"));
		if (!ITEM_KINDS.contains(kind)) errors.put(prefix + "kind", "Choose material, labor, removal or other.");
		String description = requiredText(errors, prefix + "description", raw.get("description"), "Description", 255);
		BigDecimal quantity = readNumber(errors, prefix + "quantity", raw.get("quantity"), "Quantity", MAX_QUANTITY);
		if (quantity == null && !errors.containsKey(prefix + "quantity")) {
			errors.put(prefix + "quantity", "Quantity is required.");
		}
		else if (quantity != null && quantity.signum() <= 0) {
			errors.put(prefix + "quantity", "Quantity must be more than 0.");
		}
		String unit = requiredText(errors, prefix + "unit", raw.get("unit"), "Unit", 20);
		BigDecimal unitPrice = readNumber(errors, prefix + "unitPrice", raw.get("unitPrice"), "Unit price", MAX_PRICE);
		if (unitPrice == null && !errors.containsKey(prefix + "unitPrice")) {
			errors.put(prefix + "unitPrice", "Unit price is required.");
		}
		BigDecimal amount = quantity != null && unitPrice != null ? NewQuote.amount(quantity, unitPrice) : BigDecimal.ZERO;
		return new QuoteItem(kind, description, quantity, unit, unitPrice, amount);
	}
}
