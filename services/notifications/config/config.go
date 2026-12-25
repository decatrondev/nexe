package config

import (
	"log/slog"
	"os"
)

type Config struct {
	Env             string
	Port            string
	DBUrl           string
	RedisUrl        string
	MessagingURL    string
	GuildsURL       string
	ResendAPIKey    string
	EmailFrom       string
	VAPIDPublicKey  string
	VAPIDPrivateKey string
	VAPIDEmail      string
	SentryDSN       string
}

func Load() *Config {
	return &Config{
		Env:             getEnv("NEXE_ENV", "development"),
		Port:            getEnv("NEXE_NOTIFICATIONS_PORT", "8086"),
		DBUrl:           mustEnv("NEXE_DB_URL"),
		RedisUrl:        getEnv("NEXE_REDIS_URL", "redis://localhost:6379/3"),
		MessagingURL:    getEnv("NEXE_MESSAGING_URL", "http://localhost:8083"),
		GuildsURL:       getEnv("NEXE_GUILDS_URL", "http://localhost:8082"),
		ResendAPIKey:    getEnv("RESEND_API_KEY", ""),
		EmailFrom:       getEnv("NEXE_EMAIL_FROM", "Nexe <nexe@decatron.net>"),
		VAPIDPublicKey:  getEnv("NEXE_VAPID_PUBLIC_KEY", ""),
		VAPIDPrivateKey: getEnv("NEXE_VAPID_PRIVATE_KEY", ""),
		VAPIDEmail:      getEnv("NEXE_VAPID_EMAIL", "mailto:nexe@decatron.net"),
		SentryDSN:       getEnv("NEXE_SENTRY_DSN", ""),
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
