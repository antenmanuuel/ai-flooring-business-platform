package com.annajohnson.flooring.web;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.Map;
import java.util.regex.Pattern;

import org.springframework.http.HttpStatus;

/**
 * Reads and checks values from JSON request bodies, adding a message to {@code errors} (field name to message) when
 * one isn't valid, so forms can show it under the input. Missing and blank values are allowed unless the caller
 * requires them.
 */
final class FormFields {

	// A plain number with at most 2 decimal places, e.g. 12, 12.5 or 12.50.
	private static final Pattern NUMBER_PATTERN = Pattern.compile("^\\d+(\\.\\d{1,2})?$");
	private static final Pattern DATE_PATTERN = Pattern.compile("^\\d{4}-\\d{2}-\\d{2}$");

	private FormFields() {
	}

	/** Trimmed text. Non-string values (numbers, null, missing) are treated as empty. */
	static String text(Object value) {
		return value instanceof String s ? s.strip() : "";
	}

	/** Optional text up to {@code max} characters; null when empty. */
	static String optionalText(Map<String, String> errors, String field, Object value, String label, int max) {
		String text = text(value);
		if (text.length() > max) {
			errors.put(field, label + " must be " + max + " characters or fewer.");
		}
		return text.isEmpty() ? null : text;
	}

	/** Required text up to {@code max} characters. */
	static String requiredText(Map<String, String> errors, String field, Object value, String label, int max) {
		String text = text(value);
		if (text.isEmpty()) errors.put(field, label + " is required.");
		else if (text.length() > max) errors.put(field, label + " must be " + max + " characters or fewer.");
		return text;
	}

	/** A positive whole number from a string like "3" or a JSON number, or 0. */
	static long readId(Object value) {
		String raw = value == null ? "" : String.valueOf(value).strip();
		try {
			return raw.matches("\\d{1,10}") ? Long.parseLong(raw) : 0;
		}
		catch (NumberFormatException ex) {
			return 0;
		}
	}

	/** An optional number with up to 2 decimal places, at most {@code max}. Null when empty or invalid. */
	static BigDecimal readNumber(Map<String, String> errors, String field, Object value, String label, BigDecimal max) {
		if (value == null || "".equals(value)) {
			return null;
		}
		String raw = String.valueOf(value).strip();
		if (!NUMBER_PATTERN.matcher(raw).matches()) {
			errors.put(field, label + " must be a number with up to 2 decimal places.");
			return null;
		}
		BigDecimal number = new BigDecimal(raw);
		if (number.compareTo(max) > 0) {
			errors.put(field, label + " is too large.");
			return null;
		}
		return number;
	}

	/**
	 * An optional yyyy-mm-dd date. With {@code earliest}, earlier dates are refused with {@code tooEarly}. Null when
	 * empty or invalid.
	 */
	static LocalDate readDate(Map<String, String> errors, String field, Object value, LocalDate earliest,
			String tooEarly) {
		String raw = text(value);
		if (raw.isEmpty()) {
			return null;
		}
		try {
			if (!DATE_PATTERN.matcher(raw).matches()) throw new DateTimeParseException("", raw, 0);
			LocalDate date = LocalDate.parse(raw);
			if (earliest != null && date.isBefore(earliest)) {
				errors.put(field, tooEarly);
				return null;
			}
			return date;
		}
		catch (DateTimeParseException ex) {
			errors.put(field, "Enter a valid date.");
			return null;
		}
	}

	/** Throws the usual 400 with the field messages if there are any. */
	static void check(Map<String, String> errors) {
		if (!errors.isEmpty()) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "Please fix the highlighted fields.", errors);
		}
	}
}
