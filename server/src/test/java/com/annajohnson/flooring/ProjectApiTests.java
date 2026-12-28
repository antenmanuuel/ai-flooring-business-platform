package com.annajohnson.flooring;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.LocalDate;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

import jakarta.servlet.http.Cookie;

/** Quotes and the client's answers: sending, revising, accepting, declining, asking for changes, canceling. */
class ProjectApiTests extends ApiTestSupport {

	// 100 sq ft of oak at $7.50, 6 hours of labor at $55, 6% tax: 750 + 330 = 1080 + 64.80 = 1144.80
	static final String QUOTE = """
			{"message":"Thanks for the details!","taxRate":"6","items":[
			  {"kind":"material","description":"Natural White Oak","quantity":"100","unit":"sq ft","unitPrice":"7.50"},
			  {"kind":"labor","description":"Installation","quantity":"6","unit":"hour","unitPrice":"55"}]}""";

	private long requestId;
	private Cookie admin;
	private Cookie client;

	@BeforeEach
	void setUp() throws Exception {
		long clientId = insertActiveClient("Jane", "jane@example.com");
		requestId = insertRequest(clientId, insertProduct("Natural White Oak", "7.50"));
		admin = adminCookie();
		client = login("jane@example.com", PASSWORD);
	}

	private ResultActions send(String method, String path, Cookie cookie, String body) throws Exception {
		var builder = switch (method) {
			case "PATCH" -> patch(path);
			default -> post(path);
		};
		return mvc.perform(builder.cookie(cookie).contentType(MediaType.APPLICATION_JSON).content(body));
	}

	private ResultActions sendQuote(String body) throws Exception {
		return send("POST", "/api/admin/requests/" + requestId + "/quotes", admin, body);
	}

	/** The newest quote on the request (what the client's page shows), or 0 if there's none. */
	private long latestQuoteId() {
		Long id = jdbc.sql("SELECT MAX(quote_id) FROM Quote WHERE request_id = ?").param(requestId).query(Long.class).single();
		return id == null ? 0 : id;
	}

	private ResultActions answer(String action, String message) throws Exception {
		return answer(latestQuoteId(), action, message);
	}

	private ResultActions answer(long quoteId, String action, String message) throws Exception {
		String body = "{\"quoteId\":" + quoteId + ",\"action\":\"" + action + "\""
				+ (message == null ? "" : ",\"message\":\"" + message + "\"") + "}";
		return send("POST", "/api/client/requests/" + requestId + "/answer", client, body);
	}

	private ResultActions clientProject() throws Exception {
		return mvc.perform(get("/api/client/requests/" + requestId).cookie(client));
	}

	@Test
	void annaSendsAnItemizedQuoteAndTheClientSeesIt() throws Exception {
		sendQuote(QUOTE).andExpect(status().isCreated());

		clientProject().andExpect(status().isOk())
			.andExpect(jsonPath("$.request.status").value("quoted"))
			.andExpect(jsonPath("$.quotes", hasSize(1)))
			.andExpect(jsonPath("$.quotes[0].version").value(1))
			.andExpect(jsonPath("$.quotes[0].status").value("sent"))
			.andExpect(jsonPath("$.quotes[0].subtotal").value(1080.00))
			.andExpect(jsonPath("$.quotes[0].tax").value(64.80))
			.andExpect(jsonPath("$.quotes[0].total").value(1144.80))
			.andExpect(jsonPath("$.quotes[0].items[1].amount").value(330.00))
			.andExpect(jsonPath("$.order").value(nullValue()));
		assertThat(mail.sent()).singleElement().satisfies(email -> {
			assertThat(email.to()).isEqualTo("jane@example.com");
			assertThat(email.subject()).isEqualTo("Your quote for R-" + requestId);
			assertThat(email.text()).contains("$1,144.80").contains("/client/requests/" + requestId);
		});
		// The client's project list shows the quote waiting for them, and no order yet.
		mvc.perform(get("/api/client/requests").cookie(client))
			.andExpect(jsonPath("$.requests[0].openQuoteTotal").value(1144.80))
			.andExpect(jsonPath("$.requests[0].orderId").value(nullValue()))
			.andExpect(jsonPath("$.requests[0].balanceDue").value(nullValue()));
		mvc.perform(get("/api/admin/overview").cookie(admin)).andExpect(jsonPath("$.stats.openQuotes").value(1))
			.andExpect(jsonPath("$.stats.newRequests").value(0));
	}

	@Test
	void quoteLinesAreCheckedOneByOne() throws Exception {
		sendQuote("""
				{"taxRate":"40","validUntil":"2000-01-01","items":[
				  {"kind":"paint","description":"","quantity":"0","unit":"sq ft","unitPrice":"abc"}]}""")
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.fields['taxRate']").value("Tax rate is too large."))
			.andExpect(jsonPath("$.fields['validUntil']").value("The quote can't expire in the past."))
			.andExpect(jsonPath("$.fields['items.0.kind']").value("Choose material, labor, removal or other."))
			.andExpect(jsonPath("$.fields['items.0.description']").value("Description is required."))
			.andExpect(jsonPath("$.fields['items.0.quantity']").value("Quantity must be more than 0."))
			.andExpect(jsonPath("$.fields['items.0.unitPrice']").value("Unit price must be a number with up to 2 decimal places."));
		sendQuote("{\"items\":[]}").andExpect(jsonPath("$.fields.items").value("Add at least one line to the quote."));
		send("POST", "/api/admin/requests/999999/quotes", admin, QUOTE).andExpect(status().isNotFound());
		assertThat(mail.sent()).isEmpty();
	}

	@Test
	void acceptingCreatesTheOrderAndTellsAnna() throws Exception {
		sendQuote(QUOTE);
		answer("accept", null).andExpect(status().isNoContent());

		clientProject().andExpect(jsonPath("$.request.status").value("accepted"))
			.andExpect(jsonPath("$.quotes[0].status").value("accepted"))
			.andExpect(jsonPath("$.order.status").value("unscheduled"))
			.andExpect(jsonPath("$.order.total").value(1144.80))
			.andExpect(jsonPath("$.order.notes").value(nullValue()));
		assertThat(mail.sent().getLast()).satisfies(email -> {
			assertThat(email.to()).isEqualTo(ADMIN_EMAIL);
			assertThat(email.subject()).isEqualTo("Jane Tester accepted the quote for R-" + requestId);
		});
		// It can't be answered twice, or canceled once accepted.
		answer("accept", null).andExpect(status().isConflict());
		send("POST", "/api/client/requests/" + requestId + "/cancel", client, "").andExpect(status().isConflict())
			.andExpect(jsonPath("$.error").value("This project has been accepted, so it can't be canceled here. Please call Anna."));
	}

	@Test
	void askingForChangesThenARevisedQuote() throws Exception {
		sendQuote(QUOTE);
		answer("counter", null).andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.fields.message").value("Tell Anna what you'd like changed."));
		answer("counter", "Could you skip the hallway?").andExpect(status().isNoContent());
		clientProject().andExpect(jsonPath("$.request.status").value("countered"))
			.andExpect(jsonPath("$.quotes[0].responseMessage").value("Could you skip the hallway?"));

		sendQuote(QUOTE.replace("\"6\",\"unit\":\"hour\"", "\"4\",\"unit\":\"hour\"")).andExpect(status().isCreated());
		clientProject().andExpect(jsonPath("$.request.status").value("quoted"))
			.andExpect(jsonPath("$.quotes[0].version").value(2))
			.andExpect(jsonPath("$.quotes[0].status").value("sent"))
			.andExpect(jsonPath("$.quotes[1].status").value("replaced"));
		assertThat(mail.sent().getLast().subject()).isEqualTo("Your revised quote for R-" + requestId);
	}

	@Test
	void decliningTheQuoteClosesTheRequest() throws Exception {
		sendQuote(QUOTE);
		answer("decline", "Too expensive for now.").andExpect(status().isNoContent());
		clientProject().andExpect(jsonPath("$.request.status").value("rejected"))
			.andExpect(jsonPath("$.quotes[0].status").value("declined"));
		sendQuote(QUOTE).andExpect(status().isConflict())
			.andExpect(jsonPath("$.error").value("This request is declined, so it can't be quoted."));
	}

	@Test
	void anExpiredQuoteCantBeAcceptedButCanBeChanged() throws Exception {
		sendQuote(QUOTE);
		LocalDate expired = LocalDate.now().minusDays(3);
		jdbc.sql("UPDATE Quote SET valid_until = ?").param(expired).update();
		mvc.perform(get("/api/client/requests").cookie(client))
			.andExpect(jsonPath("$.requests[0].openQuoteValidUntil").value(expired.toString()));
		answer("accept", null).andExpect(status().isConflict())
			.andExpect(jsonPath("$.error").value("This quote has expired. Please ask Anna for a new one."));
		// Asking for a new one still works.
		answer("counter", "Could you update the prices?").andExpect(status().isNoContent());
	}

	@Test
	void anAnswerIsForTheQuoteTheClientSaw() throws Exception {
		sendQuote(QUOTE);
		long seen = latestQuoteId();
		sendQuote(QUOTE.replace("\"6\",\"unit\":\"hour\"", "\"9\",\"unit\":\"hour\"")); // Anna revises it meanwhile
		answer(seen, "accept", null).andExpect(status().isConflict())
			.andExpect(jsonPath("$.error").value("Anna has sent a newer quote. Please look it over before answering."));
		clientProject().andExpect(jsonPath("$.request.status").value("quoted"));
		send("POST", "/api/client/requests/" + requestId + "/answer", client, "{\"action\":\"accept\"}")
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("Which quote is this answer for?"));
		answer("accept", null).andExpect(status().isNoContent());
	}

	@Test
	void quoteAmountsMustFitTheDatabase() throws Exception {
		String huge = """
				{"taxRate":"0","items":[{"kind":"other","description":"Big","quantity":"999999","unit":"job","unitPrice":"9999999"}]}""";
		sendQuote(huge).andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.fields['items.0.quantity']").value("This line comes to more than $99,999,999.99."));
		String line = "{\"kind\":\"other\",\"description\":\"Big\",\"quantity\":\"600\",\"unit\":\"job\",\"unitPrice\":\"100000\"}";
		sendQuote("{\"taxRate\":\"0\",\"items\":[" + line + "," + line + "]}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.fields.items").value("The quote total can't be more than $99,999,999.99."));
	}

	@Test
	void clientsOnlyAnswerTheirOwnQuotes() throws Exception {
		sendQuote(QUOTE);
		insertActiveClient("Mallory", "mallory@example.com");
		Cookie other = login("mallory@example.com", PASSWORD);
		send("POST", "/api/client/requests/" + requestId + "/answer", other,
				"{\"quoteId\":" + latestQuoteId() + ",\"action\":\"accept\"}")
			.andExpect(status().isNotFound());
		answer("approve", null).andExpect(status().isBadRequest());
		// No quote yet on a new request.
		long fresh = insertRequest(jdbc.sql("SELECT client_id FROM Client WHERE email = 'jane@example.com'")
			.query(Long.class)
			.single(), insertProduct("Tile", "4"));
		send("POST", "/api/client/requests/" + fresh + "/answer", client, "{\"quoteId\":1,\"action\":\"accept\"}")
			.andExpect(status().isConflict());
		// Clients can't send quotes.
		send("POST", "/api/admin/requests/" + requestId + "/quotes", client, QUOTE).andExpect(status().isForbidden());
	}

	@Test
	void clientCancelsAndAnnaIsTold() throws Exception {
		sendQuote(QUOTE);
		send("POST", "/api/client/requests/" + requestId + "/cancel", client, "").andExpect(status().isNoContent());
		clientProject().andExpect(jsonPath("$.request.status").value("canceled"))
			.andExpect(jsonPath("$.quotes[0].status").value("withdrawn"));
		assertThat(mail.sent().getLast().subject()).isEqualTo("Jane Tester canceled R-" + requestId);
		send("POST", "/api/client/requests/" + requestId + "/cancel", client, "").andExpect(status().isConflict());
	}

	@Test
	void annaDeclinesWithAReasonTheClientSees() throws Exception {
		send("POST", "/api/admin/requests/" + requestId + "/decline", admin, "{\"reason\":\"We don't serve that area.\"}")
			.andExpect(status().isNoContent());
		clientProject().andExpect(jsonPath("$.request.status").value("rejected"))
			.andExpect(jsonPath("$.request.declineReason").value("We don't serve that area."));
		assertThat(mail.sent().getLast().text()).contains("We don't serve that area.");
	}

	@Test
	void annaSeesTheWholeProject() throws Exception {
		sendQuote(QUOTE);
		answer("accept", null);
		mvc.perform(get("/api/admin/requests/" + requestId).cookie(admin))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.request.client.email").value("jane@example.com"))
			.andExpect(jsonPath("$.quotes[0].total").value(1144.80))
			.andExpect(jsonPath("$.order.status").value("unscheduled"))
			.andExpect(jsonPath("$.invoice").value(nullValue()));
		mvc.perform(get("/api/admin/requests/abc").cookie(admin)).andExpect(status().isNotFound());
	}
}
