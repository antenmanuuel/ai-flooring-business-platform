package com.annajohnson.flooring.web;

import static com.annajohnson.flooring.web.FormFields.readDate;
import static com.annajohnson.flooring.web.FormFields.readId;
import static com.annajohnson.flooring.web.FormFields.readNumber;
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
import java.util.function.Function;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.multipart.MultipartFile;

import com.annajohnson.flooring.BusinessTime;
import com.annajohnson.flooring.product.ProductRepository;
import com.annajohnson.flooring.request.NewRequest;
import com.annajohnson.flooring.upload.ImageStorage;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

/**
 * Reads and checks the quote request form, shared by the client's "Request a quote" (and editing it) and Anna's
 * requests for phone customers. The form arrives as multipart/form-data: "data" holds the fields as JSON and
 * "photos" the image files. Field messages are keyed like "rooms.0.name" so the form shows each under its input.
 */
@Component
class RequestForms {

	static final String PAST_DATE = "The installation date can't be in the past.";
	private static final List<String> PATTERNS = List.of("Straight", "Diagonal", "Herringbone", "Chevron");
	private static final int MAX_ROOMS = 20;
	private static final BigDecimal MAX_AREA = new BigDecimal("9999999.99");

	/** A checked form: the request, its "data" fields, and the new photo files. */
	record Checked(NewRequest request, Map<String, Object> form, List<MultipartFile> photos) {
	}

	private final ProductRepository products;
	private final ImageStorage images;
	private final JsonMapper json;
	private final BusinessTime businessTime;

	RequestForms(ProductRepository products, ImageStorage images, JsonMapper json, BusinessTime businessTime) {
		this.products = products;
		this.images = images;
		this.json = json;
		this.businessTime = businessTime;
	}

	/**
	 * Parses and checks the whole form for {@code clientId}; throws the usual 400 with every field message.
	 * {@code keptPhotos}: photos already on the request that stay (when editing), counted toward the limit.
	 */
	Checked check(long clientId, String data, List<MultipartFile> photos, int keptPhotos) {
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
		NewRequest request = validate(clientId, form, errors);

		List<MultipartFile> files = photos == null ? List.of() : photos.stream().filter(f -> !f.isEmpty()).toList();
		if (keptPhotos + files.size() > ImageStorage.MAX_REQUEST_PHOTOS) {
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
		FormFields.check(errors);
		return new Checked(request, form, files);
	}

	/**
	 * Saves the photo files, then runs {@code save} with their URLs. If that fails, the files are deleted again, so
	 * no photo is kept for a request that wasn't saved.
	 */
	<T> T withSavedPhotos(List<MultipartFile> files, Function<List<String>, T> save) {
		List<String> urls = new ArrayList<>();
		try {
			for (MultipartFile file : files) {
				urls.add(images.save(ImageStorage.REQUESTS, file));
			}
			return save.apply(urls);
		}
		catch (RuntimeException ex) {
			images.deleteAll(urls);
			throw ex;
		}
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
