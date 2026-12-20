package com.annajohnson.flooring.mail;

/** Sends plain-text emails. The messages themselves are written by {@link Emails}. */
public interface Mailer {

	/**
	 * Sends one email. Returns straight away (it goes out in the background), so a slow mail server never slows
	 * down a request, and "forgot password" takes the same time whether or not the email has an account.
	 */
	void send(String to, String subject, String text);
}
