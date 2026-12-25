package com.annajohnson.flooring.web;

import java.util.List;
import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.annajohnson.flooring.contact.ContactMessage;
import com.annajohnson.flooring.contact.ContactRepository;

/** Anna's inbox of contact form messages. Admin only (WebConfig). */
@RestController
@RequestMapping("/api/admin/inbox")
public class AdminInboxController {

	private final ContactRepository contacts;

	public AdminInboxController(ContactRepository contacts) {
		this.contacts = contacts;
	}

	@GetMapping
	public Map<String, List<ContactMessage>> list() {
		return Map.of("messages", contacts.findAll());
	}

	/** Body: { handled: true | false }. */
	@PatchMapping("/{id}")
	public Map<String, List<ContactMessage>> setHandled(@PathVariable String id,
			@RequestBody(required = false) Map<String, Object> body) {
		Object handled = body == null ? null : body.get("handled");
		if (!(handled instanceof Boolean flag)) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "handled must be true or false.");
		}
		if (!contacts.setHandled(PathIds.parse(id, "Message not found."), flag)) {
			throw ApiException.notFound("Message not found.");
		}
		return Map.of("messages", contacts.findAll());
	}
}
