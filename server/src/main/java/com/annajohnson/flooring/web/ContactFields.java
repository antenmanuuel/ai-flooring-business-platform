package com.annajohnson.flooring.web;

import static com.annajohnson.flooring.web.FormFields.requiredText;
import static com.annajohnson.flooring.web.FormFields.text;

import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * A client's name, email, address and phone, read and checked the same way at registration and when Anna edits a
 * client. Every field is required.
 */
record ContactFields(String firstName, String lastName, String email, String address, String city, String state,
		String zipCode, String country, String phone) {

	private static final Pattern EMAIL_PATTERN = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");
	// 7 to 20 characters: digits, spaces, and + ( ) - . e.g. (555) 123-4567
	private static final Pattern PHONE_PATTERN = Pattern.compile("^[0-9+()\\-. ]{7,20}$");
	// 3 to 10 letters, digits, spaces or dashes, so non-US postal codes work too, e.g. 48201 or 48201-1234
	private static final Pattern ZIP_PATTERN = Pattern.compile("^[A-Za-z0-9\\- ]{3,10}$");

	/** Reads the fields from a JSON body, adding a message to {@code errors} for each one that isn't valid. */
	static ContactFields read(Map<String, Object> body, Map<String, String> errors) {
		Map<String, Object> b = body == null ? Map.of() : body;
		String firstName = requiredText(errors, "firstName", b.get("firstName"), "First name", 50);
		String lastName = requiredText(errors, "lastName", b.get("lastName"), "Last name", 50);
		String email = text(b.get("email")).toLowerCase(Locale.ROOT);
		if (!EMAIL_PATTERN.matcher(email).matches()) errors.put("email", "Enter a valid email address.");
		else if (email.length() > 255) errors.put("email", "Email must be 255 characters or fewer.");
		String address = requiredText(errors, "address", b.get("address"), "Street address", 255);
		String city = requiredText(errors, "city", b.get("city"), "City", 100);
		String state = requiredText(errors, "state", b.get("state"), "State", 100);
		String zipCode = text(b.get("zipCode"));
		if (!ZIP_PATTERN.matcher(zipCode).matches()) errors.put("zipCode", "Enter a valid ZIP code.");
		String country = requiredText(errors, "country", b.get("country"), "Country", 100);
		String phone = text(b.get("phone"));
		if (!PHONE_PATTERN.matcher(phone).matches()) errors.put("phone", "Enter a valid phone number.");
		return new ContactFields(firstName, lastName, email, address, city, state, zipCode, country, phone);
	}
}
