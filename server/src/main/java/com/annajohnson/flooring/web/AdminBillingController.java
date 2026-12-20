package com.annajohnson.flooring.web;

import static com.annajohnson.flooring.web.FormFields.optionalText;
import static com.annajohnson.flooring.web.FormFields.readDate;
import static com.annajohnson.flooring.web.FormFields.readNumber;
import static com.annajohnson.flooring.web.FormFields.text;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.annajohnson.flooring.BusinessTime;
import com.annajohnson.flooring.project.Invoice;
import com.annajohnson.flooring.project.InvoiceRepository;
import com.annajohnson.flooring.project.ProjectWorkflow;

/** Anna's bills: invoices, and the payments she records on them (no online payments). */
@RestController
@RequestMapping("/api/admin/invoices")
public class AdminBillingController {

	static final Set<String> METHODS = Set.of("cash", "check", "card", "bank_transfer", "other");
	private static final String NOT_FOUND = "Invoice not found.";
	private static final BigDecimal MAX_AMOUNT = new BigDecimal("99999999.99");

	private final InvoiceRepository invoices;
	private final ProjectWorkflow workflow;
	private final BusinessTime businessTime;

	public AdminBillingController(InvoiceRepository invoices, ProjectWorkflow workflow, BusinessTime businessTime) {
		this.invoices = invoices;
		this.workflow = workflow;
		this.businessTime = businessTime;
	}

	/** Every invoice, newest first, with what's paid and owed. */
	@GetMapping
	public Map<String, List<Invoice>> list() {
		return Map.of("invoices", invoices.findAll());
	}

	@GetMapping("/{id}")
	public Map<String, Invoice> get(@PathVariable String id) {
		return Map.of("invoice", find(id));
	}

	/** Body: { amount, method, paidOn (yyyy-mm-dd, not in the future), note? }. Returns the updated invoice. */
	@PostMapping("/{id}/payments")
	public ResponseEntity<Map<String, Invoice>> addPayment(@PathVariable String id,
			@RequestBody(required = false) Map<String, Object> body) {
		long invoiceId = PathIds.parse(id, NOT_FOUND);
		Map<String, Object> b = body == null ? Map.of() : body;
		Map<String, String> errors = new LinkedHashMap<>();
		BigDecimal amount = readNumber(errors, "amount", b.get("amount"), "Amount", MAX_AMOUNT);
		if (amount == null && !errors.containsKey("amount")) errors.put("amount", "Amount is required.");
		else if (amount != null && amount.signum() <= 0) errors.put("amount", "Amount must be more than 0.");
		String method = text(b.get("method"));
		if (!METHODS.contains(method)) errors.put("method", "Choose how it was paid.");
		LocalDate today = businessTime.today();
		LocalDate paidOn = readDate(errors, "paidOn", b.get("paidOn"), null, null);
		if (paidOn == null && !errors.containsKey("paidOn")) errors.put("paidOn", "Enter the date it was paid.");
		else if (paidOn != null && paidOn.isAfter(today)) errors.put("paidOn", "The payment date can't be in the future.");
		String note = optionalText(errors, "note", b.get("note"), "Note", 255);
		FormFields.check(errors);

		workflow.recordPayment(invoiceId, amount, method, paidOn, note);
		return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("invoice", find(id)));
	}

	/** Removes a payment recorded by mistake. Returns the updated invoice. */
	@DeleteMapping("/{id}/payments/{paymentId}")
	public Map<String, Invoice> deletePayment(@PathVariable String id, @PathVariable String paymentId) {
		workflow.deletePayment(PathIds.parse(id, NOT_FOUND), PathIds.parse(paymentId, "Payment not found."));
		return Map.of("invoice", find(id));
	}

	/** Voids an invoice with no payments, so a corrected one can be issued from the order. */
	@PostMapping("/{id}/void")
	public Map<String, Invoice> voidInvoice(@PathVariable String id) {
		workflow.voidInvoice(PathIds.parse(id, NOT_FOUND));
		return Map.of("invoice", find(id));
	}

	private Invoice find(String id) {
		return invoices.findById(PathIds.parse(id, NOT_FOUND)).orElseThrow(() -> ApiException.notFound(NOT_FOUND));
	}
}
