package middleware

import (
	"net"
	"net/http"
)

// InternalOnly allows only requests made directly from this machine by another
// Nexe service. Public traffic also arrives from loopback, because nginx runs
// here, but nginx always adds X-Real-IP, so any proxy header means "from outside".
func InternalOnly(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !isDirectLocal(r) {
			http.NotFound(w, r)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func isDirectLocal(r *http.Request) bool {
	for _, h := range []string{"X-Real-IP", "X-Forwarded-For", "X-Forwarded-Proto", "Forwarded", "CF-Connecting-IP"} {
		if len(r.Header.Values(h)) > 0 {
			return false
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return false
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}
