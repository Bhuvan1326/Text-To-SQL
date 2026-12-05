from app.ddl_parser import parse_ddl


def test_parses_simple_table() -> None:
    tables, warnings = parse_ddl(
        "CREATE TABLE departments (id INTEGER PRIMARY KEY, name TEXT NOT NULL)",
        dialect="sqlite",
    )
    assert len(tables) == 1
    t = tables[0]
    assert t.name == "departments"
    assert {c.name for c in t.columns} == {"id", "name"}
    id_col = next(c for c in t.columns if c.name == "id")
    assert id_col.primary_key is True
    assert id_col.nullable is False
    name_col = next(c for c in t.columns if c.name == "name")
    assert name_col.nullable is False
    assert warnings == []


def test_parses_multiple_tables_and_inline_foreign_key() -> None:
    ddl = """
    CREATE TABLE departments (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE employees (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      department_id INTEGER REFERENCES departments(id),
      salary NUMERIC,
      hire_date DATE,
      city TEXT
    );
    """
    tables, _warnings = parse_ddl(ddl, dialect="sqlite")
    assert {t.name for t in tables} == {"departments", "employees"}
    employees = next(t for t in tables if t.name == "employees")
    assert len(employees.foreign_keys) == 1
    fk = employees.foreign_keys[0]
    assert fk.column == "department_id"
    assert fk.references_table == "departments"
    assert fk.references_column == "id"


def test_nullable_column_without_not_null_is_nullable() -> None:
    tables, _ = parse_ddl(
        "CREATE TABLE t (id INTEGER PRIMARY KEY, note TEXT)", dialect="sqlite"
    )
    note_col = next(c for c in tables[0].columns if c.name == "note")
    assert note_col.nullable is True


def test_warns_and_returns_empty_on_no_create_table() -> None:
    tables, warnings = parse_ddl("SELECT 1", dialect="sqlite")
    assert tables == []
    assert warnings


def test_ignores_unrelated_statements_but_still_parses_the_ddl() -> None:
    ddl = "SELECT 1; CREATE TABLE t (id INTEGER PRIMARY KEY);"
    tables, warnings = parse_ddl(ddl, dialect="sqlite")
    assert len(tables) == 1
    assert tables[0].name == "t"
    assert any("Ignored" in w for w in warnings)


def test_malformed_ddl_raises_value_error() -> None:
    import pytest

    with pytest.raises(ValueError):
        parse_ddl("CREATE TABLE (((", dialect="sqlite")


def test_table_level_primary_key_constraint() -> None:
    ddl = "CREATE TABLE t (a INTEGER, b INTEGER, PRIMARY KEY (a))"
    tables, _ = parse_ddl(ddl, dialect="sqlite")
    a_col = next(c for c in tables[0].columns if c.name == "a")
    assert a_col.primary_key is True
    assert a_col.nullable is False
