package com.annajohnson.flooring.contact;

import java.time.Instant;

/** A message a visitor sent from the website's contact form. {@code handledAt} is set once Anna has answered. */
public record ContactMessage(long id, String name, String email, String phone, String body, Instant createdAt,
		Instant handledAt) {
}
