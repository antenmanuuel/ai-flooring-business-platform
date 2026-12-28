package com.annajohnson.flooring.web;

import static com.annajohnson.flooring.web.FormFields.optionalText;
import static com.annajohnson.flooring.web.FormFields.text;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import com.annajohnson.flooring.auth.AuthInterceptor;
import com.annajohnson.flooring.client.ClientRow;
import com.annajohnson.flooring.project.Invoice;
import com.annajohnson.flooring.project.InvoiceRepository;
import com.annajohnson.flooring.project.Message;
import com.annajohnson.flooring.project.MessageRepository;
import com.annajohnson.flooring.project.OrderRepository;
import com.annajohnson.flooring.project.ProjectWorkflow;
import com.annajohnson.flooring.project.Quote;
import com.annajohnson.flooring.project.QuoteRepository;
import com.annajohnson.flooring.project.WorkOrder;
import com.annajohnson.flooring.request.RequestDetails;
import com.annajohnson.flooring.request.RequestRepository;
import com.annajohnson.flooring.request.RequestSummary;
import com.annajohnson.flooring.upload.ImageStorage;


/** A client's quote requests. Every path here needs a logged-in client (enforced in WebConfig). */
@RestController
@RequestMapping("/api/client/requests")
public class ClientRequestController {

	private static final String NOT_FOUND = "Project not found.";

	private final RequestRepository requests;
	private final RequestForms forms;
	private final ImageStorage images;
	private final QuoteRepository quotes;
	private final OrderRepository orders;
	private final InvoiceRepository invoices;
	private final MessageRepository messages;
	private final ProjectWorkflow workflow;

	public ClientRequestController(RequestRepository requests, RequestForms forms, ImageStorage images,
			QuoteRepository quotes, OrderRepository orders, InvoiceRepository invoices, MessageRepository messages,
			ProjectWorkflow workflow) {
		this.requests = requests;
		this.forms = forms;
		this.images = images;
		this.quotes = quotes;
		this.orders = orders;
		this.invoices = invoices;
		this.messages = messages;
		this.workflow = workflow;
	}

	public record CreatedResponse(long id) {
	}

	/**
	 * Sends a quote request. multipart/form-data: "data" holds the form as JSON and "photos" holds
	 * up to 5 image files. Nothing is saved unless the whole form is valid.
	 */
	@PostMapping
	public ResponseEntity<CreatedResponse> create(@RequestAttribute(AuthInterceptor.CURRENT_CLIENT) ClientRow client,
			@RequestParam("data") String data,
			@RequestParam(value = "photos", required = false) List<MultipartFile> photos) {
		RequestForms.Checked form = forms.check(client.id(), data, photos, 0);
		long id = forms.withSavedPhotos(form.photos(), urls -> requests.insert(form.request(), urls));
		return ResponseEntity.status(HttpStatus.CREATED).body(new CreatedResponse(id));
	}

	/**
	 * Changes a request that's still waiting for a quote: the same form as sending one, plus "keepPhotos" in the
	 * JSON (the URLs of current photos to keep; the others are removed) and any new "photos".
	 */
	@PutMapping("/{id}")
	public ResponseEntity<Void> update(@RequestAttribute(AuthInterceptor.CURRENT_CLIENT) ClientRow client,
			@PathVariable String id, @RequestParam("data") String data,
			@RequestParam(value = "photos", required = false) List<MultipartFile> photos) {
		long requestId = PathIds.parse(id, NOT_FOUND);
		List<String> keep = new ArrayList<>();
		RequestForms.Checked form = forms.check(client.id(), data, photos, 0);
		if (form.form().get("keepPhotos") instanceof List<?> urls) {
			urls.forEach(url -> keep.add(String.valueOf(url)));
		}
		if (keep.size() + form.photos().size() > ImageStorage.MAX_REQUEST_PHOTOS) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "Please fix the highlighted fields.",
					Map.of("photos", "You can add up to " + ImageStorage.MAX_REQUEST_PHOTOS + " photos."));
		}
		List<String> removed = forms.withSavedPhotos(form.photos(),
				urls -> workflow.updateRequest(client.id(), requestId, form.request(), keep, urls));
		images.deleteAll(removed); // after the change is saved
		return ResponseEntity.noContent().build();
	}

	/** The logged-in client's requests, newest first, for "Your projects". */
	@GetMapping
	public Map<String, List<RequestSummary>> list(@RequestAttribute(AuthInterceptor.CURRENT_CLIENT) ClientRow client) {
		return Map.of("requests", requests.findSummariesByClient(client.id()));
	}

	/** Everything the client sees about one project: the request, Anna's quotes, the order, its invoice and messages. */
	public record ProjectResponse(RequestDetails request, List<Quote> quotes, WorkOrder order, Invoice invoice,
			List<Message> messages) {
	}

	/**
	 * One of the client's own requests, with its rooms and photos, every quote (newest first), the order (without
	 * Anna's notes) and its invoice with payments.
	 */
	@GetMapping("/{id}")
	public ProjectResponse get(@RequestAttribute(AuthInterceptor.CURRENT_CLIENT) ClientRow client,
			@PathVariable String id) {
		RequestDetails request = requests.findForClient(PathIds.parse(id, NOT_FOUND), client.id())
			.orElseThrow(() -> ApiException.notFound(NOT_FOUND));
		WorkOrder order = orders.findByRequest(request.id()).map(WorkOrder::withoutNotes).orElse(null);
		Invoice invoice = order == null ? null : invoices.findOpenForOrder(order.id()).orElse(null);
		return new ProjectResponse(request, quotes.findByRequest(request.id()), order, invoice,
				messages.findByRequest(request.id()));
	}

	/** Body: { body }. The client writes to Anna about this project; she's emailed. Returns the thread. */
	@PostMapping("/{id}/messages")
	public ResponseEntity<Map<String, List<Message>>> postMessage(
			@RequestAttribute(AuthInterceptor.CURRENT_CLIENT) ClientRow client, @PathVariable String id,
			@RequestBody(required = false) Map<String, Object> body) {
		long requestId = PathIds.parse(id, NOT_FOUND);
		String text = AdminQuoteController.readMessage(body);
		workflow.messageFromClient(client.id(), requestId, text);
		return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("messages", messages.findByRequest(requestId)));
	}

	/** The client has seen Anna's messages on this project. */
	@PostMapping("/{id}/messages/read")
	public ResponseEntity<Void> readMessages(@RequestAttribute(AuthInterceptor.CURRENT_CLIENT) ClientRow client,
			@PathVariable String id) {
		workflow.clientReadMessages(client.id(), PathIds.parse(id, NOT_FOUND));
		return ResponseEntity.noContent().build();
	}

	/**
	 * Body: { quoteId, action: 'accept' | 'decline' | 'counter', message? }. The answer to the open quote, which must
	 * be {@code quoteId} (409 if Anna has sent a newer one); asking for changes (counter) needs a message. Accepting
	 * creates the order. Anna is emailed.
	 */
	@PostMapping("/{id}/answer")
	public ResponseEntity<Void> answer(@RequestAttribute(AuthInterceptor.CURRENT_CLIENT) ClientRow client,
			@PathVariable String id, @RequestBody(required = false) Map<String, Object> body) {
		Map<String, Object> b = body == null ? Map.of() : body;
		Map<String, String> errors = new LinkedHashMap<>();
		String action = text(b.get("action"));
		if (!List.of("accept", "decline", "counter").contains(action)) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "Choose accept, decline or counter.");
		}
		String message = optionalText(errors, "message", b.get("message"), "Message", 2000);
		if ("counter".equals(action) && message == null && !errors.containsKey("message")) {
			errors.put("message", "Tell Anna what you'd like changed.");
		}
		FormFields.check(errors);
		long quoteId = FormFields.readId(b.get("quoteId"));
		if (quoteId == 0) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "Which quote is this answer for?");
		}
		workflow.answerQuote(client.id(), PathIds.parse(id, NOT_FOUND), quoteId, action, message);
		return ResponseEntity.noContent().build();
	}

	/** Cancels a request that hasn't been accepted yet. Anna is emailed. */
	@PostMapping("/{id}/cancel")
	public ResponseEntity<Void> cancel(@RequestAttribute(AuthInterceptor.CURRENT_CLIENT) ClientRow client,
			@PathVariable String id) {
		workflow.cancelRequest(client.id(), PathIds.parse(id, NOT_FOUND));
		return ResponseEntity.noContent().build();
	}
}
