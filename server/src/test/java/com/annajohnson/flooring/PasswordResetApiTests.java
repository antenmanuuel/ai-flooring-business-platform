package com.annajohnson.flooring;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

import com.annajohnson.flooring.mail.PasswordResetMailer;

import jakarta.servlet.http.Cookie;

/** "Forgot password?": asking for a link, and choosing a new password with it. */
class PasswordResetApiTests extends ApiTestSupport {

	private static final String SENT = "If an account uses that email, we've sent it a link to reset the password. "
			+ "The link works for 30 minutes.";

	/** Keeps the emails instead of sending them. */
	static class RecordingMailer implements PasswordResetMailer {
		record Email(String to, String firstName, String link) {
		}

		final List<Email> sent = new ArrayList<>();

		@Override
		public void send(String email, String firstName, String link) {
			sent.add(new Email(email, firstName, link));
		}
	}

	@TestConfiguration
	static class MailConfig {
		@Bean
		@Primary
		RecordingMailer recordingMailer() {
			return new RecordingMailer();
		}
	}

	@Autowired
	private RecordingMailer mailer;

	@BeforeEach
	void setUp() {
		mailer.sent.clear();
	}

	private ResultActions postJson(String path, String body) throws Exception {
		return mvc.perform(post(path).contentType(MediaType.APPLICATION_JSON).content(body));
	}

	private ResultActions askForLink(String email) throws Exception {
		return postJson("/api/auth/forgot-password", "{\"email\":\"" + email + "\"}");
	}

	private ResultActions reset(String token, String newPassword) throws Exception {
		return postJson("/api/auth/reset-password", "{\"token\":\"" + token + "\",\"newPassword\":\"" + newPassword + "\"}");
	}

	/** The token from the last email's link (http://localhost:5173/reset-password#token=...). */
	private String lastToken() {
		String link = mailer.sent.getLast().link();
		assertThat(link).startsWith("http://localhost:5173/reset-password#token=");
		return link.substring(link.indexOf("#token=") + 7);
	}

	@Test
	void linkResetsThePasswordOnce() throws Exception {
		insertActiveClient("Jane", "jane@example.com");
		askForLink("Jane@Example.com").andExpect(status().isOk()).andExpect(jsonPath("$.message").value(SENT));
		assertThat(mailer.sent).singleElement()
			.satisfies(email -> assertThat(email.to()).isEqualTo("jane@example.com"))
			.satisfies(email -> assertThat(email.firstName()).isEqualTo("Jane"));
		String token = lastToken();

		reset(token, "NewPassword456").andExpect(status().isNoContent());
		login("jane@example.com", "NewPassword456");
		postJson("/api/auth/login", "{\"email\":\"jane@example.com\",\"password\":\"" + PASSWORD + "\"}")
			.andExpect(status().isUnauthorized());

		// The link is used up.
		reset(token, "Another789").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("This reset link is invalid or has expired. Please ask for a new one."));
		// Only a hash of the token is stored.
		assertThat(jdbc.sql("SELECT COUNT(*) FROM PasswordReset").query(Integer.class).single()).isZero();
	}

	@Test
	void unknownEmailGetsTheSameAnswerAndNoEmail() throws Exception {
		askForLink("nobody@example.com").andExpect(status().isOk()).andExpect(jsonPath("$.message").value(SENT));
		assertThat(mailer.sent).isEmpty();
	}

	@Test
	void adminAndDisabledAccountsAreNotEmailed() throws Exception {
		insertClient("Anna", "anna@example.com", "admin", "active");
		insertClient("Dan", "dan@example.com", "client", "disabled");
		askForLink("anna@example.com").andExpect(jsonPath("$.message").value(SENT));
		askForLink("dan@example.com").andExpect(jsonPath("$.message").value(SENT));
		assertThat(mailer.sent).isEmpty();
	}

	@Test
	void resettingEndsEverySession() throws Exception {
		insertActiveClient("Jane", "jane@example.com");
		Cookie session = login("jane@example.com", PASSWORD);
		Thread.sleep(1100); // tokens are dated to the second
		askForLink("jane@example.com");
		reset(lastToken(), "NewPassword456").andExpect(status().isNoContent());

		mvc.perform(get("/api/auth/me").cookie(session)).andExpect(status().isUnauthorized());
	}

	@Test
	void onlyTheNewestLinkWorks() throws Exception {
		insertActiveClient("Jane", "jane@example.com");
		askForLink("jane@example.com");
		String first = lastToken();
		askForLink("jane@example.com");

		reset(first, "NewPassword456").andExpect(status().isBadRequest());
		reset(lastToken(), "NewPassword456").andExpect(status().isNoContent());
	}

	@Test
	void expiredLinkIsRefused() throws Exception {
		insertActiveClient("Jane", "jane@example.com");
		askForLink("jane@example.com");
		jdbc.sql("UPDATE PasswordReset SET expires_at = NOW() - INTERVAL 1 MINUTE").update();
		reset(lastToken(), "NewPassword456").andExpect(status().isBadRequest());
	}

	@Test
	void newPasswordMustFollowTheRules() throws Exception {
		insertActiveClient("Jane", "jane@example.com");
		askForLink("jane@example.com");
		reset(lastToken(), "short").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.fields.newPassword").value("Password must be at least 8 characters."));
	}

	@Test
	void anAddressGetsAtMostThreeEmailsPerWindow() throws Exception {
		insertActiveClient("Jane", "jane@example.com");
		for (int i = 0; i < 5; i++) {
			askForLink("jane@example.com").andExpect(status().isOk()).andExpect(jsonPath("$.message").value(SENT));
		}
		assertThat(mailer.sent).hasSize(3);
	}

	@Test
	void invalidEmailIsAFieldError() throws Exception {
		askForLink("nope").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.fields.email").value("Enter a valid email address."));
	}
}
