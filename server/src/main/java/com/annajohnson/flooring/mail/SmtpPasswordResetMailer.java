package com.annajohnson.flooring.mail;

import java.util.Properties;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.stereotype.Component;

import jakarta.annotation.PreDestroy;

/**
 * Sends reset emails over SMTP, configured with SMTP_HOST, SMTP_PORT, SMTP_USERNAME, SMTP_PASSWORD and
 * MAIL_FROM (see .env.example); any SMTP provider works (Amazon SES, Resend, SendGrid, Gmail...).
 * Without SMTP_HOST, nothing is sent and the link is written to the server log instead, so the flow
 * can be tried in development.
 */
@Component
public class SmtpPasswordResetMailer implements PasswordResetMailer {

	private static final Logger log = LoggerFactory.getLogger(SmtpPasswordResetMailer.class);

	private final JavaMailSenderImpl sender; // null when SMTP isn't set up
	private final String from;
	private final String businessPhone;
	private final ExecutorService background = Executors.newSingleThreadExecutor(r -> {
		Thread thread = new Thread(r, "password-reset-mail");
		thread.setDaemon(true);
		return thread;
	});

	public SmtpPasswordResetMailer(@Value("${app.mail.smtp-host:}") String host,
			@Value("${app.mail.smtp-port:587}") int port, @Value("${app.mail.smtp-username:}") String username,
			@Value("${app.mail.smtp-password:}") String password, @Value("${app.mail.from:}") String from,
			@Value("${app.business-phone:(313) 555-0142}") String businessPhone) {
		this.from = from.isBlank() ? username : from;
		this.businessPhone = businessPhone;
		if (host.isBlank()) {
			this.sender = null;
			log.info("SMTP isn't set up (SMTP_HOST is empty): password reset links will be written to this log.");
			return;
		}
		JavaMailSenderImpl smtp = new JavaMailSenderImpl();
		smtp.setHost(host);
		smtp.setPort(port);
		if (!username.isBlank()) {
			smtp.setUsername(username);
			smtp.setPassword(password);
		}
		Properties props = smtp.getJavaMailProperties();
		props.put("mail.smtp.auth", String.valueOf(!username.isBlank()));
		props.put("mail.smtp.starttls.enable", "true"); // port 587; port 465 providers use SMTPS instead
		props.put("mail.smtp.starttls.required", String.valueOf(port == 587));
		props.put("mail.smtp.connectiontimeout", "10000");
		props.put("mail.smtp.timeout", "10000");
		props.put("mail.smtp.writetimeout", "10000");
		if (port == 465) {
			smtp.setProtocol("smtps");
		}
		this.sender = smtp;
	}

	@Override
	public void send(String email, String firstName, String link) {
		if (sender == null) {
			log.warn("Password reset link for {} (SMTP isn't set up, so it wasn't emailed): {}", email, link);
			return;
		}
		SimpleMailMessage message = new SimpleMailMessage();
		message.setFrom(from);
		message.setTo(email);
		message.setSubject("Reset your Anna Flooring password");
		message.setText("""
				Hi %s,

				We received a request to reset the password for your Anna Flooring account. To choose a new
				password, open this link within 30 minutes:

				%s

				If you didn't ask for this, you can ignore this email; your password won't change.

				Anna Flooring
				%s
				""".formatted(firstName, link, businessPhone));
		background.execute(() -> {
			try {
				sender.send(message);
			}
			catch (MailException ex) {
				log.error("Could not send the password reset email to {}", email, ex);
			}
		});
	}

	@PreDestroy
	void stop() {
		background.shutdown();
	}
}
