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
 * Sends emails over SMTP, configured with SMTP_HOST, SMTP_PORT, SMTP_USERNAME, SMTP_PASSWORD and MAIL_FROM (see
 * .env.example); any SMTP provider works (Amazon SES, Resend, SendGrid, Gmail...). Without SMTP_HOST, nothing is
 * sent and each email is written to the server log instead, so every flow (password resets included) can be tried
 * in development.
 */
@Component
public class SmtpMailer implements Mailer {

	private static final Logger log = LoggerFactory.getLogger(SmtpMailer.class);

	private final JavaMailSenderImpl sender; // null when SMTP isn't set up
	private final String from;
	private final ExecutorService background = Executors.newSingleThreadExecutor(r -> {
		Thread thread = new Thread(r, "mail");
		thread.setDaemon(true);
		return thread;
	});

	public SmtpMailer(@Value("${app.mail.smtp-host:}") String host, @Value("${app.mail.smtp-port:587}") int port,
			@Value("${app.mail.smtp-username:}") String username, @Value("${app.mail.smtp-password:}") String password,
			@Value("${app.mail.from:}") String from) {
		this.from = from.isBlank() ? username : from;
		if (host.isBlank()) {
			this.sender = null;
			log.info("SMTP isn't set up (SMTP_HOST is empty): emails will be written to this log instead.");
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
	public void send(String to, String subject, String text) {
		if (sender == null) {
			log.warn("Email to {} (SMTP isn't set up, so it wasn't sent): {}\n{}", to, subject, text);
			return;
		}
		SimpleMailMessage message = new SimpleMailMessage();
		message.setFrom(from);
		message.setTo(to);
		message.setSubject(subject);
		message.setText(text);
		background.execute(() -> {
			try {
				sender.send(message);
			}
			catch (MailException ex) {
				log.error("Could not send the email \"{}\" to {}", subject, to, ex);
			}
		});
	}

	@PreDestroy
	void stop() {
		background.shutdown();
	}
}
