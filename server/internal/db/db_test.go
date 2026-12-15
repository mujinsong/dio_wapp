package db

import (
	"net/url"
	"strings"
	"testing"
)

func TestNormalizeMySQLDSNAddsDefaultsWithoutOverridingExisting(t *testing.T) {
	dsn := "dio_app:p?ass@tcp(mysql:3306)/dio_wapp?charset=utf8mb4&readTimeout=3s"
	got := normalizeMySQLDSN(dsn)
	if !strings.HasPrefix(got, "dio_app:p?ass@tcp(mysql:3306)/dio_wapp?") {
		t.Fatalf("unexpected dsn prefix: %s", got)
	}
	queryPart := got[strings.LastIndex(got, "?")+1:]
	params, err := url.ParseQuery(queryPart)
	if err != nil {
		t.Fatalf("parse normalized query: %v", err)
	}
	if params.Get("charset") != "utf8mb4" {
		t.Fatalf("expected charset preserved, got %q", params.Get("charset"))
	}
	if params.Get("readTimeout") != "3s" {
		t.Fatalf("expected explicit readTimeout preserved, got %q", params.Get("readTimeout"))
	}
	if params.Get("timeout") != "5s" || params.Get("writeTimeout") != "10s" || params.Get("innodb_lock_wait_timeout") != "8" || params.Get("parseTime") != "True" || params.Get("loc") != "Local" {
		t.Fatalf("expected missing timeout/time defaults populated, got %v", params)
	}
}

func TestNormalizeMigrationMySQLDSNSetsExtendedTimeouts(t *testing.T) {
	dsn := "dio_app:pass@tcp(mysql:3306)/dio_wapp?charset=utf8mb4&readTimeout=10s&writeTimeout=10s"
	got := normalizeMigrationMySQLDSN(dsn)
	queryPart := got[strings.LastIndex(got, "?")+1:]
	params, err := url.ParseQuery(queryPart)
	if err != nil {
		t.Fatalf("parse normalized migration query: %v", err)
	}
	if params.Get("readTimeout") != "10m" || params.Get("writeTimeout") != "10m" {
		t.Fatalf("expected 10m migration timeouts, got readTimeout=%q writeTimeout=%q", params.Get("readTimeout"), params.Get("writeTimeout"))
	}
}
