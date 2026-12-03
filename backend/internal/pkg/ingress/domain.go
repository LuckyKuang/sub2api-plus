// Package ingress carries the public gateway domain and its deadline.
package ingress

import (
	"context"
	"net"
	"strconv"
	"strings"

	"golang.org/x/net/idna"
)

type domainKey struct{}

// NormalizeDomain accepts an exact DNS name and returns its lowercase ASCII
// form. A final root dot is optional.
func NormalizeDomain(raw string) string {
	raw = strings.TrimSuffix(raw, ".")
	if raw == "" || strings.ContainsAny(raw, ":/\\@[]%") || net.ParseIP(raw) != nil {
		return ""
	}
	domain, err := idna.Lookup.ToASCII(raw)
	if err != nil || len(domain) > 253 {
		return ""
	}
	domain = strings.ToLower(domain)
	for _, label := range strings.Split(domain, ".") {
		if len(label) == 0 || len(label) > 63 || label[0] == '-' || label[len(label)-1] == '-' {
			return ""
		}
		for _, ch := range label {
			if !(ch >= 'a' && ch <= 'z' || ch >= '0' && ch <= '9' || ch == '-') {
				return ""
			}
		}
	}
	return domain
}

// DomainFromAuthority accepts an HTTP authority with an optional port.
func DomainFromAuthority(authority string) string {
	host, port, err := net.SplitHostPort(authority)
	if err == nil {
		number, err := strconv.ParseUint(port, 10, 16)
		if err != nil || number == 0 {
			return ""
		}
		return NormalizeDomain(host)
	}
	return NormalizeDomain(authority)
}

func WithDomain(ctx context.Context, domain string) context.Context {
	if domain == "" {
		return ctx
	}
	return context.WithValue(ctx, domainKey{}, domain)
}

func Domain(ctx context.Context) string {
	domain, _ := ctx.Value(domainKey{}).(string)
	return domain
}
