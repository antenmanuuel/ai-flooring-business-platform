package com.annajohnson.flooring;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.request.MockMultipartHttpServletRequestBuilder;

import com.jayway.jsonpath.JsonPath;

import jakarta.servlet.http.Cookie;

/** Changing a whole request (rooms and photos) before it's quoted, and Anna adding phone customers and their requests. */
class RequestEditApiTests extends ApiTestSupport {

	@Value("${app.uploads-dir}")
	private String uploadsDir;

	private long productId;
	private long clientId;
	private Cookie client;
	private Cookie admin;

	@BeforeEach
	void setUp() throws Exception {
		productId = insertProduct("Natural White Oak", "7.50");
		clientId = insertActiveClient("Jane", "jane@example.com");
		client = login("jane@example.com", PASSWORD);
		admin = adminCookie();
	}

	private String form(String rooms, String extra) {
		return """
				{"address":"9 Elm St, Troy","preferredDate":"%s","notes":"Gate code 1234",%s"rooms":%s}"""
			.formatted(LocalDate.now().plusDays(20), extra, rooms);
	}

	private String room(String name, String area) {
		return "{\"name\":\"" + name + "\",\"productId\":\"" + productId + "\",\"area\":\"" + area + "\"}";
	}

	private MockMultipartHttpServletRequestBuilder put(String path, String data, Cookie cookie) {
		MockMultipartHttpServletRequestBuilder builder = multipart(HttpMethod.PUT, path);
		builder.param("data", data).cookie(cookie);
		return builder;
	}

	private long createRequestWithPhoto() throws Exception {
		MockMultipartHttpServletRequestBuilder builder = multipart("/api/client/requests");
		builder.file(jpeg("photos")).param("data", form("[" + room("Kitchen", "100") + "]", "")).cookie(client);
		String body = mvc.perform(builder).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
		return ((Number) JsonPath.read(body, "$.id")).longValue();
	}

	private String photoOf(long requestId) {
		return jdbc.sql("SELECT image_url FROM RequestPhoto WHERE request_id = ?").param(requestId).query(String.class).single();
	}

	@Test
	void clientChangesRoomsAndSwapsPhotosBeforeTheQuote() throws Exception {
		long requestId = createRequestWithPhoto();
		String oldPhoto = photoOf(requestId);
		Path oldFile = Path.of(uploadsDir, oldPhoto.substring("/api/uploads/".length()));
		assertThat(oldFile).exists();

		// Two rooms now, the old photo removed and a new one added.
		mvc.perform(put("/api/client/requests/" + requestId,
				form("[" + room("Kitchen", "120") + "," + room("Pantry", "30") + "]", "\"keepPhotos\":[],"), client)
			.file(jpeg("photos")))
			.andExpect(status().isNoContent());
		mvc.perform(get("/api/client/requests/" + requestId).cookie(client))
			.andExpect(jsonPath("$.request.rooms", hasSize(2)))
			.andExpect(jsonPath("$.request.totalArea").value(150.0))
			.andExpect(jsonPath("$.request.serviceAddress").value("9 Elm St, Troy"))
			.andExpect(jsonPath("$.request.photos", hasSize(1)));
		assertThat(photoOf(requestId)).isNotEqualTo(oldPhoto);
		assertThat(Files.exists(oldFile)).isFalse(); // the removed photo's file is deleted
	}

	@Test
	void keptPhotosStayAndTheLimitCountsThem() throws Exception {
		long requestId = createRequestWithPhoto();
		String photo = photoOf(requestId);
		String keepIt = "\"keepPhotos\":[\"" + photo + "\"],";
		mvc.perform(put("/api/client/requests/" + requestId, form("[" + room("Kitchen", "100") + "]", keepIt), client))
			.andExpect(status().isNoContent());
		assertThat(photoOf(requestId)).isEqualTo(photo);

		var tooMany = put("/api/client/requests/" + requestId, form("[" + room("Kitchen", "100") + "]", keepIt), client);
		for (int i = 0; i < 5; i++) tooMany.file(jpeg("photos"));
		mvc.perform(tooMany).andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.fields.photos").value("You can add up to 5 photos."));
		// A photo from somewhere else can't be "kept".
		mvc.perform(put("/api/client/requests/" + requestId,
				form("[" + room("Kitchen", "100") + "]", "\"keepPhotos\":[\"/api/uploads/requests/other.jpg\"],"), client))
			.andExpect(status().isBadRequest());
	}

	@Test
	void editsAreCheckedAndOnlyBeforeTheQuote() throws Exception {
		long requestId = createRequestWithPhoto();
		mvc.perform(put("/api/client/requests/" + requestId, form("[]", ""), client))
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.fields.rooms").value("Add at least one room."));
		mvc.perform(post("/api/admin/requests/" + requestId + "/quotes").cookie(admin).contentType(MediaType.APPLICATION_JSON)
			.content(ProjectApiTests.QUOTE));
		mvc.perform(put("/api/client/requests/" + requestId, form("[" + room("Kitchen", "90") + "]", ""), client))
			.andExpect(status().isConflict());
		insertActiveClient("Mallory", "mallory@example.com");
		mvc.perform(put("/api/client/requests/" + requestId, form("[" + room("Kitchen", "90") + "]", ""),
				login("mallory@example.com", PASSWORD)))
			.andExpect(status().isNotFound());
	}

	@Test
	void annaAddsAPhoneCustomerAndSendsAnInvite() throws Exception {
		String body = mvc.perform(post("/api/admin/clients").cookie(admin).contentType(MediaType.APPLICATION_JSON)
			.content("""
					{"firstName":"Walt","lastName":"Kowalski","email":"walt@example.com","address":"1 Main St","city":"Detroit",
					 "state":"MI","zipCode":"48201","country":"USA","phone":"(313) 555-0199","sendInvite":true}"""))
			.andExpect(status().isCreated())
			.andExpect(jsonPath("$.client.status").value("active"))
			.andReturn()
			.getResponse()
			.getContentAsString();
		long waltId = ((Number) JsonPath.read(body, "$.client.id")).longValue();
		assertThat(mail.sent()).singleElement().satisfies(email -> {
			assertThat(email.subject()).isEqualTo("Your Anna Flooring account");
			assertThat(email.text()).contains("within 7 days");
		});

		// Walt picks his password with the link, then logs in.
		String link = mail.sent().getLast().link("http://localhost:5173/reset-password#token=");
		mvc.perform(post("/api/auth/reset-password").contentType(MediaType.APPLICATION_JSON)
			.content("{\"token\":\"" + link.substring(link.indexOf("#token=") + 7) + "\",\"newPassword\":\"Walt12345\"}"))
			.andExpect(status().isNoContent());
		login("walt@example.com", "Walt12345");

		// Anna sends a request for him.
		MockMultipartHttpServletRequestBuilder request = multipart("/api/admin/clients/" + waltId + "/requests");
		request.param("data", form("[" + room("Garage", "400") + "]", "")).cookie(admin);
		mvc.perform(request).andExpect(status().isCreated());
		mvc.perform(get("/api/client/requests").cookie(login("walt@example.com", "Walt12345")))
			.andExpect(jsonPath("$.requests[0].roomNames").value("Garage"));
	}

	@Test
	void addingAClientChecksTheDetailsAndTheEmail() throws Exception {
		mvc.perform(post("/api/admin/clients").cookie(admin).contentType(MediaType.APPLICATION_JSON)
			.content("{\"firstName\":\"\",\"email\":\"jane@example.com\"}"))
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.fields.firstName").value("First name is required."));
		mvc.perform(post("/api/admin/clients").cookie(admin).contentType(MediaType.APPLICATION_JSON).content("""
				{"firstName":"Jane","lastName":"Again","email":"jane@example.com","address":"1 Main St","city":"Detroit",
				 "state":"MI","zipCode":"48201","country":"USA","phone":"3135550100"}"""))
			.andExpect(status().isConflict())
			.andExpect(jsonPath("$.fields.email").value("An account with this email already exists."));
		// Clients can't use these.
		mvc.perform(post("/api/admin/clients").cookie(client).contentType(MediaType.APPLICATION_JSON).content("{}"))
			.andExpect(status().isForbidden());
		assertThat(clientId).isPositive();
	}
}
