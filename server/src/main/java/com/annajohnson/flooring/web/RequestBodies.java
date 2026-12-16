package com.annajohnson.flooring.web;

import java.util.Map;

/** Reads fields from JSON request bodies, which controllers take as {@code Map<String, Object>}. */
final class RequestBodies {

	private RequestBodies() {
	}

	/** A string field. Non-string values (numbers, null, missing) are treated as empty. */
	static String readString(Map<String, Object> body, String key) {
		return body != null && body.get(key) instanceof String s ? s : "";
	}
}
