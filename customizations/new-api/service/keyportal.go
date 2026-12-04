package service

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
)

var kpUpstreamID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,200}$`)
var kpHTTP = &http.Client{Timeout: 65 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return errors.New("redirect rejected") }}

const kpTaskPath = "/v1/contents/generations/tasks"

type KPVideoRequest struct {
	Model   string `json:"model"`
	Content []struct {
		Type string `json:"type"`
		Text string `json:"text"`
	} `json:"content"`
	Duration      *int   `json:"duration"`
	Resolution    string `json:"resolution"`
	Ratio         string `json:"ratio"`
	GenerateAudio *bool  `json:"generate_audio"`
	Seed          *int64 `json:"seed"`
	Watermark     *bool  `json:"watermark,omitempty"`
}

func KPValidateVideo(raw []byte) (*KPVideoRequest, []byte, error) {
	var fields map[string]any
	if err := common.Unmarshal(raw, &fields); err != nil {
		return nil, nil, errors.New("Invalid video request")
	}
	allowed := map[string]bool{"model": true, "content": true, "duration": true, "resolution": true, "ratio": true, "generate_audio": true, "seed": true, "watermark": true}
	for key := range fields {
		if !allowed[key] {
			return nil, nil, errors.New("Unsupported video parameter")
		}
	}
	var body KPVideoRequest
	if err := common.Unmarshal(raw, &body); err != nil {
		return nil, nil, errors.New("Invalid video parameter type")
	}
	found := false
	for _, name := range model.KPModels {
		if body.Model == name {
			found = true
		}
	}
	if !found || body.Duration == nil || *body.Duration != 5 || body.Resolution != "720p" || body.Ratio != "16:9" || body.GenerateAudio == nil || *body.GenerateAudio || body.Seed == nil || *body.Seed < 0 || *body.Seed > 2147483647 || len(body.Content) != 1 || body.Content[0].Type != "text" || len(body.Content[0].Text) == 0 || len(body.Content[0].Text) > 3000 {
		return nil, nil, errors.New("Prepaid trial supports approved models, 5 seconds, 720p, 16:9, text only, no audio and an explicit seed")
	}
	content, ok := fields["content"].([]any)
	if !ok || len(content) != 1 {
		return nil, nil, errors.New("Invalid content")
	}
	item, ok := content[0].(map[string]any)
	if !ok || len(item) != 2 {
		return nil, nil, errors.New("Unsupported content field")
	}
	canonical, err := common.Marshal(body)
	return &body, canonical, err
}
func kpProviderCall(method, path string, body []byte) (int, []byte, error) {
	key := os.Getenv("KP_PREPAID_BRIDGE_KEY")
	if len(key) < 20 {
		return 0, nil, errors.New("Prepaid bridge is not configured")
	}
	// Local trial only. The bridge owns the user-authorized duration ceiling and
	// the mother credential; neither client data nor config can select a host.
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, method, "http://127.0.0.1:5401"+path, bytes.NewReader(body))
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("Content-Type", "application/json")
	response, err := kpHTTP.Do(req)
	if err != nil {
		return 0, nil, errors.New("Bridge response not confirmed")
	}
	defer response.Body.Close()
	data, err := io.ReadAll(io.LimitReader(response.Body, 4*1024*1024+1))
	if err != nil || len(data) > 4*1024*1024 {
		return response.StatusCode, nil, errors.New("Bridge response not confirmed")
	}
	return response.StatusCode, data, nil
}
func KPSubmit(task *model.KPTask, body []byte) {
	status, data, err := kpProviderCall(http.MethodPost, kpTaskPath, body)
	if err != nil {
		_ = model.KPMarkUncertain(task.ID, "Submission outcome unknown; no automatic resubmission")
		return
	}
	var response struct {
		ID    string `json:"id"`
		Error struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	if common.Unmarshal(data, &response) != nil {
		_ = model.KPMarkUncertain(task.ID, "Unrecognized submission response")
		return
	}
	if status >= 200 && status < 300 && kpUpstreamID.MatchString(response.ID) {
		if model.KPAccept(task.ID, response.ID) != nil {
			_ = model.KPMarkUncertain(task.ID, "Accepted upstream task needs local reconciliation")
		}
		return
	}
	// Only the local guard's explicit BEFORE-forwarding rejections can release
	// immediately. Provider 4xx/5xx and network errors keep funds reserved.
	safe := map[string]bool{"PILOT_FIELDS_REJECTED": true, "PILOT_PARAMETERS_REJECTED": true, "PILOT_SEED_REQUIRED": true, "PILOT_WATERMARK_REJECTED": true, "PILOT_TEXT_ONLY": true, "PILOT_SUBMISSIONS_CLOSED": true, "PILOT_DUPLICATE_SUBMISSION": true, "PILOT_BUDGET_EXHAUSTED": true}
	if status == 409 && safe[response.Error.Code] {
		_ = model.KPFinish(task.ID, 0, "", "Local guard rejected before upstream: "+response.Error.Code, true)
		return
	}
	_ = model.KPMarkUncertain(task.ID, "Provider rejection does not establish zero cost; reconcile before release")
}
func KPPoll(task model.KPTask) {
	if task.Settled || task.Status == "needs_reconciliation" || !kpUpstreamID.MatchString(task.UpstreamID) {
		return
	}
	status, data, err := kpProviderCall(http.MethodGet, kpTaskPath+"/"+url.PathEscape(task.UpstreamID), nil)
	if err != nil || status != 200 {
		return
	} // Transient query failure never refunds.
	var result struct {
		ID       string `json:"id"`
		Model    string `json:"model"`
		Status   string `json:"status"`
		Duration int    `json:"duration"`
		Content  struct {
			VideoURL string `json:"video_url"`
		} `json:"content"`
		Usage struct {
			TotalTokens int64 `json:"total_tokens"`
		} `json:"usage"`
	}
	if common.Unmarshal(data, &result) != nil {
		return
	}
	if result.ID != task.UpstreamID {
		_ = model.KPMarkUncertain(task.ID, "Provider task identity mismatch; reconcile before settlement")
		return
	}
	switch result.Status {
	case "succeeded":
		output, parseErr := url.Parse(result.Content.VideoURL)
		if result.Model != task.Model || result.Duration != 5 || parseErr != nil || output.Scheme != "https" || output.Host == "" {
			_ = model.KPMarkUncertain(task.ID, "Completed task has unverified output or usage attributes")
			return
		}
		_ = model.KPFinish(task.ID, result.Usage.TotalTokens, result.Content.VideoURL, "Provider success with final total_tokens", false)
	case "failed", "expired":
		_ = model.KPMarkUncertain(task.ID, "Provider terminal failure; zero-cost evidence required before release")
	case "running", "queued":
		_ = model.DB.Model(&model.KPTask{}).Where("id = ? AND settled = ? AND status <> ?", task.ID, false, "needs_reconciliation").Updates(map[string]any{"status": result.Status, "updated_at": time.Now().Unix()}).Error
	}
}
func RunKPTaskPolling() {
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()
	for range ticker.C {
		if !model.KPReady.Load() {
			continue
		}
		var tasks []model.KPTask
		if model.DB.Where("settled = ? AND upstream_id <> ? AND status <> ?", false, "", "needs_reconciliation").Order("created_at").Limit(100).Find(&tasks).Error != nil {
			continue
		}
		for _, task := range tasks {
			KPPoll(task)
		}
	}
}
