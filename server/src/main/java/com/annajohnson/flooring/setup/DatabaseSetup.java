package com.annajohnson.flooring.setup;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.Locale;

import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.FlywayException;
import org.flywaydb.core.api.MigrationInfo;
import org.flywaydb.core.api.output.MigrateResult;
import org.springframework.boot.Banner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.WebApplicationType;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.core.env.Environment;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

/**
 * Sets up the database on macOS, Windows or Linux:
 * <ol>
 * <li>creates the database named in server/.env (DB_NAME) if it doesn't exist</li>
 * <li>applies the migrations in src/main/resources/db/migration (Flyway), which create and update the tables</li>
 * <li>creates the admin account if it doesn't exist yet</li>
 * </ol>
 * Run from server/ with {@code npm run db:setup}. Safe to run as many times as you like (Docker runs it on
 * every start): it never deletes data, and it leaves an existing admin's password alone unless
 * ADMIN_RESET_PASSWORD=true. It does not start the web server.
 */
public final class DatabaseSetup {

	private static final String DEFAULT_ADMIN_PASSWORD = "Anna@12345";

	private DatabaseSetup() {
	}

	public static void main(String[] args) {
		System.out.println("\nSetting up the Anna Flooring database\n");

		if (!Files.exists(Path.of(".env"))) {
			fail("server/.env not found.",
					"Copy server/.env.example to server/.env and fill in your MySQL password, then run this again.");
		}

		Environment env = loadSettings(args);
		String host = env.getProperty("DB_HOST", "localhost");
		String port = env.getProperty("DB_PORT", "3306");
		String user = env.getProperty("DB_USER", "root");
		String password = env.getProperty("DB_PASSWORD", "");
		String dbName = env.getProperty("DB_NAME", "anna_flooring_springboot_db");
		String adminEmail = env.getProperty("ADMIN_EMAIL", "annajohnson@flooring.com").toLowerCase(Locale.ROOT);
		String adminPassword = env.getProperty("ADMIN_PASSWORD", DEFAULT_ADMIN_PASSWORD);
		boolean resetPassword = "true".equalsIgnoreCase(env.getProperty("ADMIN_RESET_PASSWORD", "false"));

		// The name is put straight into SQL below, so only allow safe characters.
		if (!dbName.matches("\\w+")) {
			fail("DB_NAME \"" + dbName + "\" may only contain letters, numbers and underscores.", null);
		}

		String url = "jdbc:mysql://" + host + ":" + port + "/?allowMultiQueries=true&allowPublicKeyRetrieval=true";
		try (Connection connection = connect(url, user, password, host, port)) {
			try (Statement statement = connection.createStatement()) {
				statement.execute("CREATE DATABASE IF NOT EXISTS `" + dbName + "`");
				statement.execute("USE `" + dbName + "`");
				step("Database \"" + dbName + "\" is ready");
			}

			migrate(env, "jdbc:mysql://" + host + ":" + port + "/" + dbName + "?allowPublicKeyRetrieval=true", user,
					password);

			setUpAdmin(connection, adminEmail, adminPassword, resetPassword);
		}
		catch (SQLException | FlywayException ex) {
			fail("Setup failed: " + ex.getMessage(), null);
		}

		System.out.println("\nDone. Log in as the admin with:");
		System.out.println("    Email:    " + adminEmail);
		// A password you chose isn't printed, so it doesn't end up in terminal history or container logs.
		System.out.println("    Password: " + (DEFAULT_ADMIN_PASSWORD.equals(adminPassword)
				? adminPassword + "  (the default; set ADMIN_PASSWORD before deploying)" : "the one in ADMIN_PASSWORD") + "\n");
	}

	/**
	 * Creates the admin account, or leaves an existing one alone: its password is only replaced with
	 * ADMIN_PASSWORD when ADMIN_RESET_PASSWORD=true (changing it also ends the admin's sessions). Refuses
	 * to turn an existing client account with the same email into the admin.
	 */
	private static void setUpAdmin(Connection connection, String email, String password, boolean resetPassword)
			throws SQLException {
		String role = null;
		try (PreparedStatement find = connection.prepareStatement("SELECT role FROM Client WHERE email = ?")) {
			find.setString(1, email);
			try (ResultSet rs = find.executeQuery()) {
				if (rs.next()) {
					role = rs.getString("role");
				}
			}
		}
		if ("client".equals(role)) {
			fail("ADMIN_EMAIL " + email + " belongs to a client account.", "Choose a different ADMIN_EMAIL.");
		}

		String passwordHash = new BCryptPasswordEncoder(10).encode(password);
		if (role == null) {
			try (PreparedStatement insert = connection.prepareStatement("""
					INSERT INTO Client (first_name, last_name, email, password_hash, role, status)
					VALUES ('Anna', 'Johnson', ?, ?, 'admin', 'active')""")) {
				insert.setString(1, email);
				insert.setString(2, passwordHash);
				insert.executeUpdate();
			}
			step("Admin account created");
		}
		else if (resetPassword) {
			try (PreparedStatement update = connection
				.prepareStatement("UPDATE Client SET password_hash = ?, status = 'active' WHERE email = ? AND role = 'admin'")) {
				update.setString(1, passwordHash);
				update.setString(2, email);
				update.executeUpdate();
			}
			step("Admin account already existed; password reset (ADMIN_RESET_PASSWORD=true)");
		}
		else {
			step("Admin account already exists; password left unchanged");
		}
	}

	/**
	 * Reads server/.env and application.properties the same way the web server does, without
	 * starting it. A bare Spring context: no component scan, no auto-configuration.
	 */
	private static Environment loadSettings(String[] args) {
		System.setProperty("spring.devtools.restart.enabled", "false");
		SpringApplication app = new SpringApplication(DatabaseSetup.class);
		app.setWebApplicationType(WebApplicationType.NONE);
		app.setBannerMode(Banner.Mode.OFF);
		app.setLogStartupInfo(false);
		try (ConfigurableApplicationContext context = app.run(args)) {
			return context.getEnvironment();
		}
	}

	private static Connection connect(String url, String user, String password, String host, String port) {
		try {
			return DriverManager.getConnection(url, user, password);
		}
		catch (SQLException ex) {
			if (ex.getErrorCode() == 1045) {
				fail("MySQL rejected the login for user \"" + user + "\".", "Check DB_USER and DB_PASSWORD in server/.env.");
			}
			if ("08S01".equals(ex.getSQLState())) {
				fail("Could not reach MySQL at " + host + ":" + port + ".",
						"Make sure MySQL is installed and running (macOS: `brew services start mysql`; "
								+ "Windows: start the \"MySQL\" service), and check DB_HOST/DB_PORT in server/.env.");
			}
			fail("Could not connect to MySQL: " + ex.getMessage(), null);
			return null; // unreachable
		}
	}

	/**
	 * Applies any migrations the database doesn't have yet, with the same baseline settings as the
	 * web server (application.properties), so both treat a database the same way.
	 */
	private static void migrate(Environment env, String url, String user, String password) {
		Flyway flyway = Flyway.configure()
			.dataSource(url, user, password)
			.locations("classpath:db/migration")
			.baselineOnMigrate(env.getProperty("spring.flyway.baseline-on-migrate", Boolean.class, true))
			.baselineVersion(env.getProperty("spring.flyway.baseline-version", "0"))
			.load();
		MigrateResult result = flyway.migrate();
		MigrationInfo current = flyway.info().current();
		String version = current == null ? "none" : current.getVersion().toString();
		if (result.migrationsExecuted == 0) {
			step("Tables are up to date (migration version " + version + ")");
		}
		else {
			step("Applied " + result.migrationsExecuted + " migration(s); now at version " + version);
		}
	}

	private static void step(String message) {
		System.out.println("  - " + message);
	}

	private static void fail(String message, String hint) {
		System.err.println("\nError: " + message);
		if (hint != null) {
			System.err.println("  " + hint);
		}
		System.exit(1);
	}
}
