package db

import (
	"log"
	"net/url"
	"os"
	"strings"
	"time"

	"gorm.io/driver/mysql"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

func Open(dsn string) (*gorm.DB, error) {
	dsn = normalizeMySQLDSN(dsn)
	gormLogger := logger.New(
		log.New(os.Stdout, "\r\n", log.LstdFlags),
		logger.Config{
			SlowThreshold:             200 * time.Millisecond,
			LogLevel:                  logger.Warn,
			IgnoreRecordNotFoundError: true,
			Colorful:                  false,
		},
	)
	database, err := gorm.Open(mysql.Open(dsn), &gorm.Config{Logger: gormLogger})
	if err != nil {
		return nil, err
	}
	sqlDB, err := database.DB()
	if err != nil {
		return nil, err
	}
	sqlDB.SetMaxOpenConns(30)
	sqlDB.SetMaxIdleConns(10)
	sqlDB.SetConnMaxIdleTime(5 * time.Minute)
	sqlDB.SetConnMaxLifetime(30 * time.Minute)
	return database, nil
}

func normalizeMySQLDSN(dsn string) string {
	lastSlash := strings.LastIndex(dsn, "/")
	if lastSlash < 0 {
		return dsn
	}
	suffix := dsn[lastSlash+1:]
	base := dsn
	rawQuery := ""
	if qIdx := strings.Index(suffix, "?"); qIdx >= 0 {
		base = dsn[:lastSlash+1+qIdx]
		rawQuery = suffix[qIdx+1:]
	}
	params, err := url.ParseQuery(rawQuery)
	if err != nil {
		return dsn
	}
	setDefaultDSNParam(params, "parseTime", "True")
	setDefaultDSNParam(params, "loc", "Local")
	setDefaultDSNParam(params, "timeout", "5s")
	setDefaultDSNParam(params, "readTimeout", "10s")
	setDefaultDSNParam(params, "writeTimeout", "10s")
	return base + "?" + params.Encode()
}

func setDefaultDSNParam(params url.Values, key string, value string) {
	for existing := range params {
		if strings.EqualFold(existing, key) {
			return
		}
	}
	params.Set(key, value)
}
