package service

import (
	"fmt"
	"net/url"
	"strconv"
	"strings"

	"github.com/LuckyKuang/sub2api-plus/internal/pkg/xai"
	"github.com/tidwall/gjson"
	"github.com/tidwall/sjson"
)

func isGrokPublicAPI(rawURL string) bool {
	u, err := url.Parse(rawURL)
	return err == nil && u.Scheme == "https" && xai.IsOfficialBaseURLHost(u.Hostname()) &&
		!strings.EqualFold(u.Hostname(), xai.CLIProxyHost)
}

// Keep the legacy IDs usable for routing and configured price lookups, and
// keep relay wire requests under their own contract.
func migrateGrokImagineQuality(body []byte, target string, endpoint GrokMediaEndpoint) ([]byte, error) {
	if !isGrokPublicAPI(target) ||
		(endpoint != GrokMediaEndpointImagesGenerations && endpoint != GrokMediaEndpointImagesEdits) {
		return body, nil
	}
	switch gjson.GetBytes(body, "model").String() {
	case xai.DefaultImagineImageQualityModel, "grok-imagine-image-pro":
		out, err := sjson.SetBytes(body, "model", xai.DefaultImagineImage20Model)
		if err != nil {
			return nil, fmt.Errorf("rewrite retired Grok image model: %w", err)
		}
		return sjson.SetBytes(out, "quality", "low")
	default:
		return body, nil
	}
}

// The provider reports a total in units of 10^-10 USD. On missing or invalid
// evidence use its published sizes and quality for this specific request.
func grokImagineImage20Cost(endpoint GrokMediaEndpoint, body, response []byte, outputCount int) float64 {
	ticks := gjson.GetBytes(response, "usage.cost_in_usd_ticks")
	if ticks.Type == gjson.Number {
		if value, err := strconv.ParseInt(ticks.Raw, 10, 64); err == nil && value > 0 {
			return float64(value) / 1e10
		}
	}
	quality := gjson.GetBytes(body, "quality").String()
	isEdit := endpoint == GrokMediaEndpointImagesEdits
	price := defaultGrokImagineImageQualityPrice1K
	if quality == "medium" || (quality != "low" && isEdit) {
		price = defaultGrokImagineImage20Price1K
	}
	switch strings.ToLower(gjson.GetBytes(body, "resolution").String()) {
	case "1.5k":
		price += 0.01
	case "2k":
		price += 0.02
	}
	total := price * float64(outputCount)
	if isEdit {
		images := gjson.GetBytes(body, "images").Array()
		if len(images) != 0 {
			total += 0.01 * float64(len(images))
		} else if gjson.GetBytes(body, "image").Exists() {
			total += 0.01
		}
	}
	return total
}
