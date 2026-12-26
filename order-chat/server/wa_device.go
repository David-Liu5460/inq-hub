package main

import (
	"context"
	"errors"
	"os"
	"sync"
	"time"

	"github.com/jmoiron/sqlx"
	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/types/events"
)

type waStatus struct {
	ID, Number, Phase string
	SyncError         bool
}
type waDevice struct {
	db          *sqlx.DB
	path        string
	client      *whatsmeow.Client
	ctx         context.Context
	cancel      context.CancelFunc
	mu          sync.Mutex
	status      waStatus
	session, qr string
	until       time.Time
}

func (d *waDevice) snapshot(session string) (waStatus, string, int64) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.status.Phase == "scan" && session != "" && d.session == session && time.Now().Before(d.until) {
		return d.status, d.qr, time.Until(d.until).Milliseconds()
	}
	return d.status, "", 0
}
func (d *waDevice) phase(p string) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.status.Phase == "revoked" {
		return
	}
	d.status.Phase = p
	d.qr = ""
}
func (d *waDevice) record(batch []waMsg, name string, history bool) {
	if err := d.save(batch, name, history); err != nil {
		d.mu.Lock()
		d.status.SyncError = true
		d.mu.Unlock()
	}
}
func (d *waDevice) event(evt any) {
	if d.ctx.Err() != nil {
		return
	}
	switch e := evt.(type) {
	case *events.PairSuccess:
		d.mu.Lock()
		d.status.Number = e.ID.User
		d.status.Phase = "sync"
		d.qr = ""
		d.mu.Unlock()
	case *events.Connected:
		d.mu.Lock()
		if d.status.Phase != "revoked" {
			d.status.Phase = "online"
			d.qr = ""
			if d.status.Number == "" {
				d.status.Number = d.client.Store.GetJID().User
			}
		}
		d.mu.Unlock()
	case *events.Disconnected:
		if s, _, _ := d.snapshot(""); s.Number != "" {
			d.phase("offline")
		}
	case *events.LoggedOut:
		d.phase("revoked")
	case events.PermanentDisconnect:
		d.phase("failed")
	case *events.HistorySync:
		d.history(e)
	case *events.Message:
		d.record([]waMsg{d.convert(e)}, "", false)
	}
}
func (d *waDevice) connect(pair bool) {
	d.phase("connecting")
	var codes <-chan whatsmeow.QRChannelItem
	var err error
	if pair {
		codes, err = d.client.GetQRChannel(d.ctx)
		if err != nil {
			d.phase("failed")
			return
		}
	}
	// Keep the socket context alive for automatic reconnects. Bound initial dial separately.
	timer := time.AfterFunc(35*time.Second, func() {
		d.mu.Lock()
		if d.status.Phase == "connecting" || d.status.Phase == "sync" {
			d.status.Phase = "failed"
			d.cancel()
		}
		d.mu.Unlock()
	})
	defer func() {
		if d.ctx.Err() != nil {
			timer.Stop()
		}
	}()
	if err = d.client.ConnectContext(d.ctx); err != nil {
		d.phase("failed")
		return
	}
	if !pair {
		return
	}
	for {
		select {
		case <-d.ctx.Done():
			return
		case item, ok := <-codes:
			if !ok {
				return
			}
			switch item.Event {
			case "code":
				timer.Stop()
				d.mu.Lock()
				if d.status.Number == "" {
					d.status.Phase = "scan"
					d.qr = item.Code
					d.until = time.Now().Add(item.Timeout)
				}
				d.mu.Unlock()
			case "success":
				timer.Reset(35 * time.Second)
				return // PairSuccess sets the number, Connected enables send.
			case "timeout":
				d.phase("expired")
				return
			default:
				d.phase("failed")
				return
			}
		}
	}
}
func (d *waDevice) stop() {
	d.cancel()
	d.client.Disconnect()
	d.db.Close()
}
func (d *waDevice) remove() error {
	d.stop()
	for _, suffix := range []string{"", "-wal", "-shm", "-journal"} {
		if err := os.Remove(d.path + suffix); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	return nil
}
