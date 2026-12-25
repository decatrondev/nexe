package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestInternalOnly(t *testing.T) {
	cases := []struct {
		name, remote, header string
		want                 int
	}{
		{"direct ipv4 loopback", "127.0.0.1:5000", "", http.StatusOK},
		{"direct ipv6 loopback", "[::1]:5000", "", http.StatusOK},
		{"through nginx", "127.0.0.1:5000", "X-Real-IP", http.StatusNotFound},
		{"through cloudflare", "127.0.0.1:5000", "CF-Connecting-IP", http.StatusNotFound},
		{"direct from outside", "203.0.113.7:5000", "", http.StatusNotFound},
		{"unreadable address", "garbage", "", http.StatusNotFound},
	}
	h := InternalOnly(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			r := httptest.NewRequest("POST", "/internal/xp", nil)
			r.RemoteAddr = c.remote
			if c.header != "" {
				r.Header.Set(c.header, "")
			}
			w := httptest.NewRecorder()
			h.ServeHTTP(w, r)
			if w.Code != c.want {
				t.Fatalf("got %d, want %d", w.Code, c.want)
			}
		})
	}
}
