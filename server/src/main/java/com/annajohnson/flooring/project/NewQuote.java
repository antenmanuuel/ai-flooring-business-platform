package com.annajohnson.flooring.project;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.List;

/** A quote about to be sent; the totals are worked out from the items and the tax rate (a percentage). */
public record NewQuote(String message, LocalDate validUntil, BigDecimal taxRate, List<QuoteItem> items) {

	public BigDecimal subtotal() {
		return items.stream().map(QuoteItem::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
	}

	public BigDecimal tax() {
		return subtotal().multiply(taxRate).divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP);
	}

	public BigDecimal total() {
		return subtotal().add(tax());
	}

	/** A line's amount: quantity x unit price, rounded to cents. */
	public static BigDecimal amount(BigDecimal quantity, BigDecimal unitPrice) {
		return quantity.multiply(unitPrice).setScale(2, RoundingMode.HALF_UP);
	}
}
