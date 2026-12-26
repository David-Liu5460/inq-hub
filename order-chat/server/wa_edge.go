package main

import (
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"golang.org/x/crypto/ssh"
)

// Only WhatsApp's own client uses this transport. TLS still terminates at the
// original WhatsApp host, including its normal hostname/certificate checks.
var waMediaHost = regexp.MustCompile("^(mmg|media)(-[a-z0-9-]{1,57})?(\\.cdn)?\\.whatsapp\\.net$")

func waTarget(address string) (string, error) {
	host, port, err := net.SplitHostPort(address)
	if err != nil || port != "443" || (host != "web.whatsapp.com" && !waMediaHost.MatchString(host)) {
		return "", errors.New("unapproved WhatsApp destination")
	}
	return host, nil
}

type waEdge struct {
	address string
	config  *ssh.ClientConfig
}

func loadWAEdge(dir string) (*waEdge, error) {
	if !filepath.IsAbs(dir) {
		return nil, errors.New("invalid WhatsApp edge path")
	}
	known, err := os.ReadFile(filepath.Join(dir, "known_hosts"))
	if err != nil {
		return nil, err
	}
	marker, hosts, key, _, rest, err := ssh.ParseKnownHosts(known)
	if err != nil || marker != "" || len(hosts) != 1 || net.ParseIP(hosts[0]) == nil || key.Type() != ssh.KeyAlgoED25519 || strings.TrimSpace(string(rest)) != "" {
		return nil, errors.New("expected one pinned WhatsApp edge host")
	}
	private, err := os.ReadFile(filepath.Join(dir, "identity"))
	if err != nil {
		return nil, err
	}
	signer, err := ssh.ParsePrivateKey(private)
	if err != nil {
		return nil, errors.New("invalid WhatsApp edge identity")
	}
	return &waEdge{net.JoinHostPort(hosts[0], "22"), &ssh.ClientConfig{
		User: "orderwa", Auth: []ssh.AuthMethod{ssh.PublicKeys(signer)},
		HostKeyCallback: ssh.FixedHostKey(key), HostKeyAlgorithms: []string{key.Type()},
	}}, nil
}

// One SSH connection carries one TLS stream. The outer TCP connection owns
// deadlines and closing it also releases the SSH transport and remote process.
type waStream struct {
	net.Conn
	stream ssh.Channel
}

func (c *waStream) Read(p []byte) (int, error)  { return c.stream.Read(p) }
func (c *waStream) Write(p []byte) (int, error) { return c.stream.Write(p) }

func (edge *waEdge) dial(ctx context.Context, network, address string) (net.Conn, error) {
	host, err := waTarget(address)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	sock, err := (&net.Dialer{KeepAlive: 30 * time.Second}).DialContext(ctx, "tcp", edge.address)
	if err != nil {
		return nil, err
	}
	stop := context.AfterFunc(ctx, func() { sock.Close() })
	ok := false
	defer func() {
		if !ok {
			stop()
			sock.Close()
		}
	}()
	conn, channels, requests, err := ssh.NewClientConn(sock, edge.address, edge.config)
	if err != nil {
		return nil, err
	}
	client := ssh.NewClient(conn, channels, requests)
	channel, reqs, err := client.OpenChannel("session", nil)
	if err != nil {
		return nil, err
	}
	go ssh.DiscardRequests(reqs)
	go io.Copy(io.Discard, channel.Stderr())
	// Server-side forced command accepts only a validated hostname, never a URL or application data.
	accepted, err := channel.SendRequest("exec", true, ssh.Marshal(struct{ Command string }{host}))
	if err != nil || !accepted {
		return nil, errors.New("WhatsApp edge session rejected")
	}
	if !stop() {
		return nil, ctx.Err()
	}
	ok = true
	return &waStream{sock, channel}, nil
}

func waHTTPClient() (*http.Client, error) {
	tr := &http.Transport{TLSHandshakeTimeout: 15 * time.Second, IdleConnTimeout: 60 * time.Second}
	if dir := os.Getenv("WA_EDGE_DIR"); dir != "" {
		edge, err := loadWAEdge(dir)
		if err != nil {
			return nil, err
		}
		tr.DialContext = edge.dial
	} else if os.Getenv("WA_IPV4_ONLY") == "1" {
		dialer := &net.Dialer{Timeout: 12 * time.Second, KeepAlive: 30 * time.Second}
		tr.Proxy = http.ProxyFromEnvironment
		tr.DialContext = func(ctx context.Context, network, address string) (net.Conn, error) {
			return dialer.DialContext(ctx, "tcp4", address)
		}
	} else {
		return nil, nil
	}
	return &http.Client{Transport: tr}, nil
}

// On-demand CLI only. Never inspect an existing device or print a pairing secret.
func probeWA() error {
	dir, err := os.MkdirTemp("", "order-wa-check-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Second)
	defer cancel()
	d, err := openWA(ctx, filepath.Join(dir, "probe.db"))
	if err != nil {
		return err
	}
	defer d.stop()
	d.session = "check"
	go d.connect(true)
	tick := time.NewTicker(100 * time.Millisecond)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-tick.C:
			s, qr, ttl := d.snapshot("check")
			if s.Phase == "scan" && len(qr) > 80 && ttl > 0 {
				return nil
			}
			if s.Phase == "failed" {
				return errors.New("WhatsApp handshake failed")
			}
		}
	}
}
