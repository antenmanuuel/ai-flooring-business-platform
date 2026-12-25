package com.annajohnson.flooring.web;

import java.util.List;
import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import com.annajohnson.flooring.client.ClientDetails;
import com.annajohnson.flooring.client.ClientRepository;
import com.annajohnson.flooring.request.RequestRepository;

/** Anna sends a quote request for a client, e.g. someone who called. Admin only (WebConfig). */
@RestController
@RequestMapping("/api/admin/clients/{id}/requests")
public class AdminClientRequestController {

	private final ClientRepository clients;
	private final RequestRepository requests;
	private final RequestForms forms;

	public AdminClientRequestController(ClientRepository clients, RequestRepository requests, RequestForms forms) {
		this.clients = clients;
		this.requests = requests;
		this.forms = forms;
	}

	/** The same multipart form a client sends ("data" JSON and "photos"). Returns the new request's number. */
	@PostMapping
	public ResponseEntity<Map<String, Long>> create(@PathVariable String id, @RequestParam("data") String data,
			@RequestParam(value = "photos", required = false) List<MultipartFile> photos) {
		ClientDetails client = clients.findClientDetails(PathIds.parse(id, "Client not found."))
			.orElseThrow(() -> ApiException.notFound("Client not found."));
		if ("disabled".equals(client.status())) {
			throw new ApiException(HttpStatus.CONFLICT, "This account is disabled. Re-enable it first.");
		}
		RequestForms.Checked form = forms.check(client.id(), data, photos, 0);
		long requestId = forms.withSavedPhotos(form.photos(), urls -> requests.insert(form.request(), urls));
		return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("id", requestId));
	}
}
