package com.annajohnson.flooring;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import jakarta.servlet.http.Cookie;

/** Anna managing client accounts: editing details, sending reset links, and the approval email. */
class AdminClientApiTests extends ApiTestSupport {

	private static final String DETAILS = """
			{"firstName":"Janet","lastName":"Doe","email":"Janet@Example.com","address":"9 Elm St","city":"Troy",
			 "state":"MI","zipCode":"48083","country":"USA","phone":"(248) 555-0100"}""";

	private Cookie admin;
	private long janeId;

	@BeforeEach
	void setUp() throws Exception {
		admin = adminCookie();
		janeId = insertActiveClient("Jane", "jane@example.com");
	}

	@Test
	void annaEditsAClientsDetailsWithoutLoggingThemOut() throws Exception {
		Cookie session = login("jane@example.com", PASSWORD);
		mvc.perform(put("/api/admin/clients/" + janeId).cookie(admin).contentType(MediaType.APPLICATION_JSON).content(DETAILS))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.client.firstName").value("Janet"))
			.andExpect(jsonPath("$.client.email").value("janet@example.com"))
			.andExpect(jsonPath("$.client.city").value("Troy"));
		mvc.perform(get("/api/auth/me").cookie(session)).andExpect(status().isOk());
		login("janet@example.com", PASSWORD);
	}

	@Test
	void editsAreCheckedLikeRegistration() throws Exception {
		insertActiveClient("Bob", "bob@example.com");
		mvc.perform(put("/api/admin/clients/" + janeId).cookie(admin).contentType(MediaType.APPLICATION_JSON)
			.content("{\"firstName\":\"\",\"email\":\"nope\",\"zipCode\":\"!\"}"))
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.fields.firstName").value("First name is required."))
			.andExpect(jsonPath("$.fields.email").value("Enter a valid email address."))
			.andExpect(jsonPath("$.fields.zipCode").value("Enter a valid ZIP code."));
		mvc.perform(put("/api/admin/clients/" + janeId).cookie(admin).contentType(MediaType.APPLICATION_JSON)
			.content(DETAILS.replace("Janet@Example.com", "bob@example.com")))
			.andExpect(status().isConflict())
			.andExpect(jsonPath("$.fields.email").value("Another account already uses this email."));
		mvc.perform(put("/api/admin/clients/999999").cookie(admin).contentType(MediaType.APPLICATION_JSON).content(DETAILS))
			.andExpect(status().isNotFound());
	}

	@Test
	void annaSendsAResetLinkButNeverSetsThePassword() throws Exception {
		mvc.perform(post("/api/admin/clients/" + janeId + "/password-reset").cookie(admin))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.message")
				.value("We've emailed jane@example.com a link to choose a new password. It works for 30 minutes."));
		assertThat(mail.sent()).singleElement().satisfies(email -> {
			assertThat(email.to()).isEqualTo("jane@example.com");
			assertThat(email.link("http://localhost:5173/reset-password#token=")).hasSizeGreaterThan(50);
		});

		mvc.perform(patch("/api/admin/clients/" + janeId + "/status").cookie(admin).contentType(MediaType.APPLICATION_JSON)
			.content("{\"status\":\"disabled\"}"));
		mvc.perform(post("/api/admin/clients/" + janeId + "/password-reset").cookie(admin)).andExpect(status().isConflict());
	}

	@Test
	void approvingASignUpEmailsTheClient() throws Exception {
		long pending = insertClient("Sam", "sam@example.com", "client", "pending");
		mvc.perform(patch("/api/admin/clients/" + pending + "/status").cookie(admin).contentType(MediaType.APPLICATION_JSON)
			.content("{\"status\":\"active\"}")).andExpect(status().isOk());
		assertThat(mail.sent()).singleElement().satisfies(email -> {
			assertThat(email.to()).isEqualTo("sam@example.com");
			assertThat(email.subject()).isEqualTo("Your Anna Flooring account is ready");
		});
		// Re-enabling a disabled account isn't an approval: no email.
		mvc.perform(patch("/api/admin/clients/" + janeId + "/status").cookie(admin).contentType(MediaType.APPLICATION_JSON)
			.content("{\"status\":\"disabled\"}"));
		mvc.perform(patch("/api/admin/clients/" + janeId + "/status").cookie(admin).contentType(MediaType.APPLICATION_JSON)
			.content("{\"status\":\"active\"}"));
		assertThat(mail.sent()).hasSize(1);
	}
}
