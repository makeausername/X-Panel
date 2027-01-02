package main

import (
	"bytes"
	"image"
	palette "image/color"
	"image/draw"
	"image/png"
	"net/url"

	"github.com/boombuler/barcode"
	"github.com/boombuler/barcode/qr"
)

// Only share public navigation. The recipient signs in on their own device.
func (r *request) shareQR(kind string) {
	allowed(r.area == "user" && r.me.ID > 0 && !r.me.Suspended)
	lang := "zh-CN"
	if r.c.Query("lang") == "en-US" {
		lang = "en-US"
	}
	dest := r.portalOrigin() + "/dashboard?lang=" + lang + "#subscriptions"
	switch kind {
	case "invite":
		var code string
		allowed(r.row("select invite_code from accounts where id=$1 and exists(select 1 from settings where registration)", r.me.ID).Scan(&code) == nil && inviteCode.MatchString(code))
		dest = r.portalOrigin() + "/register?ref=" + url.QueryEscape(code) + "&lang=" + lang
	case "connect":
	default:
		allowed(false)
	}
	r.c.Header("Cache-Control", "private, no-store")
	r.c.Data(200, "image/png", qrImage(dest))
}
func qrImage(dest string) []byte {
	matrix, err := qr.Encode(dest, qr.M, qr.Auto)
	check(err)
	n := matrix.Bounds().Dx()
	scale := max(2, 256/(n+8))
	side := n * scale
	q, err := barcode.Scale(matrix, side, side)
	check(err)
	img := image.NewGray(image.Rect(0, 0, side+8*scale, side+8*scale))
	draw.Draw(img, img.Bounds(), image.NewUniform(palette.White), image.Point{}, draw.Src)
	draw.Draw(img, img.Bounds().Inset(4*scale), q, image.Point{}, draw.Src)
	var buf bytes.Buffer
	check(png.Encode(&buf, img))
	return buf.Bytes()
}
