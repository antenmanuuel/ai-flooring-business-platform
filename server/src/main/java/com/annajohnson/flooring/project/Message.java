package com.annajohnson.flooring.project;

import java.time.Instant;

/** One message on a project's thread. {@code author}: client or admin. {@code readAt}: when the other side saw it. */
public record Message(long id, String author, String body, Instant createdAt, Instant readAt) {
}
