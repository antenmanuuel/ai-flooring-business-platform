package com.annajohnson.flooring.project;

import java.math.BigDecimal;

/** One line of a quote. {@code kind} is material, labor, removal or other; amount = quantity x unit price. */
public record QuoteItem(String kind, String description, BigDecimal quantity, String unit, BigDecimal unitPrice,
		BigDecimal amount) {
}
