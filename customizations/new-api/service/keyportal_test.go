package service

import (
	"strings"
	"testing"
)

func TestKeyPortalVideoBoundaries(t *testing.T) {
	valid := `{"model":"cdance2.0-mini-0807","content":[{"type":"text","text":"A red cup on a wooden table."}],"duration":5,"resolution":"720p","ratio":"16:9","generate_audio":false,"seed":123,"watermark":false}`
	if _, canonical, err := KPValidateVideo([]byte(valid)); err != nil || !strings.Contains(string(canonical), `"generate_audio":false`) {
		t.Fatal("valid explicit-false profile rejected", err)
	}
	for name, raw := range map[string]string{
		"oversized duration":   strings.Replace(valid, `"duration":5`, `"duration":18446744073686646784`, 1),
		"automatic duration":   strings.Replace(valid, `"duration":5`, `"duration":-1`, 1),
		"audio":                strings.Replace(valid, `"generate_audio":false`, `"generate_audio":true`, 1),
		"missing audio":        strings.Replace(valid, `"generate_audio":false,`, ``, 1),
		"reference content":    strings.Replace(valid, `"text":"A red cup on a wooden table."`, `"text":"cup","video_url":"https://example.invalid/video"`, 1),
		"passthrough metadata": strings.Replace(valid, `"watermark":false`, `"watermark":false,"metadata":{"duration":100}`, 1),
		"unknown model":        strings.Replace(valid, `cdance2.0-mini-0807`, `unknown`, 1),
		"out of range seed":    strings.Replace(valid, `"seed":123`, `"seed":2147483648`, 1),
	} {
		t.Run(name, func(t *testing.T) {
			if _, _, err := KPValidateVideo([]byte(raw)); err == nil {
				t.Fatal("unsafe profile accepted")
			}
		})
	}
}
