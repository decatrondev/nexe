package config

import (
	"log/slog"
	"os"
)

type Config struct {
	Env      string
	Port     string
	DBUrl    string
	RedisUrl string
	SentryDSN    string
}

func Load() *Config {
	return &Config{
		Env:      getEnv("NEXE_ENV", "development"),
		Port:     getEnv("NEXE_PRESENCE_PORT", "8084"),
		DBUrl:    mustEnv("NEXE_DB_URL"),
		RedisUrl: getEnv("NEXE_REDIS_URL", "redis://localhost:6379/3"),
		SentryDSN:  getEnv("NEXE_SENTRY_DSN", ""),
	}
}

func (c *Config) LogLevel() slog.Level {
	if c.Env == "production" {
		return slog.LevelInfo
	}
	return slog.LevelDebug
}

func getEnv(key, fallback string) string {
	if val := os.Getenv(key); val != "" {
		return val
	}
	return fallback
}

// mustEnv stops the service when a required variable is missing: credentials never
// have a default value in the code.
func mustEnv(key string) string {
	val := os.Getenv(key)
	if val == "" {
		panic("missing required env var " + key)
	}
	return val
}
