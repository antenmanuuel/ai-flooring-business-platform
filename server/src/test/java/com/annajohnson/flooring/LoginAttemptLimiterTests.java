package com.annajohnson.flooring;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.Test;

import com.annajohnson.flooring.auth.LoginAttemptLimiter;
import com.annajohnson.flooring.auth.LoginAttemptLimiter.Limit;
import com.annajohnson.flooring.web.ApiException;

/** Attempts count from the moment they start, so requests sent at once can't all get past the limit. */
class LoginAttemptLimiterTests {

	@Test
	void attemptsInProgressCountTowardTheLimit() {
		LoginAttemptLimiter limiter = new LoginAttemptLimiter();
		List<LoginAttemptLimiter.Attempt> started = new ArrayList<>();
		for (int i = 0; i < 5; i++) started.add(limiter.begin(new Limit("email:a", 5)));
		assertThatThrownBy(() -> limiter.begin(new Limit("email:a", 5))).isInstanceOf(ApiException.class);
		// A right password takes its attempt back.
		limiter.succeeded(started.getFirst());
		limiter.begin(new Limit("email:a", 5));
	}

	@Test
	void parallelAttemptsAreLimitedToo() throws InterruptedException {
		LoginAttemptLimiter limiter = new LoginAttemptLimiter();
		AtomicInteger allowed = new AtomicInteger();
		CountDownLatch go = new CountDownLatch(1);
		List<Thread> threads = new ArrayList<>();
		for (int i = 0; i < 50; i++) {
			threads.add(Thread.ofVirtual().start(() -> {
				try {
					go.await();
					limiter.begin(new Limit("ip:1.2.3.4", 20));
					allowed.incrementAndGet();
				}
				catch (ApiException | InterruptedException ex) {
					// limited
				}
			}));
		}
		go.countDown();
		for (Thread t : threads) t.join();
		assertThat(allowed).hasValue(20);
	}
}
