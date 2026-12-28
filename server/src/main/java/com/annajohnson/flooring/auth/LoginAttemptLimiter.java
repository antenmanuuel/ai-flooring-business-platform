package com.annajohnson.flooring.auth;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import com.annajohnson.flooring.web.ApiException;

/**
 * Slows down password guessing by counting failed attempts in memory. Within any
 * {@link #WINDOW}, a key (an email, an IP address, or a client changing their password) may fail
 * up to its limit; after that it gets 429 until its oldest failure is older than the window.
 * Counts reset when the server restarts, which is fine for a single server.
 * <p>
 * A password check counts as a failure from the moment it starts ({@link #begin}), and is taken back if it
 * succeeds ({@link #succeeded}). Checking and counting happen together under one lock, so many requests sent at
 * once can't all pass the check before any failure is recorded.
 */
@Component
public class LoginAttemptLimiter {

	public static final Duration WINDOW = Duration.ofMinutes(15);
	/**
	 * Wrong passwords for one account from one IP address (or one client's current password) before that
	 * pair is locked for a while. Keyed by account and IP together, so a stranger guessing at an account
	 * locks out only themselves, not the account's owner.
	 */
	public static final int MAX_PER_ACCOUNT = 5;
	/** Wrong passwords from one IP address, across all accounts. */
	public static final int MAX_PER_IP = 20;
	/**
	 * Wrong passwords for one account from every IP address together. Stops a guessing attack spread over
	 * many addresses; high enough that one person (held to {@link #MAX_PER_IP}) can't reach it alone.
	 */
	public static final int MAX_PER_ACCOUNT_ALL_IPS = 100;

	// Past this many keys, expired ones are cleared out so memory can't grow without bound.
	private static final int CLEANUP_THRESHOLD = 10_000;

	private final Map<String, Deque<Instant>> failures = new HashMap<>();
	private final Clock clock = Clock.systemUTC();

	/** One key and its limit, for {@link #begin}. */
	public record Limit(String key, int max) {
	}

	/** A password check in progress: counted as a failure until {@link #succeeded} takes it back. */
	public record Attempt(List<String> keys, Instant at) {
	}

	/**
	 * Starts a password check: throws 429 if any key has used up its attempts, otherwise counts this attempt
	 * against every key right away.
	 */
	public synchronized Attempt begin(Limit... limits) {
		for (Limit limit : limits) {
			check(limit.key(), limit.max());
		}
		Instant now = clock.instant();
		for (Limit limit : limits) {
			recordFailure(limit.key(), now);
		}
		return new Attempt(Arrays.stream(limits).map(Limit::key).toList(), now);
	}

	/** The password was right: the attempt doesn't count. */
	public synchronized void succeeded(Attempt attempt) {
		for (String key : attempt.keys()) {
			Deque<Instant> times = failures.get(key);
			if (times != null) {
				times.removeLastOccurrence(attempt.at());
				if (times.isEmpty()) failures.remove(key);
			}
		}
	}

	/** Throws 429 if the key has used up its failed attempts. */
	public synchronized void check(String key, int max) {
		Deque<Instant> times = failures.get(key);
		if (times == null) {
			return;
		}
		Instant now = clock.instant();
		prune(times, now);
		if (times.size() >= max) {
			long seconds = Duration.between(now, times.peekFirst().plus(WINDOW)).toSeconds();
			long minutes = Math.max(1, (seconds + 59) / 60);
			throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "Too many failed attempts. Please try again in "
					+ minutes + (minutes == 1 ? " minute." : " minutes."));
		}
	}

	/** Whether the key has used up its attempts, without throwing (for limits that must not be revealed). */
	public synchronized boolean isLimited(String key, int max) {
		try {
			check(key, max);
			return false;
		}
		catch (ApiException ex) {
			return true;
		}
	}

	public synchronized void recordFailure(String key) {
		recordFailure(key, clock.instant());
	}

	private void recordFailure(String key, Instant at) {
		if (failures.size() > CLEANUP_THRESHOLD) {
			removeExpired();
		}
		failures.computeIfAbsent(key, k -> new ArrayDeque<>()).addLast(at);
	}

	/** Forgets every failure. Used by tests so one test's failed logins don't lock out the next. */
	public synchronized void clear() {
		failures.clear();
	}

	/** Forgets a key's failures, e.g. after a successful login. */
	public synchronized void reset(String key) {
		failures.remove(key);
	}

	private void removeExpired() {
		Instant now = clock.instant();
		failures.values().removeIf(times -> {
			prune(times, now);
			return times.isEmpty();
		});
	}

	private static void prune(Deque<Instant> times, Instant now) {
		Instant cutoff = now.minus(WINDOW);
		while (!times.isEmpty() && times.peekFirst().isBefore(cutoff)) {
			times.removeFirst();
		}
	}
}
