from app.validators.readonly_allowlist import validate_read_only_query


def test_allows_a_plain_select() -> None:
    result = validate_read_only_query(
        "SELECT name, salary FROM employees ORDER BY salary DESC LIMIT 10",
        dialect="sqlite",
        authorized_tables={"employees"},
    )
    assert result.validated is True
    assert result.read_only is True
    assert result.issues == []
    assert result.tables_used == ["employees"]


def test_injects_limit_when_missing() -> None:
    result = validate_read_only_query(
        "SELECT name FROM employees",
        dialect="sqlite",
        authorized_tables={"employees"},
        max_row_limit=25,
    )
    assert result.validated is True
    assert result.normalized_query is not None
    assert "LIMIT 25" in result.normalized_query


def test_clamps_an_excessive_limit() -> None:
    result = validate_read_only_query(
        "SELECT name FROM employees LIMIT 999999",
        dialect="sqlite",
        authorized_tables={"employees"},
        max_row_limit=100,
    )
    assert result.validated is True
    assert "LIMIT 100" in result.normalized_query


def test_rejects_insert() -> None:
    result = validate_read_only_query(
        "INSERT INTO employees (name) VALUES ('x')",
        dialect="sqlite",
        authorized_tables={"employees"},
    )
    assert result.validated is False


def test_rejects_update() -> None:
    result = validate_read_only_query(
        "UPDATE employees SET salary = 0",
        dialect="sqlite",
        authorized_tables={"employees"},
    )
    assert result.validated is False


def test_rejects_delete() -> None:
    result = validate_read_only_query(
        "DELETE FROM employees", dialect="sqlite", authorized_tables={"employees"}
    )
    assert result.validated is False


def test_rejects_drop() -> None:
    result = validate_read_only_query(
        "DROP TABLE employees", dialect="sqlite", authorized_tables={"employees"}
    )
    assert result.validated is False


def test_rejects_alter() -> None:
    result = validate_read_only_query(
        "ALTER TABLE employees ADD COLUMN x TEXT",
        dialect="sqlite",
        authorized_tables={"employees"},
    )
    assert result.validated is False


def test_rejects_truncate() -> None:
    result = validate_read_only_query(
        "TRUNCATE TABLE employees", dialect="postgres", authorized_tables={"employees"}
    )
    assert result.validated is False


def test_rejects_create() -> None:
    result = validate_read_only_query(
        "CREATE TABLE evil (id INT)", dialect="sqlite", authorized_tables={"employees"}
    )
    assert result.validated is False


def test_rejects_multiple_statements_stacked_query() -> None:
    result = validate_read_only_query(
        "SELECT 1; DROP TABLE employees;",
        dialect="sqlite",
        authorized_tables={"employees"},
    )
    assert result.validated is False
    assert any("Multiple statements" in issue for issue in result.issues)


def test_rejects_transaction_control() -> None:
    result = validate_read_only_query(
        "BEGIN; SELECT 1; COMMIT;", dialect="sqlite", authorized_tables=set()
    )
    assert result.validated is False


def test_rejects_unauthorized_table() -> None:
    result = validate_read_only_query(
        "SELECT * FROM admin_secrets",
        dialect="sqlite",
        authorized_tables={"employees", "departments"},
    )
    assert result.validated is False
    assert "admin_secrets" in result.unauthorized_identifiers


def test_allows_join_across_authorized_tables() -> None:
    result = validate_read_only_query(
        "SELECT e.name, d.name FROM employees e JOIN departments d ON e.department_id = d.id",
        dialect="sqlite",
        authorized_tables={"employees", "departments"},
    )
    assert result.validated is True
    assert set(result.tables_used) == {"employees", "departments"}


def test_rejects_postgres_copy_to_program() -> None:
    result = validate_read_only_query(
        "COPY (SELECT * FROM employees) TO PROGRAM 'cat > /tmp/x'",
        dialect="postgres",
        authorized_tables={"employees"},
    )
    assert result.validated is False


def test_rejects_mysql_into_outfile() -> None:
    result = validate_read_only_query(
        "SELECT * FROM employees INTO OUTFILE '/tmp/x.csv'",
        dialect="mysql",
        authorized_tables={"employees"},
    )
    assert result.validated is False


def test_rejects_sqlserver_xp_cmdshell() -> None:
    result = validate_read_only_query(
        "SELECT 1; EXEC xp_cmdshell('dir')", dialect="tsql", authorized_tables=set()
    )
    assert result.validated is False


def test_rejects_malformed_sql() -> None:
    result = validate_read_only_query(
        "SELECT FROM WHERE", dialect="sqlite", authorized_tables=set()
    )
    assert result.validated is False
    assert result.issues


def test_rejects_empty_query() -> None:
    result = validate_read_only_query("", dialect="sqlite", authorized_tables=set())
    assert result.validated is False


def test_comment_cannot_bypass_statement_count_check() -> None:
    # A comment containing a semicolon-like pattern must not let a second
    # real statement slip past the multi-statement check.
    result = validate_read_only_query(
        "SELECT * FROM employees; -- ; DROP TABLE employees;\nDROP TABLE employees;",
        dialect="sqlite",
        authorized_tables={"employees"},
    )
    assert result.validated is False
