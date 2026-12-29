package com.annajohnson.flooring;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.LocalDateTime;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import com.annajohnson.flooring.project.ReportRepository;

/** Report months are the business's months, whatever time zone the database uses. */
class ReportMonthsTests extends ApiTestSupport {

	@Autowired
	private ReportRepository reports;

	@Autowired
	private BusinessTime businessTime;

	@Test
	void aRequestLateOnTheLastEveningOfTheMonthCountsInThatMonth() {
		long requestId = insertRequest(insertActiveClient("Jane", "jane@example.com"), insertProduct("Oak", "7.50"));
		// 11:30 PM on November 30 in the business's time zone: already December 1 in UTC.
		Timestamp late = Timestamp.from(LocalDateTime.of(2026, 11, 30, 23, 30).atZone(businessTime.zone()).toInstant());
		jdbc.sql("UPDATE Request SET created_at = ? WHERE request_id = ?").params(late, requestId).update();

		var november = reports.build(1, LocalDate.of(2026, 11, 15));
		assertThat(november.totals().requests()).isEqualTo(1);
		assertThat(november.monthly()).singleElement().satisfies(m -> assertThat(m.requests()).isEqualTo(1));
		assertThat(reports.build(1, LocalDate.of(2026, 12, 15)).totals().requests()).isZero();
	}
}
