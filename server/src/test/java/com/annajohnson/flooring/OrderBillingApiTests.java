package com.annajohnson.flooring;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.LocalDate;
import java.time.YearMonth;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

import com.jayway.jsonpath.JsonPath;

import jakarta.servlet.http.Cookie;

/** After acceptance: scheduling the order, billing it, recording payments, and the reports. */
class OrderBillingApiTests extends ApiTestSupport {

	private long requestId;
	private long orderId;
	private Cookie admin;
	private Cookie client;

	@BeforeEach
	void setUp() throws Exception {
		long clientId = insertActiveClient("Jane", "jane@example.com");
		requestId = insertRequest(clientId, insertProduct("Natural White Oak", "7.50"));
		admin = adminCookie();
		client = login("jane@example.com", PASSWORD);
		json(post("/api/admin/requests/" + requestId + "/quotes"), admin, ProjectApiTests.QUOTE)
			.andExpect(status().isCreated());
		long quoteId = jdbc.sql("SELECT quote_id FROM Quote WHERE request_id = ?").param(requestId).query(Long.class).single();
		json(post("/api/client/requests/" + requestId + "/answer"), client,
				"{\"quoteId\":" + quoteId + ",\"action\":\"accept\"}")
			.andExpect(status().isNoContent());
		orderId = jdbc.sql("SELECT order_id FROM WorkOrder WHERE request_id = ?").param(requestId).query(Long.class).single();
		mail.clear();
	}

	private ResultActions json(org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder builder,
			Cookie cookie, String body) throws Exception {
		return mvc.perform(builder.cookie(cookie).contentType(MediaType.APPLICATION_JSON).content(body));
	}

	private ResultActions updateOrder(String body) throws Exception {
		return json(patch("/api/admin/orders/" + orderId), admin, body);
	}

	private long invoice(String body) throws Exception {
		String response = json(post("/api/admin/orders/" + orderId + "/invoice"), admin, body)
			.andExpect(status().isCreated())
			.andReturn()
			.getResponse()
			.getContentAsString();
		return ((Number) JsonPath.read(response, "$.id")).longValue();
	}

	private ResultActions pay(long invoiceId, String amount, String paidOn) throws Exception {
		return json(post("/api/admin/invoices/" + invoiceId + "/payments"), admin,
				"{\"amount\":\"" + amount + "\",\"method\":\"check\",\"paidOn\":\"" + paidOn + "\",\"note\":\"Check 1042\"}");
	}

	@Test
	void ordersNumbersStartAt3001AndListOpenOnesFirst() throws Exception {
		assertThat(orderId).isGreaterThanOrEqualTo(3001);
		mvc.perform(get("/api/admin/orders").cookie(admin))
			.andExpect(jsonPath("$.orders", hasSize(1)))
			.andExpect(jsonPath("$.orders[0].clientName").value("Jane Tester"))
			.andExpect(jsonPath("$.orders[0].total").value(1144.80))
			.andExpect(jsonPath("$.orders[0].invoiceId").value(nullValue())); // not 0: no invoice yet
		mvc.perform(get("/api/admin/overview").cookie(admin)).andExpect(jsonPath("$.stats.activeOrders").value(1));
	}

	@Test
	void settingADateSchedulesTheOrderAndEmailsTheClient() throws Exception {
		LocalDate day = LocalDate.now().plusDays(14);
		updateOrder("{\"installDate\":\"" + day + "\",\"notes\":\"Bring the oak trim\"}").andExpect(status().isOk())
			.andExpect(jsonPath("$.order.status").value("scheduled"))
			.andExpect(jsonPath("$.order.installDate").value(day.toString()))
			.andExpect(jsonPath("$.order.notes").value("Bring the oak trim"));
		assertThat(mail.sent()).singleElement().satisfies(email -> {
			assertThat(email.to()).isEqualTo("jane@example.com");
			assertThat(email.subject()).isEqualTo("Your installation date for R-" + requestId);
		});
		// The client sees the date but not Anna's notes.
		mvc.perform(get("/api/client/requests/" + requestId).cookie(client))
			.andExpect(jsonPath("$.order.installDate").value(day.toString()))
			.andExpect(jsonPath("$.order.notes").value(nullValue()));

		// Same date again: no second email. Progress, then done.
		updateOrder("{\"installDate\":\"" + day + "\"}");
		updateOrder("{\"status\":\"in_progress\"}").andExpect(jsonPath("$.order.status").value("in_progress"));
		updateOrder("{\"status\":\"completed\"}").andExpect(jsonPath("$.order.completedAt").isNotEmpty());
		assertThat(mail.sent()).hasSize(1);
	}

	@Test
	void schedulingNeedsADateAndClearingItUnschedules() throws Exception {
		updateOrder("{\"status\":\"scheduled\"}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.fields.installDate").value("Choose an installation date to schedule the order."));
		updateOrder("{\"installDate\":\"" + LocalDate.now().plusDays(3) + "\"}");
		updateOrder("{\"installDate\":\"\"}").andExpect(jsonPath("$.order.status").value("unscheduled"))
			.andExpect(jsonPath("$.order.installDate").value(nullValue()));
		updateOrder("{\"status\":\"lost\"}").andExpect(status().isBadRequest());

		// Moving a dated order back to unscheduled takes the date off, so editing notes later can't reschedule it.
		updateOrder("{\"installDate\":\"" + LocalDate.now().plusDays(5) + "\"}")
			.andExpect(jsonPath("$.order.status").value("scheduled"));
		updateOrder("{\"status\":\"unscheduled\"}").andExpect(jsonPath("$.order.installDate").value(nullValue()));
		updateOrder("{\"notes\":\"Call before arriving\"}").andExpect(jsonPath("$.order.status").value("unscheduled"));
		json(patch("/api/admin/orders/999999"), admin, "{}").andExpect(status().isNotFound());
	}

	@Test
	void billingAndPaymentsTrackWhatsOwed() throws Exception {
		LocalDate due = LocalDate.now().plusDays(30);
		long invoiceId = invoice("{\"dueDate\":\"" + due + "\"}");
		assertThat(invoiceId).isGreaterThanOrEqualTo(5001);
		assertThat(mail.sent()).singleElement()
			.satisfies(email -> assertThat(email.subject()).isEqualTo("Invoice INV-" + invoiceId + " for R-" + requestId));

		String today = LocalDate.now().toString();
		pay(invoiceId, "500", today).andExpect(status().isCreated())
			.andExpect(jsonPath("$.invoice.status").value("partial"))
			.andExpect(jsonPath("$.invoice.paid").value(500.00))
			.andExpect(jsonPath("$.invoice.balance").value(644.80));
		pay(invoiceId, "700", today).andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.fields.amount").value("That's more than the $644.80 still owed."));
		pay(invoiceId, "10", LocalDate.now().plusDays(1).toString()).andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.fields.paidOn").value("The payment date can't be in the future."));
		pay(invoiceId, "644.80", today).andExpect(jsonPath("$.invoice.status").value("paid"))
			.andExpect(jsonPath("$.invoice.balance").value(0))
			.andExpect(jsonPath("$.invoice.payments", hasSize(2)));

		// The client sees the invoice and its payments.
		mvc.perform(get("/api/client/requests/" + requestId).cookie(client))
			.andExpect(jsonPath("$.invoice.status").value("paid"))
			.andExpect(jsonPath("$.invoice.payments[0].note").value("Check 1042"));
		mvc.perform(get("/api/admin/overview").cookie(admin)).andExpect(jsonPath("$.stats.unpaidBills").value(0));
	}

	@Test
	void theClientsProjectListShowsTheOrderAndWhatsOwed() throws Exception {
		LocalDate day = LocalDate.now().plusDays(10);
		updateOrder("{\"installDate\":\"" + day + "\"}");
		long invoiceId = invoice("{\"dueDate\":\"" + LocalDate.now().plusDays(30) + "\"}");
		pay(invoiceId, "144.80", LocalDate.now().toString());
		mvc.perform(get("/api/client/requests").cookie(client))
			.andExpect(jsonPath("$.requests[0].openQuoteTotal").value(nullValue()))
			.andExpect(jsonPath("$.requests[0].orderId").value(orderId))
			.andExpect(jsonPath("$.requests[0].orderStatus").value("scheduled"))
			.andExpect(jsonPath("$.requests[0].installDate").value(day.toString()))
			.andExpect(jsonPath("$.requests[0].invoiceId").value(invoiceId))
			.andExpect(jsonPath("$.requests[0].balanceDue").value(1000.00));
	}

	@Test
	void oneOpenInvoicePerOrderAndVoidingRules() throws Exception {
		long first = invoice("{}");
		json(post("/api/admin/orders/" + orderId + "/invoice"), admin, "{}").andExpect(status().isConflict());
		pay(first, "100", LocalDate.now().toString());
		json(post("/api/admin/invoices/" + first + "/void"), admin, "").andExpect(status().isConflict())
			.andExpect(jsonPath("$.error").value("This invoice has payments. Remove them before voiding it."));
		// The order can't be canceled while it has an open invoice.
		updateOrder("{\"status\":\"canceled\"}").andExpect(status().isConflict());

		long paymentId = jdbc.sql("SELECT payment_id FROM Payment").query(Long.class).single();
		mvc.perform(delete("/api/admin/invoices/" + first + "/payments/" + paymentId).cookie(admin))
			.andExpect(jsonPath("$.invoice.status").value("unpaid"));
		json(post("/api/admin/invoices/" + first + "/void"), admin, "").andExpect(jsonPath("$.invoice.status").value("void"));
		pay(first, "10", LocalDate.now().toString()).andExpect(status().isConflict());
		long second = invoice("{}");
		assertThat(second).isGreaterThan(first);
	}

	@Test
	void overdueWhenMoneyIsOwedAfterTheDueDate() throws Exception {
		long invoiceId = invoice("{\"dueDate\":\"" + LocalDate.now().plusDays(5) + "\"}");
		jdbc.sql("UPDATE Invoice SET due_date = ? WHERE invoice_id = ?").params(LocalDate.now().minusDays(1), invoiceId).update();
		mvc.perform(get("/api/admin/invoices").cookie(admin)).andExpect(jsonPath("$.invoices[0].overdue").value(true))
			.andExpect(jsonPath("$.invoices[0].clientName").value("Jane Tester"));
	}

	@Test
	void reportsAddUpRequestsQuotesAndMoney() throws Exception {
		long invoiceId = invoice("{}");
		pay(invoiceId, "400", LocalDate.now().toString());
		String thisMonth = YearMonth.now().toString();
		mvc.perform(get("/api/admin/reports?months=3").cookie(admin))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.totals.requests").value(1))
			.andExpect(jsonPath("$.totals.quotesSent").value(1))
			.andExpect(jsonPath("$.totals.accepted").value(1))
			.andExpect(jsonPath("$.totals.acceptanceRate").value(100))
			.andExpect(jsonPath("$.totals.averageAcceptedQuote").value(1144.80))
			.andExpect(jsonPath("$.totals.invoiced").value(1144.80))
			.andExpect(jsonPath("$.totals.received").value(400.00))
			.andExpect(jsonPath("$.totals.outstanding").value(744.80))
			.andExpect(jsonPath("$.monthly", hasSize(3)))
			.andExpect(jsonPath("$.monthly[2].month").value(thisMonth))
			.andExpect(jsonPath("$.monthly[2].received").value(400.00))
			.andExpect(jsonPath("$.topProducts[0].name").value("Natural White Oak"))
			.andExpect(jsonPath("$.ordersByStatus.unscheduled").value(1));
		mvc.perform(get("/api/admin/reports?months=0").cookie(admin)).andExpect(status().isBadRequest());
		mvc.perform(get("/api/admin/reports").cookie(client)).andExpect(status().isForbidden());
	}
}
