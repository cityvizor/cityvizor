exports.up = knex =>
  knex.schema.alterTable("app.users", table => {
    table.integer("access_version").notNullable().defaultTo(1);
    table.integer("login_attempts").notNullable().defaultTo(0);
    table.timestamp("login_attempt_window").nullable();
  });

exports.down = knex =>
  knex.schema.alterTable("app.users", table => {
    table.dropColumns(
      "access_version",
      "login_attempts",
      "login_attempt_window"
    );
  });
