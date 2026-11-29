package com.annajohnson.flooring.mail;

/** Sends a client their "reset your password" link. */
public interface PasswordResetMailer {

	/**
	 * Sends the link to the client. Returns straight away (the email goes out in the background), so the
	 * response time of "forgot password" doesn't reveal whether the email has an account.
	 */
	void send(String email, String firstName, String link);
}
