package com.annajohnson.flooring;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;

import com.annajohnson.flooring.mail.Mailer;

/** Keeps every email instead of sending it, so tests can check who was emailed and what it said. */
public class RecordingMailer implements Mailer {

	public record Email(String to, String subject, String text) {

		/** The first link in the email that starts with {@code prefix}. */
		public String link(String prefix) {
			Matcher m = Pattern.compile(Pattern.quote(prefix) + "\\S*").matcher(text);
			if (!m.find()) {
				throw new AssertionError("No link starting with " + prefix + " in: " + text);
			}
			return m.group();
		}
	}

	private final List<Email> sent = new ArrayList<>();

	@Override
	public synchronized void send(String to, String subject, String text) {
		sent.add(new Email(to, subject, text));
	}

	public synchronized List<Email> sent() {
		return List.copyOf(sent);
	}

	public synchronized void clear() {
		sent.clear();
	}

	/** Replaces the real mailer in every API test. */
	@TestConfiguration
	public static class Config {
		@Bean
		@Primary
		RecordingMailer recordingMailer() {
			return new RecordingMailer();
		}
	}
}
