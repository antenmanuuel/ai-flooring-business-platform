package com.annajohnson.flooring.web;

import static com.annajohnson.flooring.web.FormFields.optionalText;
import static com.annajohnson.flooring.web.FormFields.readDate;
import static com.annajohnson.flooring.web.FormFields.text;

import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.annajohnson.flooring.project.OrderRepository;
import com.annajohnson.flooring.project.ProjectWorkflow;
import com.annajohnson.flooring.project.WorkOrder;

/** Anna's orders (the jobs created when clients accept quotes): scheduling, progress, and billing them. */
@RestController
@RequestMapping("/api/admin/orders")
public class AdminOrderController {

	private static final String NOT_FOUND = "Order not found.";

	private final OrderRepository orders;
	private final ProjectWorkflow workflow;

	public AdminOrderController(OrderRepository orders, ProjectWorkflow workflow) {
		this.orders = orders;
		this.workflow = workflow;
	}

	public record CreatedResponse(long id) {
	}

	/** Every order: open ones first, soonest installation first. */
	@GetMapping
	public Map<String, List<WorkOrder>> list() {
		return Map.of("orders", orders.findAll());
	}

	/**
	 * Body (any of): { status, installDate (yyyy-mm-dd, or "" to clear), notes }. Setting a date schedules an
	 * unscheduled order; the client is emailed their installation date.
	 */
	@PatchMapping("/{id}")
	public Map<String, WorkOrder> update(@PathVariable String id, @RequestBody(required = false) Map<String, Object> body) {
		long orderId = PathIds.parse(id, NOT_FOUND);
		Map<String, Object> b = body == null ? Map.of() : body;
		Map<String, String> errors = new LinkedHashMap<>();

		String status = null;
		if (b.containsKey("status")) {
			status = text(b.get("status"));
			if (!ProjectWorkflow.ORDER_STATUSES.contains(status)) {
				errors.put("status", "Choose unscheduled, scheduled, in progress, completed or canceled.");
			}
		}
		boolean clearDate = b.containsKey("installDate") && text(b.get("installDate")).isEmpty();
		LocalDate installDate = clearDate ? null : readDate(errors, "installDate", b.get("installDate"), null, null);
		String notes = b.containsKey("notes") ? optionalText(errors, "notes", b.get("notes"), "Notes", 2000) : null;
		if (b.containsKey("notes") && notes == null) notes = ""; // cleared
		FormFields.check(errors);

		return Map.of("order", workflow.updateOrder(orderId, status, installDate, clearDate, notes));
	}

	/** Body: { dueDate? }. Bills the order for its accepted quote's total and emails the client. */
	@PostMapping("/{id}/invoice")
	public ResponseEntity<CreatedResponse> invoice(@PathVariable String id,
			@RequestBody(required = false) Map<String, Object> body) {
		Map<String, String> errors = new LinkedHashMap<>();
		LocalDate dueDate = readDate(errors, "dueDate", body == null ? null : body.get("dueDate"), null, null);
		FormFields.check(errors);
		long invoiceId = workflow.createInvoice(PathIds.parse(id, NOT_FOUND), dueDate);
		return ResponseEntity.status(HttpStatus.CREATED).body(new CreatedResponse(invoiceId));
	}
}
