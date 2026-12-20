package com.annajohnson.flooring.web;

import static com.annajohnson.flooring.web.FormFields.optionalText;
import static com.annajohnson.flooring.web.FormFields.readDate;
import static com.annajohnson.flooring.web.FormFields.readId;
import static com.annajohnson.flooring.web.FormFields.readNumber;
import static com.annajohnson.flooring.web.FormFields.requiredText;
import static com.annajohnson.flooring.web.FormFields.text;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import com.annajohnson.flooring.BusinessTime;
import com.annajohnson.flooring.auth.AuthInterceptor;
import com.annajohnson.flooring.client.ClientRow;
import com.annajohnson.flooring.product.ProductRepository;
import com.annajohnson.flooring.project.Invoice;
import com.annajohnson.flooring.project.InvoiceRepository;
import com.annajohnson.flooring.project.OrderRepository;
import com.annajohnson.flooring.project.ProjectWorkflow;
import com.annajohnson.flooring.project.Quote;
import com.annajohnson.flooring.project.QuoteRepository;
import com.annajohnson.flooring.project.WorkOrder;
import com.annajohnson.flooring.request.NewRequest;
import com.annajohnson.flooring.request.RequestDetails;
import com.annajohnson.flooring.request.RequestRepository;
import com.annajohnson.flooring.request.RequestSummary;
import com.annajohnson.flooring.upload.ImageStorage;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

/** A client's quote requests. Every path here needs a logged-in client (enforced in WebConfig). */
@RestController
@RequestMapping("/api/client/requests")
public class ClientRequestController {

	private static final List<String> PATTERNS = List.of("Straight", "Diagonal", "Herringbone", "Chevron");
	private static final int MAX_ROOMS = 20;
	static final String PAST_DATE = "The installation date can't be in the past.";
	private static final String NOT_FOUND = "Project not found.";
	private static final BigDecimal MAX_AREA = new BigDecimal("9999999.99");

	private final RequestRepository requests;
	private final ProductRepository products;
	private final ImageStorage images;
	private final JsonMapper json;
	private final BusinessTime businessTime;
	private final QuoteRepository quotes;
	private final OrderRepository orders;
	private final InvoiceRepository invoices;
	private final ProjectWorkflow workflow;

	public ClientRequestController(RequestRepository requests, ProductRepository products, ImageStorage images,
			JsonMapper json, BusinessTime businessTime, QuoteRepository quotes, OrderRepository orders,
			InvoiceRepository invoices, ProjectWorkflow workflow) {
		this.requests = requests;
		this.products = products;
		this.images = images;
		this.json = json;
		this.businessTime = businessTime;
		this.quotes = quotes;
		this.orders = orders;
		this.invoices = invoices;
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
		Map<String, Object> form;
		try {
			form = json.readValue(data, Map.class);
		}
		catch (JacksonException ex) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "Invalid request.");
		}
		if (form == null) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "Invalid request.");
		}

		Map<String, String> errors = new LinkedHashMap<>();
		NewRequest request = validate(client.id(), form, errors);

		List<MultipartFile> files = photos == null ? List.of() : photos.stream().filter(f -> !f.isEmpty()).toList();
		if (files.size() > ImageStorage.MAX_REQUEST_PHOTOS) {
			errors.put("photos", "You can add up to " + ImageStorage.MAX_REQUEST_PHOTOS + " photos.");
		}
		else {
			for (MultipartFile file : files) {
				String problem = images.problemWith(file);
				if (problem != null) {
					errors.put("photos", problem);
					break;
				}
			}
		}

		if (!errors.isEmpty()) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "Please fix the highlighted fields.", errors);
		}

		List<String> photoUrls = new ArrayList<>();
		try {
			for (MultipartFile file : files) {
				photoUrls.add(images.save(ImageStorage.REQUESTS, file));
			}
			long id = requests.insert(request, photoUrls);
			return ResponseEntity.status(HttpStatus.CREATED).body(new CreatedResponse(id));
		}
		catch (RuntimeException ex) {
			images.deleteAll(photoUrls); // don't keep photos for a request that wasn't saved
			throw ex;
		}
	}

	/** The logged-in client's requests, newest first, for "Your projects". */
	@GetMapping
	public Map<String, List<RequestSummary>> list(@RequestAttribute(AuthInterceptor.CURRENT_CLIENT) ClientRow client) {
		return Map.of("requests", requests.findSummariesByClient(client.id()));
	}

	/** Everything the client sees about one project: the request, Anna's quotes, the order and its invoice. */
	public record ProjectResponse(RequestDetails request, List<Quote> quotes, WorkOrder order, Invoice invoice) {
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
		return new ProjectResponse(request, quotes.findByRequest(request.id()), order, invoice);
	}

	/**
	 * Body: { action: 'accept' | 'decline' | 'counter', message? }. The answer to the open quote; asking for changes
	 * (counter) needs a message. Accepting creates the order. Anna is emailed.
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
		workflow.answerQuote(client.id(), PathIds.parse(id, NOT_FOUND), action, message);
		return ResponseEntity.noContent().build();
	}

	/**
	 * Body: { address, preferredDate?, budget?, notes? }, checked like the request form. Only while the request is
	 * waiting for a first quote.
	 */
	@PatchMapping("/{id}")
	public ResponseEntity<Void> updateDetails(@RequestAttribute(AuthInterceptor.CURRENT_CLIENT) ClientRow client,
			@PathVariable String id, @RequestBody(required = false) Map<String, Object> body) {
		Map<String, Object> b = body == null ? Map.of() : body;
		Map<String, String> errors = new LinkedHashMap<>();
		String address = requiredText(errors, "address", b.get("address"), "Service address", 255);
		LocalDate preferredDate = readDate(errors, "preferredDate", b.get("preferredDate"), businessTime.today(),
				PAST_DATE);
		BigDecimal budget = readNumber(errors, "budget", b.get("budget"), "Budget", new BigDecimal("99999999.99"));
		String notes = optionalText(errors, "notes", b.get("notes"), "Notes", 2000);
		FormFields.check(errors);
		workflow.updateRequestDetails(client.id(), PathIds.parse(id, NOT_FOUND), address, preferredDate, budget, notes);
		return ResponseEntity.noContent().build();
	}

	/** Cancels a request that hasn't been accepted yet. Anna is emailed. */
	@PostMapping("/{id}/cancel")
	public ResponseEntity<Void> cancel(@RequestAttribute(AuthInterceptor.CURRENT_CLIENT) ClientRow client,
			@PathVariable String id) {
		workflow.cancelRequest(client.id(), PathIds.parse(id, NOT_FOUND));
		return ResponseEntity.noContent().build();
	}

	/**
	 * Checks the whole form, adding messages to {@code errors}; room fields are named like
	 * "rooms.0.name" so the form can show each one under its input.
	 */
	private NewRequest validate(long clientId, Map<String, Object> form, Map<String, String> errors) {
		String address = text(form.get("address"));
		if (address.isEmpty()) errors.put("address", "Service address is required.");
		else if (address.length() > 255) errors.put("address", "Service address must be 255 characters or fewer.");

		LocalDate preferredDate = readDate(errors, "preferredDate", form.get("preferredDate"), businessTime.today(),
				PAST_DATE);

		BigDecimal budget = readNumber(errors, "budget", form.get("budget"), "Budget", new BigDecimal("99999999.99"));

		String notes = text(form.get("notes"));
		if (notes.length() > 2000) errors.put("notes", "Notes must be 2000 characters or fewer.");

		List<?> rawRooms = form.get("rooms") instanceof List<?> list ? list : List.of();
		if (rawRooms.isEmpty()) errors.put("rooms", "Add at least one room.");
		else if (rawRooms.size() > MAX_ROOMS) errors.put("rooms", "You can add up to " + MAX_ROOMS + " rooms.");

		List<NewRequest.Room> rooms = new ArrayList<>();
		for (int i = 0; i < Math.min(rawRooms.size(), MAX_ROOMS); i++) {
			Map<?, ?> room = rawRooms.get(i) instanceof Map<?, ?> map ? map : Map.of();
			rooms.add(validateRoom(errors, "rooms." + i + ".", room));
		}

		// Every chosen product must still be in the catalog.
		Set<Long> productIds = new LinkedHashSet<>();
		rooms.forEach(room -> {
			if (room.productId() > 0) productIds.add(room.productId());
		});
		Set<Long> existing = products.findExistingIds(productIds);
		for (int i = 0; i < rooms.size(); i++) {
			long productId = rooms.get(i).productId();
			if (productId > 0 && !existing.contains(productId)) {
				errors.put("rooms." + i + ".productId", "This product is no longer available. Choose another.");
			}
		}

		return new NewRequest(clientId, address, preferredDate, budget, notes.isEmpty() ? null : notes, rooms);
	}

	private NewRequest.Room validateRoom(Map<String, String> errors, String prefix, Map<?, ?> room) {
		String name = text(room.get("name"));
		if (name.isEmpty()) errors.put(prefix + "name", "Room name is required.");
		else if (name.length() > 100) errors.put(prefix + "name", "Room name must be 100 characters or fewer.");

		long productId = readId(room.get("productId"));
		if (productId <= 0) errors.put(prefix + "productId", "Choose a flooring product.");

		int errorCount = errors.size();
		BigDecimal length = readNumber(errors, prefix + "length", room.get("length"), "Length", new BigDecimal("99999.99"));
		BigDecimal width = readNumber(errors, prefix + "width", room.get("width"), "Width", new BigDecimal("99999.99"));
		BigDecimal area = readNumber(errors, prefix + "area", room.get("area"), "Area", MAX_AREA);
		boolean numbersOk = errors.size() == errorCount;

		// The total area wins if it was typed in; otherwise length × width.
		BigDecimal areaSqft = null;
		if (area != null) areaSqft = area;
		else if (length != null && width != null) areaSqft = length.multiply(width).setScale(2, RoundingMode.HALF_UP);
		if (numbersOk) {
			if (areaSqft == null || areaSqft.signum() <= 0) {
				errors.put(prefix + "area", "Enter the length and width, or the total area.");
			}
			else if (areaSqft.compareTo(MAX_AREA) > 0) {
				errors.put(prefix + "area", "Area is too large.");
			}
		}

		String currentFlooring = text(room.get("currentFlooring"));
		if (currentFlooring.length() > 100) {
			errors.put(prefix + "currentFlooring", "Current flooring must be 100 characters or fewer.");
		}

		String pattern = text(room.get("pattern"));
		if (pattern.isEmpty()) pattern = "Straight";
		if (!PATTERNS.contains(pattern)) errors.put(prefix + "pattern", "Choose a valid installation pattern.");

		return new NewRequest.Room(name, productId, length, width, areaSqft,
				currentFlooring.isEmpty() ? null : currentFlooring, Boolean.TRUE.equals(room.get("removeExisting")),
				pattern);
	}
}
