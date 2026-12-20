package com.annajohnson.flooring.request;

/** A request's status and who sent it: what the workflow needs to check a change and email about it. */
public record RequestState(long id, String status, long clientId, String firstName, String lastName, String email) {

	public String clientName() {
		return firstName + " " + lastName;
	}
}
