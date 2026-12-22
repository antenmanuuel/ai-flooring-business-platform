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

/** Changing a whole request (rooms and photos) before it's quoted. */
class RequestEditApiTests extends ApiTestSupport {

	@Value("${app.uploads-dir}")
	private String uploadsDir;

	private long productId;
	private Cookie client;
	private Cookie admin;

	@BeforeEach
	void setUp() throws Exception {
		productId = insertProduct("Natural White Oak", "7.50");
		insertActiveClient("Jane", "jane@example.com");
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
}
