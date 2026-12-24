package com.annajohnson.flooring;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

import jakarta.servlet.http.Cookie;

/** Messages between a client and Anna on a project, and clients editing their own details. */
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
