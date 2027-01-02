package main

import "testing"

func TestRemoteProfiles(t *testing.T) {
	for ua, format := range map[string]string{"clash.meta": "mihomo", "OpenClash": "mihomo", "sing-box/1.14": "sing-box", "Shadowrocket": "v2ray", "v2rayNG/1.9": "v2ray", "unknown": "v2ray"} {
		if parseOptions("format=auto", ua).format != format {
			t.Fatal(ua)
		}
	}
	if parseOptions("format=shadowrocket", "Clash").format != "v2ray" {
		t.Fatal("explicit choice ignored")
	}
}
