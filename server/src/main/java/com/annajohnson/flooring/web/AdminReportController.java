package com.annajohnson.flooring.web;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.annajohnson.flooring.BusinessTime;
import com.annajohnson.flooring.project.ReportRepository;
import com.annajohnson.flooring.project.ReportRepository.Report;

/** Anna's Reports page: requests, quotes, money billed and received, and popular products. */
@RestController
@RequestMapping("/api/admin/reports")
public class AdminReportController {

	private final ReportRepository reports;
	private final BusinessTime businessTime;

	public AdminReportController(ReportRepository reports, BusinessTime businessTime) {
		this.reports = reports;
		this.businessTime = businessTime;
	}

	/** {@code months}: how many months back, counting this one (1 to 36, default 12). */
	@GetMapping
	public Report get(@RequestParam(defaultValue = "12") String months) {
		int count;
		try {
			count = Integer.parseInt(months);
		}
		catch (NumberFormatException ex) {
			count = 0;
		}
		if (count < 1 || count > 36) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "months must be a whole number from 1 to 36.");
		}
		return reports.build(count, businessTime.today());
	}
}
