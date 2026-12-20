package main

import (
	"bufio"
	"encoding/base64"
	"fmt"
	"net"
	"strings"
	"testing"
	"time"
)

// A private pipe to a test SMTP peer. Production connections are wrapped in TLS before sendSMTP.
func TestMailTransport(t *testing.T) {
	t.Setenv("SMTP_FROM", "sales@example.test")
	t.Setenv("SMTP_PASSWORD_FILE", "")
	t.Setenv("SMTP_PASSWORD", "temporary-test-only")
	t.Setenv("SMTP_USER", "sales")
	for _, want := range []string{"accepted", "unknown", "failed"} {
		t.Run(want, func(t *testing.T) {
			local, peer := net.Pipe()
			defer peer.Close()
			peer.SetDeadline(time.Now().Add(3 * time.Second))
			v := record{ID: id(), Name: "报价信息", Note: "客户您好", Email: "receiver@example.invalid"}
			result := make(chan string, 1)
			go func() { result <- sendSMTP(local, "localhost", v) }()
			rd := bufio.NewReader(peer)
			expect := func(prefix string) {
				t.Helper()
				line, e := rd.ReadString('\n')
				if e != nil || !strings.HasPrefix(line, prefix) {
					t.Fatalf("missing %s (%v)", prefix, e)
				}
			}
			reply := func(msg string) { fmt.Fprint(peer, msg+"\r\n") }
			reply("220 local test")
			expect("EHLO")
			reply("250-local\r\n250 AUTH PLAIN")
			expect("AUTH PLAIN")
			reply("235 ok")
			expect("MAIL FROM:<sales@example.test>")
			reply("250 ok")
			expect("RCPT TO:<receiver@example.invalid>")
			if want == "failed" {
				reply("550 mailbox unavailable")
			} else {
				reply("250 ok")
				expect("DATA")
				reply("354 continue")
				expect("From:")
				expect("To:")
				expect("Subject: =?")
				expect("Date:")
				expect("Message-ID: <" + v.ID)
				expect("MIME-Version:")
				expect("Content-Type:")
				expect("Content-Transfer-Encoding:")
				expect("\r\n")
				expect(base64.StdEncoding.EncodeToString([]byte(v.Note)))
				expect(".")
				if want == "unknown" {
					peer.Close()
				} else {
					reply("250 accepted")
					expect("QUIT")
					reply("221 bye")
				}
			}
			if got := <-result; got != want {
				t.Fatalf("got %s want %s", got, want)
			}
		})
	}
}
func TestMailValidation(t *testing.T) {
	for _, x := range []string{"a@example.test\r\nCc: b@example.test", "name <a@example.test>", "bad", ""} {
		if validAddress(x) {
			t.Error("unexpected address")
		}
	}
}
