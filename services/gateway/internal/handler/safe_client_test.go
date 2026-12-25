package handler

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"testing"
)

func TestIsPublicAddr(t *testing.T) {
	cases := map[string]bool{
		"8.8.8.8":              true,
		"2606:4700:4700::1111": true,
		"127.0.0.1":            false,
		"10.0.0.5":             false,
		"172.17.0.1":           false,
		"192.168.1.1":          false,
		"169.254.169.254":      false,
		"100.64.0.1":           false,
		"0.0.0.0":              false,
		"224.0.0.1":            false,
		"255.255.255.255":      false,
		"::1":                  false,
		"::":                   false,
		"fe80::1":              false,
		"fd00::1":              false,
		"::ffff:127.0.0.1":     false,
		"64:ff9b::7f00:1":      false,
	}
	for addr, want := range cases {
		if got := isPublicAddr(netip.MustParseAddr(addr)); got != want {
			t.Errorf("%s: got %v, want %v", addr, got, want)
		}
	}
}

func TestCheckDialAddressPorts(t *testing.T) {
	if err := checkDialAddress("tcp", "8.8.8.8:443", nil); err != nil {
		t.Errorf("443 should be allowed: %v", err)
	}
	if err := checkDialAddress("tcp", "8.8.8.8:5432", nil); err == nil {
		t.Error("5432 should be blocked")
	}
}

func TestPublicClientNeverReachesLocalServer(t *testing.T) {
	hit := false
	srv := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { hit = true }))
	defer srv.Close()

	resp, err := newPublicHTTPClient().Get(srv.URL)
	if err == nil {
		resp.Body.Close()
	}
	if !errors.Is(err, errBlockedAddress) {
		t.Errorf("want errBlockedAddress, got %v", err)
	}
	if hit {
		t.Error("the local server was reached")
	}
}
