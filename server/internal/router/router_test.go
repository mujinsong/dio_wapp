package router

import (
	"net"
	"testing"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/network"
)

type stubRemoteConn struct {
	network.Conn
	remote net.Addr
}

func (c *stubRemoteConn) RemoteAddr() net.Addr {
	return c.remote
}

func TestTrustedProxyClientIPBlocksUntrustedSpoofing(t *testing.T) {
	clientIPFn := app.ClientIPWithOption(app.ClientIPOptions{
		RemoteIPHeaders: []string{"X-Real-IP", "X-Forwarded-For"},
		TrustedCIDRs:    trustedProxyCIDRs(),
	})

	untrustedCtx := app.NewContext(0)
	untrustedCtx.Request.Header.Set("X-Real-IP", "1.2.3.4")
	untrustedCtx.Request.Header.Set("X-Forwarded-For", "5.6.7.8")
	untrustedCtx.SetConn(&stubRemoteConn{remote: &net.TCPAddr{IP: net.ParseIP("198.51.100.9"), Port: 12345}})
	if got := clientIPFn(untrustedCtx); got != "198.51.100.9" {
		t.Fatalf("expected untrusted peer to ignore spoofed headers, got %q", got)
	}

	trustedCtx := app.NewContext(0)
	trustedCtx.Request.Header.Set("X-Real-IP", "203.0.113.42")
	trustedCtx.SetConn(&stubRemoteConn{remote: &net.TCPAddr{IP: net.ParseIP("127.0.0.1"), Port: 54321}})
	if got := clientIPFn(trustedCtx); got != "203.0.113.42" {
		t.Fatalf("expected loopback proxy X-Real-IP to be honored, got %q", got)
	}
}
