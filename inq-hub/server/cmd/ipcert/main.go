// ipcert obtains a Let's Encrypt short-lived IPv4 certificate via HTTP-01.
// Run with the working directory set to a private, per-IP directory.
// Output is a new version directory. A separate deploy hook tests and activates it.
package main

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"encoding/pem"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"time"

	"golang.org/x/crypto/acme"
)

const agreement = "https://letsencrypt.org/documents/LE-SA-v1.8-July-06-2026.pdf"

func key() (*ecdsa.PrivateKey, []byte, error) {
	k, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, nil, err
	}
	der, err := x509.MarshalECPrivateKey(k)
	return k, pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: der}), err
}
func accountKey() (*ecdsa.PrivateKey, error) {
	b, err := os.ReadFile("account.pem")
	if errors.Is(err, os.ErrNotExist) {
		k, data, err := key()
		if err != nil {
			return nil, err
		}
		if err = os.WriteFile("account.tmp", data, 0600); err != nil {
			return nil, err
		}
		return k, os.Rename("account.tmp", "account.pem")
	}
	if err != nil {
		return nil, err
	}
	block, _ := pem.Decode(b)
	if block == nil {
		return nil, errors.New("invalid account key")
	}
	return x509.ParseECPrivateKey(block.Bytes)
}
func solve(ctx context.Context, c *acme.Client, ip, dir, authURL string) error {
	a, err := c.GetAuthorization(ctx, authURL)
	if err != nil {
		return err
	}
	if a.Identifier.Type != "ip" || a.Identifier.Value != ip {
		return errors.New("unexpected identifier")
	}
	if a.Status == acme.StatusValid {
		return nil
	}
	for _, ch := range a.Challenges {
		if ch.Type != "http-01" || !regexp.MustCompile("^[A-Za-z0-9_-]{16,256}$").MatchString(ch.Token) {
			continue
		}
		proof, err := c.HTTP01ChallengeResponse(ch.Token)
		if err != nil {
			return err
		}
		path := filepath.Join(dir, ch.Token)
		file, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if err != nil {
			return err
		}
		defer os.Remove(path)
		_, err = file.WriteString(proof)
		closeErr := file.Close()
		if err != nil {
			return err
		}
		if closeErr != nil {
			return closeErr
		}
		if err = os.Chmod(path, 0644); err != nil {
			return err
		}
		if _, err = c.Accept(ctx, ch); err != nil {
			return err
		}
		_, err = c.WaitAuthorization(ctx, authURL)
		return err
	}
	return errors.New("no HTTP-01 challenge")
}
func issue(ctx context.Context, ip, dir string) error {
	addr := net.ParseIP(ip)
	if addr == nil || addr.To4() == nil || addr.String() != ip || !filepath.IsAbs(dir) {
		return errors.New("invalid IPv4 or challenge directory")
	}
	k, err := accountKey()
	if err != nil {
		return err
	}
	c := &acme.Client{Key: k, UserAgent: "LumaIP/1.0", HTTPClient: &http.Client{Timeout: 50 * time.Second}}
	if _, err = c.GetReg(ctx, ""); errors.Is(err, acme.ErrNoAccount) {
		_, err = c.Register(ctx, &acme.Account{}, func(url string) bool { return url == agreement })
	}
	if err != nil {
		return err
	}
	order, err := c.AuthorizeOrder(ctx, acme.IPIDs(ip), acme.WithOrderIssuanceProfile("shortlived"))
	if err != nil {
		return err
	}
	for _, link := range order.AuthzURLs {
		if err = solve(ctx, c, ip, dir, link); err != nil {
			return err
		}
	}
	order, err = c.WaitOrder(ctx, order.URI)
	if err != nil {
		return err
	}
	priv, keyData, err := key()
	if err != nil {
		return err
	}
	csr, err := x509.CreateCertificateRequest(rand.Reader, &x509.CertificateRequest{IPAddresses: []net.IP{addr}}, priv)
	if err != nil {
		return err
	}
	ders, _, err := c.CreateCertFromOrder(ctx, order, csr, true)
	if err != nil {
		return err
	}
	if len(ders) < 2 {
		return errors.New("incomplete chain")
	}
	pool := x509.NewCertPool()
	var chain bytes.Buffer
	for i, der := range ders {
		crt, err := x509.ParseCertificate(der)
		if err != nil {
			return err
		}
		if i > 0 {
			pool.AddCert(crt)
		}
		if err = pem.Encode(&chain, &pem.Block{Type: "CERTIFICATE", Bytes: der}); err != nil {
			return err
		}
	}
	pair, err := tls.X509KeyPair(chain.Bytes(), keyData)
	if err != nil {
		return err
	}
	leaf, err := x509.ParseCertificate(pair.Certificate[0])
	if err != nil {
		return err
	}
	if _, err = leaf.Verify(x509.VerifyOptions{DNSName: ip, Intermediates: pool}); err != nil {
		return err
	}
	if time.Until(leaf.NotAfter) < 48*time.Hour {
		return errors.New("insufficient certificate lifetime")
	}
	release, err := os.MkdirTemp(".", "cert-")
	if err != nil {
		return err
	}
	if err = os.WriteFile(filepath.Join(release, "privkey.pem"), keyData, 0600); err != nil {
		return err
	}
	if err = os.WriteFile(filepath.Join(release, "fullchain.pem"), chain.Bytes(), 0600); err != nil {
		return err
	}
	fmt.Println(filepath.Base(release))
	return nil
}
func main() {
	if len(os.Args) != 3 {
		log.Fatal("usage: ipcert IPv4 challenge-directory")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Minute)
	defer cancel()
	if err := issue(ctx, os.Args[1], os.Args[2]); err != nil {
		log.Fatal(err)
	}
}
