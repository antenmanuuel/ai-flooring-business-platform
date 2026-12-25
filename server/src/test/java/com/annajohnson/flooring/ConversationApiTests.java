package com.annajohnson.flooring;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

import jakarta.servlet.http.Cookie;

/** Messages on a project, the contact form and Anna's inbox, and clients editing their own details. */
class ConversationApiTests extends ApiTestSupport {

	private long requestId;
	private Cookie client;
	private Cookie admin;

	@BeforeEach
	void setUp() throws Exception {
		long clientId = insertActiveClient("Jane", "jane@example.com");
		requestId = insertRequest(clientId, insertProduct("Natural White Oak", "7.50"));
		client = login("jane@example.com", PASSWORD);
		admin = adminCookie();
	}

	private ResultActions json(org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder builder,
			Cookie cookie, String body) throws Exception {
		if (cookie != null) builder.cookie(cookie);
		return mvc.perform(builder.contentType(MediaType.APPLICATION_JSON).content(body));
	}

	@Test
	void clientAndAnnaTalkOnAProject() throws Exception {
		json(post("/api/client/requests/" + requestId + "/messages"), client, "{\"body\":\"Can you also look at the hallway?\"}")
			.andExpect(status().isCreated())
			.andExpect(jsonPath("$.messages", hasSize(1)))
			.andExpect(jsonPath("$.messages[0].author").value("client"));
		assertThat(mail.sent().getLast()).satisfies(email -> {
			assertThat(email.to()).isEqualTo(ADMIN_EMAIL);
			assertThat(email.subject()).isEqualTo("New message from Jane Tester about R-" + requestId);
			assertThat(email.text()).contains("> Can you also look at the hallway?");
		});
		mvc.perform(get("/api/admin/overview").cookie(admin))
			.andExpect(jsonPath("$.unreadMessages[0].requestId").value(requestId))
			.andExpect(jsonPath("$.unreadMessages[0].count").value(1));

		// Anna opens the project and replies.
		json(post("/api/admin/requests/" + requestId + "/messages/read"), admin, "").andExpect(status().isNoContent());
		mvc.perform(get("/api/admin/overview").cookie(admin)).andExpect(jsonPath("$.unreadMessages", hasSize(0)));
		json(post("/api/admin/requests/" + requestId + "/messages"), admin, "{\"body\":\"Sure, I'll add it to the quote.\"}")
			.andExpect(jsonPath("$.messages", hasSize(2)));
		assertThat(mail.sent().getLast().subject()).isEqualTo("A message from Anna about R-" + requestId);

		// The client sees one unread message until they open the project.
		mvc.perform(get("/api/client/requests").cookie(client)).andExpect(jsonPath("$.requests[0].unreadMessages").value(1));
		json(post("/api/client/requests/" + requestId + "/messages/read"), client, "").andExpect(status().isNoContent());
		mvc.perform(get("/api/client/requests").cookie(client)).andExpect(jsonPath("$.requests[0].unreadMessages").value(0));
		mvc.perform(get("/api/client/requests/" + requestId).cookie(client))
			.andExpect(jsonPath("$.messages[1].author").value("admin"))
			.andExpect(jsonPath("$.messages[1].readAt").isNotEmpty());
	}

	@Test
	void messagesAreCheckedAndPrivate() throws Exception {
		json(post("/api/client/requests/" + requestId + "/messages"), client, "{\"body\":\"  \"}")
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.fields.body").value("Message is required."));
		insertActiveClient("Mallory", "mallory@example.com");
		json(post("/api/client/requests/" + requestId + "/messages"), login("mallory@example.com", PASSWORD), "{\"body\":\"hi\"}")
			.andExpect(status().isNotFound());
	}

	@Test
	void visitorsUseTheContactFormAndAnnaHandlesIt() throws Exception {
		json(post("/api/contact"), null, "{\"name\":\"Pat\",\"email\":\"Pat@Example.com\",\"message\":\"Do you install in Toledo?\"}")
			.andExpect(status().isAccepted())
			.andExpect(jsonPath("$.message").value("Thanks! Anna will get back to you within one business day."));
		assertThat(mail.sent()).singleElement().satisfies(email -> {
			assertThat(email.to()).isEqualTo(ADMIN_EMAIL);
			assertThat(email.subject()).isEqualTo("Website message from Pat");
			assertThat(email.text()).contains("pat@example.com").contains("> Do you install in Toledo?");
		});
		String id = String.valueOf(jdbc.sql("SELECT message_id FROM ContactMessage").query(Long.class).single());
		mvc.perform(get("/api/admin/overview").cookie(admin)).andExpect(jsonPath("$.contactMessages", hasSize(1)));
		json(patch("/api/admin/inbox/" + id), admin, "{\"handled\":true}")
			.andExpect(jsonPath("$.messages[0].handledAt").isNotEmpty());
		mvc.perform(get("/api/admin/overview").cookie(admin)).andExpect(jsonPath("$.contactMessages", hasSize(0)));
		json(patch("/api/admin/inbox/999999"), admin, "{\"handled\":true}").andExpect(status().isNotFound());
	}

	@Test
	void theContactFormIsCheckedAndLimited() throws Exception {
		json(post("/api/contact"), null, "{\"name\":\"\",\"email\":\"nope\",\"message\":\"\"}")
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.fields.name").value("Name is required."))
			.andExpect(jsonPath("$.fields.email").value("Enter a valid email address."))
			.andExpect(jsonPath("$.fields.message").value("Message is required."));
		String ok = "{\"name\":\"Pat\",\"email\":\"pat@example.com\",\"message\":\"Hello\"}";
		for (int i = 0; i < 5; i++) json(post("/api/contact"), null, ok).andExpect(status().isAccepted());
		json(post("/api/contact"), null, ok).andExpect(status().isTooManyRequests())
			.andExpect(jsonPath("$.error").value("You've sent several messages already. Please wait a few minutes, or call Anna."));
	}

	@Test
	void clientsEditTheirOwnDetailsAndStayLoggedIn() throws Exception {
		mvc.perform(get("/api/client/account").cookie(client)).andExpect(jsonPath("$.client.phone").value("3135550100"));
		json(put("/api/client/account"), client, """
				{"firstName":"Janet","lastName":"Tester","email":"janet@example.com","address":"9 Elm St","city":"Troy",
				 "state":"MI","zipCode":"48083","country":"USA","phone":"(248) 555-0100"}""")
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.client.firstName").value("Janet"))
			.andExpect(jsonPath("$.client.city").value("Troy"));
		mvc.perform(get("/api/auth/me").cookie(client)).andExpect(jsonPath("$.client.email").value("janet@example.com"));
		json(put("/api/client/account"), client, "{\"zipCode\":\"!\"}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.fields.zipCode").value("Enter a valid ZIP code."));
		mvc.perform(put("/api/client/account").cookie(admin).contentType(MediaType.APPLICATION_JSON).content("{}"))
			.andExpect(status().isForbidden());
	}
}
